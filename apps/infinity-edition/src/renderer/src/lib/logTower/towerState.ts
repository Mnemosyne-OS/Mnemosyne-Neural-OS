// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * towerState — the journal as the Log viewer holds it: lines, sources, problems.
 *
 * Three views of one stream, built in one pass as lines arrive:
 *
 *   - `entries`  the recent lines, each attributed once, repeats folded;
 *   - `sources`  per app or engine: how many lines, errors, warnings, and when;
 *   - `problems` the errors and warnings, one row per DISTINCT problem.
 *
 * `problems` is its own store on purpose. The line buffer holds 2 000 entries
 * and this machine writes ~4 600 lines an hour (measured 2026-11-18): an error
 * left the old viewer twenty-six minutes after it happened, pushed out by vault
 * chatter. A problem stays here until the view is cleared or 300 others exist.
 *
 * And one row per problem, with a count: 370 of the 377 errors of that day were
 * one warning. Unfolded, they are a wall nobody reads.
 *
 * Pure, and immutable from the outside: `ingest` returns a new state.
 *
 * @module lib/logTower/towerState
 */
import {
  attributeLogText, type AttributionContext, type LogSide, type LogSource,
} from './logSource';
import { messageOf } from './logTrail';

export type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

/** A line as the journal delivers it (`logs:getRecent`, `logs:entry`). */
export interface RawLogEntry {
  ts: number;
  level: LogLevel;
  text: string;
}

/** A line as the viewer shows it. */
export interface TowerEntry {
  /** Monotonic, never reused: the React key of the row. */
  seq: number;
  ts: number;
  level: LogLevel;
  /** The line without its `[renderer]` marker. */
  body: string;
  sourceId: string;
  side: LogSide;
  /** How many identical lines in a row this one stands for. */
  repeat: number;
}

/** What one side of the bridge wrote for a source. */
export interface SideCount {
  lines: number;
  errors: number;
  warnings: number;
  /** When this side last wrote a line for the source, whatever its level. Null before the first. */
  lastTs: number | null;
}

export interface SourceStat {
  source: LogSource;
  lines: number;
  errors: number;
  warnings: number;
  lastErrorTs: number | null;
  lastWarnTs: number | null;
  /**
   * The same counts, by the side that wrote them. A window has two writers:
   * its renderer code, and its main-side half (`[MAIL]`, `[EXPLORER-THUMB]`).
   * A cartridge's lines are mostly the host's, written by main. The map draws
   * each half under the process that wrote it.
   */
  bySide: Record<LogSide, SideCount>;
}

export interface LogProblem {
  key: string;
  level: 'error' | 'warn';
  sourceId: string;
  side: LogSide;
  /** The message of the latest occurrence, without its stack. */
  head: string;
  /** The latest occurrence, whole (marker removed). */
  body: string;
  /**
   * How many journal LINES carried it. For a renderer-side problem that is a
   * floor, not a tally: errorCapture writes identical errors that follow within
   * its dedup window once (18 lines for 34 real failures, measured 2026-10-28).
   * See countIsFloor.
   */
  count: number;
  firstTs: number;
  lastTs: number;
  /** When the latest occurrences happened, oldest first. Bounded by STAMPS_MAX. */
  stamps: number[];
}

/** One captured line worth quoting from across the board (DevLogsFar). */
export interface QuotedLine {
  ts: number;
  text: string;
}

export interface TowerState {
  entries: TowerEntry[];
  sources: Map<string, SourceStat>;
  problems: Map<string, LogProblem>;
  /** Lines counted since the view was last empty, repeats included. */
  lines: number;
  errors: number;
  warnings: number;
  lastError: QuotedLine | null;
  lastWarning: QuotedLine | null;
  lastLine: string | null;
  /** When the oldest line this state has counted was written. */
  since: number | null;
  seq: number;
  /** The problem the last error or warning went to: a stack printed line by line continues it. */
  tailProblem: string | null;
}

export const ENTRIES_MAX = 2000;
export const PROBLEMS_MAX = 300;
export const STAMPS_MAX = 240;
/** A runaway tag must not be able to grow the rail without end. */
export const SOURCES_MAX = 200;
const KEY_HEAD_MAX = 240;
/** A problem's kept text: its last occurrence plus the stack that followed it. */
const PROBLEM_BODY_MAX = 6000;

/**
 * A stack frame printed as its OWN journal line, under its module's tag.
 *
 * The freeze watchdog writes one warning per frame (235 such lines in six days,
 * for about one freeze in twelve of them): read as problems, each frame is a
 * separate warning and the freeze itself has no stack. They are folded back
 * into the warning they belong to.
 */
const FRAME_LINE = /^\[[^\]\n]{1,60}\](\s+at\s.*)$/;

export function emptyTower(): TowerState {
  return {
    entries: [], sources: new Map(), problems: new Map(),
    lines: 0, errors: 0, warnings: 0,
    lastError: null, lastWarning: null, lastLine: null, since: null, seq: 0,
    tailProblem: null,
  };
}

/**
 * What makes two occurrences the SAME problem.
 *
 * Level, source, and the message with its volatile parts flattened: a render
 * id, a duration, a generated key, a path. `rv_0mwj0b6omnnwv0ck` and
 * `rv_0mwivg1v9zbi2l3u` are one bug in one component, and twelve rows for it
 * would hide the second bug sitting under them.
 *
 * ⛔ What it cannot fold: a bare path whose FILE name has a space keeps its
 * last word (`…\My file.md` leaves `file.md`), so two such files are two
 * problems.
 */
export function problemKey(level: 'error' | 'warn', sourceId: string, head: string): string {
  const flat = head
    // A path is WHICH file or folder, not what failed. React quotes a key in
    // backticks, and the Explorer's keys are folder paths with spaces in them
    // (`…\_MNEMOSYNE OS\docs\architecture`): one warning made one card per
    // folder. Only a backtick quote that holds a separator is taken: the two
    // component names of "Cannot update a component (`A`) while rendering a
    // different component (`B`)" are what that problem is.
    .replace(/`[^`\n\\/]*[\\/][^`\n]*`/g, '`<path>`')
    // The same path written bare: every run of characters with two separators
    // or more. A folder name with a space leaves two runs, read as one path.
    .replace(/[^\s`'"()<>\\/]*(?:[\\/][^\s`'"()<>\\/]*){2,}/g, '<path>')
    .replace(/<path>(?: <path>)+/g, '<path>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    // A long token mixing letters and digits is an id, not a word.
    .replace(/\b(?=[a-z0-9_-]*\d)(?=[a-z0-9_-]*[a-z])[a-z0-9][a-z0-9_-]{11,}\b/gi, '<id>')
    // What is quoted, and a slug of three words or more, is WHICH one, not what
    // failed: one disk error mounting eleven workspaces is one problem.
    .replace(/"[^"\n]{1,120}"/g, '"…"')
    .replace(/\b[a-z][a-z0-9]*(?:-[a-z0-9]+){2,}\b/gi, '<slug>')
    .replace(/\d+(?:[.,]\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, KEY_HEAD_MAX);
  return `${level}|${sourceId}|${flat}`;
}

function evictOldestProblem(problems: Map<string, LogProblem>): void {
  let victim: LogProblem | null = null;
  for (const p of problems.values()) {
    // A warning goes before an error of the same age: the error is what
    // someone will come looking for.
    const older = victim === null
      || (p.level !== victim.level ? p.level === 'warn' : p.lastTs < victim.lastTs);
    if (older) victim = p;
  }
  if (victim) problems.delete(victim.key);
}

/**
 * Adds a batch of lines, oldest first.
 *
 * One pass, and the attribution runs here, once per line: the rail, the
 * problem list and the stream all read the id it leaves on the entry.
 */
export function ingest(
  state: TowerState,
  batch: readonly RawLogEntry[],
  ctx: AttributionContext = {},
): TowerState {
  if (batch.length === 0) return state;

  const r: TowerState = {
    entries: state.entries.slice(),
    sources: new Map(state.sources),
    problems: new Map(state.problems),
    lines: state.lines, errors: state.errors, warnings: state.warnings,
    lastError: state.lastError, lastWarning: state.lastWarning, lastLine: state.lastLine,
    since: state.since, seq: state.seq, tailProblem: state.tailProblem,
  };

  for (const raw of batch) ingestLine(r, raw, ctx);

  const { entries, sources, problems, lines, errors, warnings, lastError, lastWarning, lastLine, since, seq, tailProblem } = r;
  const kept = entries.length > ENTRIES_MAX ? entries.slice(entries.length - ENTRIES_MAX) : entries;
  return {
    entries: kept, sources, problems,
    lines, errors, warnings, lastError, lastWarning, lastLine, since, seq, tailProblem,
  };
}

/** One line of a batch, into the state being built (`r`, private to {@link ingest}). */
function ingestLine(r: TowerState, raw: RawLogEntry, ctx: AttributionContext): void {
  // Not a line: nothing to count, and nowhere to say so from inside the
  // journal's own viewer. The channel is typed; this only guards a bad cast.
  if (!raw || typeof raw.text !== 'string') return;
  const { source, side, body } = attributeLogText(raw.text, ctx);
  // Past the cap a new source is filed under the unattributed one rather
  // than dropped: the line still counts, it just loses its own row.
  const known = r.sources.get(source.id);
  const sourceId = known || r.sources.size < SOURCES_MAX ? source.id : 'unknown';
  const next = nextStat(r.sources.get(sourceId), sourceId, source);
  countLine(r, next, side, raw);
  fileProblem(r, raw, body, sourceId, side, next);
  r.sources.set(sourceId, next);
  foldEntry(r, raw, body, sourceId, side);
}

/** A copy of the source's counts to write into, or fresh counts for a new source. */
function nextStat(stat: SourceStat | undefined, sourceId: string, source: LogSource): SourceStat {
  return stat
    ? { ...stat, bySide: { main: { ...stat.bySide.main }, renderer: { ...stat.bySide.renderer } } }
    : {
      source: sourceId === source.id ? source : { id: 'unknown', kind: 'unknown', ref: '' },
      lines: 0, errors: 0, warnings: 0, lastErrorTs: null, lastWarnTs: null,
      bySide: {
        main: { lines: 0, errors: 0, warnings: 0, lastTs: null },
        renderer: { lines: 0, errors: 0, warnings: 0, lastTs: null },
      },
    };
}

/** Counts the line, whatever its level, on its source, its side and the whole view. */
function countLine(r: TowerState, next: SourceStat, side: LogSide, raw: RawLogEntry): void {
  next.lines++;
  next.bySide[side].lines++;
  // The line's own time, never the time it was read: the journal read at
  // opening holds hours of lines, and none of them was « just » written.
  const wroteAt = next.bySide[side].lastTs;
  if (wroteAt === null || raw.ts > wroteAt) next.bySide[side].lastTs = raw.ts;

  r.lines++;
  r.lastLine = raw.text;
  if (r.since === null || raw.ts < r.since) r.since = raw.ts;
}

/** An error or a warning: a frame of the stack just above, or a problem of its own. */
function fileProblem(r: TowerState, raw: RawLogEntry, body: string, sourceId: string, side: LogSide, next: SourceStat): void {
  const frame = raw.level === 'error' || raw.level === 'warn' ? FRAME_LINE.exec(body) : null;
  const tail = frame && r.tailProblem ? r.problems.get(r.tailProblem) : undefined;
  if (frame && tail && tail.sourceId === sourceId) {
    // The stack of the warning just above: part of it, not a warning of its own.
    if (tail.body.length < PROBLEM_BODY_MAX) {
      r.problems.set(tail.key, { ...tail, body: `${tail.body}\n${frame[1] ?? ''}` });
    }
  } else if (raw.level === 'error' || raw.level === 'warn') {
    countProblemLine(r, raw, next, side);
    r.tailProblem = upsertProblem(r.problems, raw.level, raw.ts, sourceId, side, body);
  }
}

/** The error and warning counters, and the last line of each level. */
function countProblemLine(r: TowerState, raw: RawLogEntry, next: SourceStat, side: LogSide): void {
  if (raw.level === 'error') {
    r.errors++; next.errors++; next.bySide[side].errors++; next.lastErrorTs = raw.ts;
    r.lastError = { ts: raw.ts, text: raw.text };
  } else {
    r.warnings++; next.warnings++; next.bySide[side].warnings++; next.lastWarnTs = raw.ts;
    r.lastWarning = { ts: raw.ts, text: raw.text };
  }
}

/** One more occurrence of a problem, or a new one (evicting past the cap). Returns its key. */
function upsertProblem(
  problems: Map<string, LogProblem>, level: 'error' | 'warn', ts: number, sourceId: string, side: LogSide, body: string,
): string {
  // The first line names the problem; a payload printed under it (a JSON
  // error body, a stack) is detail, kept in `body`.
  const head = (messageOf(body).split('\n').find(l => l.trim()) ?? body.slice(0, KEY_HEAD_MAX)).trim();
  const key = problemKey(level, sourceId, head);
  const seen = problems.get(key);
  if (seen) {
    const stamps = seen.stamps.length >= STAMPS_MAX
      ? [...seen.stamps.slice(seen.stamps.length - STAMPS_MAX + 1), ts]
      : [...seen.stamps, ts];
    // Re-inserted so the map stays ordered by last occurrence.
    problems.delete(key);
    problems.set(key, { ...seen, head, body, count: seen.count + 1, lastTs: ts, stamps });
  } else {
    if (problems.size >= PROBLEMS_MAX) evictOldestProblem(problems);
    problems.set(key, {
      key, level, sourceId, side, head, body,
      count: 1, firstTs: ts, lastTs: ts, stamps: [ts],
    });
  }
  return key;
}

/** The line on the stream: folded into the one above when it repeats it. */
function foldEntry(r: TowerState, raw: RawLogEntry, body: string, sourceId: string, side: LogSide): void {
  const last = r.entries[r.entries.length - 1];
  if (last && last.level === raw.level && last.sourceId === sourceId && last.body === body) {
    r.entries[r.entries.length - 1] = { ...last, ts: raw.ts, repeat: last.repeat + 1 };
  } else {
    r.entries.push({ seq: r.seq++, ts: raw.ts, level: raw.level, body, sourceId, side, repeat: 1 });
  }
}

/**
 * A line as the journal FILE has it: stamp, level, the `[renderer]` marker put
 * back, a folded repeat said. What « Copy » gives, from the stream and from a
 * problem card alike, so that what was copied can be searched for in the file.
 */
export function journalLine(e: Pick<TowerEntry, 'ts' | 'level' | 'side' | 'body' | 'repeat'>): string {
  const mark = e.side === 'renderer' ? '[renderer] ' : '';
  const times = e.repeat > 1 ? ` ×${e.repeat}` : '';
  return `${new Date(e.ts).toISOString()} [${e.level.toUpperCase()}] ${mark}${e.body}${times}`;
}

/**
 * A problem as the journal file has it: its latest occurrence, whole, with how
 * many lines carried it. What « Copy » gives on a problem card.
 */
export function problemLine(p: Pick<LogProblem, 'lastTs' | 'level' | 'side' | 'body' | 'count'>): string {
  return journalLine({ ts: p.lastTs, level: p.level, side: p.side, body: p.body, repeat: p.count });
}

/**
 * Every distinct problem of ONE level, as text to paste: the errors alone, or
 * the warnings alone, the latest first, each written like its card copies it.
 *
 * Read off the problems, never the line buffer: the buffer holds 2 000 lines
 * and an error leaves it in under half an hour, while its problem stays. A
 * stack is several lines, so a blank line stands between two problems.
 */
export function problemsText(state: TowerState, level: 'error' | 'warn'): string {
  return rankProblems(state, null).filter(p => p.level === level).map(problemLine).join('\n\n');
}

/**
 * Whether a problem's count is the least it can be rather than what it is.
 *
 * The renderer forwards an error to the journal unless it is identical to the
 * one before it and arrived within errorCapture's dedup window. So N lines of a
 * renderer-side problem prove it happened at least N times, never exactly N;
 * a line main wrote itself is one event.
 */
export function countIsFloor(problem: Pick<LogProblem, 'side'>): boolean {
  return problem.side === 'renderer';
}

/** How fresh an error has to be for a frame, a tile or a path to MOVE for it. */
export const FRESH_MS = 120_000;

export function isFresh(ts: number | null, now: number): boolean {
  return ts !== null && now - ts < FRESH_MS && now - ts >= -FRESH_MS;
}

/**
 * How long a half counts as « writing » after its last line. A few seconds: the
 * map says who is talking NOW, and a source that wrote one line a minute ago is
 * not.
 *
 * ⚠️ It is the journal that is read, not the app: a window that works without
 * writing a line is never « writing » here.
 */
export const WRITING_MS = 5_000;

/**
 * True for a line written within WRITING_MS of `now`, on either side of it: a
 * line stamped a little ahead of this clock was still written just now.
 */
export function isWriting(ts: number | null, now: number): boolean {
  return ts !== null && now - ts < WRITING_MS && now - ts >= -WRITING_MS;
}

/** What a source is doing right now, as the one state its tile wears. */
export type SourceHeat = 'error' | 'warn' | 'calm';

export function heatOf(stat: SourceStat, now: number): SourceHeat {
  if (isFresh(stat.lastErrorTs, now)) return 'error';
  if (isFresh(stat.lastWarnTs, now)) return 'warn';
  return 'calm';
}

/**
 * When the next fresh problem stops being fresh, or null when none is.
 * The viewer sleeps until then instead of ticking: a clock that re-renders
 * every second to ask "still fresh?" is motion with nothing behind it.
 *
 * It reads the PROBLEMS as well as the sources. A card and a side follow each
 * problem's own last time, and a source that failed twice has two of them: read
 * off the source alone, the first card kept moving until the second one
 * expired, up to two minutes late in a quiet journal. The sources are read too,
 * for the one whose problem was evicted while its tile is still hot.
 */
export function nextFreshExpiry(state: TowerState, now: number): number | null {
  let soonest: number | null = null;
  const consider = (ts: number | null): void => {
    if (ts === null || !isFresh(ts, now)) return;
    const at = ts + FRESH_MS;
    if (soonest === null || at < soonest) soonest = at;
  };
  for (const problem of state.problems.values()) consider(problem.lastTs);
  for (const stat of state.sources.values()) {
    consider(stat.lastErrorTs);
    consider(stat.lastWarnTs);
    // A half that is writing stops being so a few seconds after its last line,
    // and nothing else would tell the map: without this it stayed « writing »
    // until some other source wrote.
    for (const ts of [stat.bySide.main.lastTs, stat.bySide.renderer.lastTs]) {
      if (ts === null || !isWriting(ts, now)) continue;
      const at = ts + WRITING_MS;
      if (soonest === null || at < soonest) soonest = at;
    }
  }
  return soonest;
}

/**
 * The sources in the order the rail shows them: what is failing now first,
 * then what failed at all, then by how much it talks.
 */
export function rankSources(state: TowerState, now: number): SourceStat[] {
  const rank = (s: SourceStat): number => {
    const heat = heatOf(s, now);
    return heat === 'error' ? 0 : heat === 'warn' ? 1 : s.errors > 0 ? 2 : s.warnings > 0 ? 3 : 4;
  };
  return [...state.sources.values()].sort((a, b) =>
    rank(a) - rank(b) || b.errors - a.errors || b.warnings - a.warnings || b.lines - a.lines);
}

/** The problems in the order the list shows them: errors first, the latest first. */
export function rankProblems(state: TowerState, sourceId: string | null): LogProblem[] {
  const all = [...state.problems.values()];
  const mine = sourceId ? all.filter(p => p.sourceId === sourceId) : all;
  return mine.sort((a, b) =>
    (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1) || b.lastTs - a.lastTs);
}

export interface SideTotal {
  errors: number;
  warnings: number;
  /** Something on this side failed in the last two minutes. */
  heat: SourceHeat;
}

/**
 * What each side of the bridge got wrong: the renderer (the windows) and the
 * main process. Counted over the problems, so a stack printed line by line
 * weighs one, like everywhere else on the screen.
 */
export function sideTotals(state: TowerState, now: number): Record<LogSide, SideTotal> {
  const out: Record<LogSide, SideTotal> = {
    main: { errors: 0, warnings: 0, heat: 'calm' },
    renderer: { errors: 0, warnings: 0, heat: 'calm' },
  };
  for (const p of state.problems.values()) {
    const side = out[p.side];
    if (p.level === 'error') side.errors += p.count; else side.warnings += p.count;
    if (!isFresh(p.lastTs, now)) continue;
    if (p.level === 'error') side.heat = 'error';
    else if (side.heat === 'calm') side.heat = 'warn';
  }
  return out;
}

/** One half of a source: what ONE side of the bridge wrote for it. */
export function halfKey(sourceId: string, side: LogSide): string {
  return `${sourceId}|${side}`;
}

/**
 * Which halves are failing right now, read off the PROBLEMS exactly as
 * sideTotals reads the two processes.
 *
 * The map lights a half, its path and the process the path runs to from this
 * one reading, so a lit path can never end on a dark process: until 2026-11-18
 * the path came from the source and the process from the problems, and a
 * warning main wrote for the Mail window ran towards the interface while the
 * main process was the one that lit up (1 568 of the 6 846 error and warning
 * lines of 25 days, 22.9 %).
 */
export function halfHeats(state: TowerState, now: number): Map<string, SourceHeat> {
  const out = new Map<string, SourceHeat>();
  for (const p of state.problems.values()) {
    if (!isFresh(p.lastTs, now)) continue;
    const key = halfKey(p.sourceId, p.side);
    if (p.level === 'error') out.set(key, 'error');
    else if (!out.has(key)) out.set(key, 'warn');
  }
  return out;
}

/** A source as ONE side of the bridge wrote it, and what that half is doing now. */
export interface SourceHalf {
  stat: SourceStat;
  side: LogSide;
  heat: SourceHeat;
  /**
   * This side wrote a line for it in the last few seconds (WRITING_MS). It
   * changes nothing to the order: a map that reshuffled at every line would
   * never hold still.
   */
  writing: boolean;
}

/**
 * The halves one side wrote, in the order the map shows them: what is failing
 * on this side now, then what failed on it, then by how much it talks there.
 * A source both sides wrote for is in both lists, once each.
 */
export function rankHalves(state: TowerState, side: LogSide, now: number): SourceHalf[] {
  const hot = halfHeats(state, now);
  const halves: SourceHalf[] = [];
  for (const stat of state.sources.values()) {
    if (stat.bySide[side].lines === 0) continue;
    halves.push({
      stat, side,
      heat: hot.get(halfKey(stat.source.id, side)) ?? 'calm',
      writing: isWriting(stat.bySide[side].lastTs, now),
    });
  }
  const rank = (h: SourceHalf): number => {
    const count = h.stat.bySide[side];
    return h.heat === 'error' ? 0 : h.heat === 'warn' ? 1 : count.errors > 0 ? 2 : count.warnings > 0 ? 3 : 4;
  };
  return halves.sort((a, b) => {
    const ca = a.stat.bySide[side];
    const cb = b.stat.bySide[side];
    return rank(a) - rank(b) || cb.errors - ca.errors || cb.warnings - ca.warnings || cb.lines - ca.lines;
  });
}

/**
 * The main loop's last freeze, read from the watchdog's own warning
 * (`[FREEZE-WATCHDOG] main loop silent for 5217 ms …`), or null.
 */
export function lastMainFreeze(state: TowerState): { ms: number; ts: number; count: number } | null {
  let found: { ms: number; ts: number; count: number } | null = null;
  for (const p of state.problems.values()) {
    const m = /main loop silent for (\d+) ms/.exec(p.head);
    if (!m) continue;
    if (found === null || p.lastTs > found.ts) found = { ms: Number(m[1]), ts: p.lastTs, count: p.count };
  }
  return found;
}
