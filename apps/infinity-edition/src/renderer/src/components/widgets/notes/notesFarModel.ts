// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesFarModel — what the Notes window is, reduced to what survives distance.
 *
 * Pure on purpose, and in its own file: `NotesFar.tsx` exports a component, and
 * a module that exports a component AND values is the pair React Fast Refresh
 * refuses — every save above it would reload the whole Pad (doc 59 §6.8, learnt
 * the hard way on `WeightSlider.tsx`).
 *
 * ## The three questions it answers
 *
 * 1. **What is open** — `workspaceLabel`. Three different answers that must not
 *    be merged: a note (name it), a special view (the map, the board — NOT a
 *    note, and saying "note ouverte: Neural Map" would be the window lying), or
 *    nothing at all.
 * 2. **What was touched last** — `recentNotes`, ranked on the file's own mtime,
 *    with `heroAge` splitting the newest one's age into a number and a unit so
 *    the view can set them at two different scales.
 * 3. **Whether this vault is being written in** — `writingPulse`, one count per
 *    local day plus the size of the census. A shape survives distance where a
 *    list of titles does not, and it is the only number this window states.
 *
 * `census` is the one walk all three of those share, and `farBands` decides
 * which of them the box is tall enough to draw.
 *
 * ## Why mtime and not "recently opened"
 *
 * Recency of OPENING lives in the app's memory and resets with it: after a
 * restart, the window with a "5 last notes" rail would have nothing to put in
 * it while the notes are all still there on disk. mtime is the ground truth, it
 * survives restarts, and it also counts writes made from outside this app (the
 * chat archiver, DocWatch, an editor in another window).
 *
 * 🚨 It measures MODIFICATION, so that is what the label says. Calling a
 * mtime rail "recently opened" would be a different claim than the one measured
 * — reading a note does not touch its mtime, and a note the app rewrote for you
 * would show up as something you worked on.
 *
 * 🚨 A file whose stat FAILED comes back with `mtime: 0` (dialog:readDir keeps
 * zeroed stats for an entry that vanished mid-scan). Zero is not a measurement,
 * it is the absence of one: such a file is left OUT of the ranking rather than
 * dated to 1970 and shown as the oldest note in the vault.
 *
 * @module widgets/notes/notesFarModel
 */
import type { NoteFile, NoteTab } from './NotesAppTypes';

/** Extensions the notes app can actually open in an editor (openNote's guard). */
const EDITABLE = /\.(md|mdx|txt|rst|adoc)$/i;

export interface RecentNote {
  path: string;
  /** Frontmatter title when the content is known, the file name otherwise. */
  title: string;
  /** Milliseconds since the epoch. Always a real measurement — never 0. */
  mtime: number;
  /** True when this note is already open — a tab, or its own window. */
  open: boolean;
}

/**
 * The notes most recently written to, newest first.
 *
 * @param files - The explorer's top-level listing
 * @param subFolderFiles - Everything the deep crawl listed, folder by folder
 * @param openPaths - Paths already open (a tab here, or a detached window),
 *   so the rail can mark them
 * @param contents - Preloaded note contents, for frontmatter titles (optional)
 * @param limit - How many to return
 */
export function recentNotes(
  files: NoteFile[],
  subFolderFiles: Record<string, NoteFile[]>,
  openPaths: ReadonlySet<string>,
  contents: Record<string, string> = {},
  limit = 5,
): RecentNote[] {
  return census(files, subFolderFiles)
    .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
    .slice(0, Math.max(0, limit))
    .map(f => ({
      path: f.path,
      title: noteTitle(f, contents[f.path]),
      mtime: f.mtime as number,
      open: openPaths.has(f.path),
    }));
}

/**
 * Every note the far view is entitled to count, once each.
 *
 * The crawl lists a folder under its own key AND the top-level listing repeats
 * the root's children, so a walk without this returns some notes twice — which
 * a ranking survives (the same file, adjacent) but a COUNT does not.
 *
 * 🚨 A file whose stat failed carries `mtime: 0`, which is the absence of a
 * measurement and not a date. It is left out here rather than dated to 1970,
 * so it can neither top the recency rail nor land in a histogram bucket. It is
 * therefore also out of the total, and the total says what it counted: notes
 * this window could date.
 */
export function census(
  files: NoteFile[],
  subFolderFiles: Record<string, NoteFile[]>,
): NoteFile[] {
  const byPath = new Map<string, NoteFile>();
  for (const f of [...files, ...Object.values(subFolderFiles).flat()]) {
    if (f.isDirectory) continue;
    if (!EDITABLE.test(f.name)) continue;
    if (!f.mtime || f.mtime <= 0) continue;
    const seen = byPath.get(f.path);
    if (!seen || (seen.mtime ?? 0) < f.mtime) byPath.set(f.path, f);
  }
  return [...byPath.values()];
}

/**
 * What to call a note: its declared title, or its file name.
 *
 * The tabs read the title out of the frontmatter, so a rail built off the file
 * name alone would give the same note two different names in the same window.
 */
export function noteTitle(file: NoteFile, content?: string): string {
  const declared = content ? frontmatterTitle(content) : '';
  if (declared) return declared;
  return file.name.replace(/\.(md|mdx|txt|rst|adoc)$/i, '');
}

/** The `title:` line of a note's frontmatter, empty when it declares none. */
function frontmatterTitle(content: string): string {
  const block = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!block?.[1]) return '';
  const line = block[1].match(/^title:\s*(.*?)$/m);
  return line?.[1] ? line[1].replace(/['"]/g, '').trim() : '';
}

/**
 * What the workspace is showing, as a shape the view cannot get wrong.
 *
 * Modelled on `vaultFarModel.selectorLabel`: the three cases come back as
 * DIFFERENT shapes rather than as a string plus a flag, so the badge cannot
 * accidentally dress a special view as a note (it wears the note's spine
 * colour, and a map has no spine).
 */
export type WorkspaceLabel =
  | { kind: 'note'; path: string; title: string; spine: string; dirty: boolean }
  | { kind: 'view'; view: 'kanban' | 'mindmap' | 'neuralmap'; title: string }
  | { kind: 'none' };

/**
 * @param tabs - Every open tab
 * @param activeLeftTabId - The left pane's tab, which is the one being read
 * @param activeRightTabId - The right pane's, consulted only when the left has none
 */
export function workspaceLabel(
  tabs: NoteTab[],
  activeLeftTabId: string | null,
  activeRightTabId: string | null,
): WorkspaceLabel {
  const active = tabs.find(t => t.id === activeLeftTabId)
    ?? tabs.find(t => t.id === activeRightTabId);
  if (!active) return { kind: 'none' };
  if (active.type === 'note') {
    return {
      kind: 'note',
      path: active.path ?? active.id,
      title: active.title,
      spine: active.spine || '',
      dirty: !!active.isDirty,
    };
  }
  return { kind: 'view', view: active.type, title: active.title };
}

/** Every open NOTE tab, in the order the workspace holds them. */
export function openNoteTabs(tabs: NoteTab[]): Array<{ id: string; title: string; spine: string }> {
  return tabs
    .filter(t => t.type === 'note')
    .map(t => ({ id: t.id, title: t.title, spine: t.spine || '' }));
}

/** Paths of the open note tabs — what `recentNotes` marks its rows against. */
export function openNotePaths(tabs: NoteTab[]): Set<string> {
  return new Set(tabs.filter(t => t.type === 'note' && t.path).map(t => t.path as string));
}

// ── How long ago ─────────────────────────────────────────────────────────────

/**
 * An age as a locale key plus its number, never as a formatted string: the rail
 * is rendered in seven languages and a "3 min" built here would be English in
 * all of them.
 *
 * Coarse on purpose — this is read from across the board, where the difference
 * between 3 and 4 minutes is not why anyone is looking. Anything older than a
 * year is `longAgo`, with no number: pretending to count 400 weeks is precision
 * nobody asked for.
 *
 * @param mtime - Milliseconds since the epoch
 * @param now - Reference instant, injected so this stays testable
 * @returns null when the age cannot be stated (no measurement, or a clock that
 *   puts the file in the future) — the view then renders NOTHING rather than a
 *   fabricated "0 min".
 */
export function noteAge(mtime: number, now: number): { key: string; n: number } | null {
  if (!Number.isFinite(mtime) || mtime <= 0 || !Number.isFinite(now)) return null;
  const ms = now - mtime;
  // A file dated in the future is a clock disagreement, not an age. A minute of
  // slack absorbs the ordinary case (a save timestamped a beat ahead).
  if (ms < -60_000) return null;
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return { key: 'notes.far.ageNow', n: 0 };
  const m = Math.floor(s / 60);
  if (m < 60) return { key: 'notes.far.ageMinutes', n: m };
  const h = Math.floor(m / 60);
  if (h < 24) return { key: 'notes.far.ageHours', n: h };
  const d = Math.floor(h / 24);
  if (d < 7) return { key: 'notes.far.ageDays', n: d };
  const w = Math.floor(d / 7);
  if (w < 53) return { key: 'notes.far.ageWeeks', n: w };
  return { key: 'notes.far.ageLongAgo', n: 0 };
}

/**
 * The same age, split so the hero can set the NUMBER at one scale and the unit
 * at another — which is the whole point of a hero, and impossible against
 * `noteAge`'s pre-assembled "{{n}} h ago".
 *
 * Two shapes rather than a number plus a flag: "just now" and "over a year ago"
 * have NO number, and a hero that printed `0` big above them would be stating a
 * measurement that was never taken.
 *
 * 🪤 The unit keys are ABBREVIATIONS on purpose. A spelled-out unit needs a
 * plural, in seven languages, three of which do not agree on how many plural
 * forms exist — and this file has no plural machinery. "9 h" is correct in all
 * of them; "1 hours" is wrong in most.
 *
 * Built on `noteAge` rather than beside it: one clock rule, so the hero and the
 * rows under it can never disagree about how old the same note is.
 */
export type HeroAge =
  | { kind: 'count'; n: number; unitKey: string }
  | { kind: 'phrase'; key: string };

export function heroAge(mtime: number, now: number): HeroAge | null {
  const age = noteAge(mtime, now);
  if (!age) return null;
  switch (age.key) {
    case 'notes.far.ageMinutes': return { kind: 'count', n: age.n, unitKey: 'notes.far.unitMinutes' };
    case 'notes.far.ageHours': return { kind: 'count', n: age.n, unitKey: 'notes.far.unitHours' };
    case 'notes.far.ageDays': return { kind: 'count', n: age.n, unitKey: 'notes.far.unitDays' };
    case 'notes.far.ageWeeks': return { kind: 'count', n: age.n, unitKey: 'notes.far.unitWeeks' };
    default: return { kind: 'phrase', key: age.key };
  }
}

// ── What fits in the box ─────────────────────────────────────────────────────

/**
 * The rail never grows past this, however tall the window gets: past four rows
 * it is a file tree again, and a file tree is what distance destroyed.
 */
export const MAX_FAR_ROWS = 4;

export interface FarBands {
  /** Draw the day strip. */
  showPulse: boolean;
  /** How many rows fit UNDER the hero (the hero is not one of them). */
  rowCount: number;
  /**
   * The height the strip was given room for, handed back so the view draws the
   * band it was granted. Computing it a second time up there is how the space
   * reserved and the space taken drift apart.
   */
  pulseH: number;
}

/**
 * Which bands the box can afford, given the scale the view is drawing at.
 *
 * The bar and the hero are this view's reason to exist and are not negotiable;
 * the pulse and the rows are dropped in that order. Pure, and here rather than
 * in the component, because jsdom has no layout: inside a test every box is
 * zero-high, so arithmetic living in the view is arithmetic no test can reach.
 *
 * 🪤 An UNMEASURED box (before the first ResizeObserver) returns everything
 * rather than nothing. Withholding a band because nobody has measured yet reads
 * as a missing feature, and the root clips its overflow, so the worst an
 * over-full first frame costs is one frame. This is NOT the vault Pad's
 * fabricated-cap trap: nothing here is ever SHOWN as a count of what was left
 * out, so an unmeasured box states nothing it cannot back.
 */
export function farBands(boxH: number, unit: number, pad: number, hasPulse: boolean): FarBands {
  const pulseH = Math.round(unit * 1.05);
  if (!Number.isFinite(boxH) || boxH <= 0) {
    return { showPulse: hasPulse, rowCount: MAX_FAR_ROWS, pulseH };
  }
  const gap = Math.round(pad * 0.75);
  const barH = Math.round(unit * 0.66);
  const heroH = Math.round(unit * 1.9);
  const rowH = Math.round(unit * 0.7);

  const afterHero = boxH - pad * 2 - barH - heroH - gap * 2;
  const showPulse = hasPulse && afterHero >= pulseH;
  const afterPulse = afterHero - (showPulse ? pulseH + gap : 0);
  return {
    showPulse,
    rowCount: Math.max(0, Math.min(MAX_FAR_ROWS, Math.floor(afterPulse / (rowH + 4)))),
    pulseH,
  };
}

// ── The writing pulse ────────────────────────────────────────────────────────

export interface WritingPulse {
  /**
   * One count per day, OLDEST first, the last entry being today. Always
   * `span` long: a day with nothing written is a MEASURED zero — the census
   * was walked and that day held nothing — which is a different fact from a
   * day outside the window, and the strip draws them differently.
   */
  days: number[];
  /** How many days `days` covers, so the axis label can state its own span. */
  span: number;
  /** Notes in the census. Qualified by `truncated` where it is rendered. */
  total: number;
}

const DAY_MS = 86_400_000;

/**
 * Local midnight for an instant — the day boundary a human reads off a calendar.
 *
 * Exported because the caller memoises the walk: keyed on the file list alone,
 * a session left open overnight keeps drawing yesterday's bar as "today". This
 * value changes exactly once a day, which is the cadence the strip needs, and
 * is all `writingPulse` reads out of `now`.
 */
export function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * How many local days apart two local midnights are.
 *
 * 🪤 ROUNDED, not floored. A local day is 23 or 25 hours long twice a year,
 * and only the SHORT one breaks a floor: 23/24 floors to zero, so on exactly
 * that day every note written yesterday moves onto today's bar. 25/24 floors
 * and rounds alike, which is why testing the autumn shift proves nothing.
 *
 * Its own function so the rule can be exercised with a literal 23-hour gap:
 * a test that waits for the runner's own calendar to shift is a test that does
 * nothing on a machine in a zone that never shifts (UTC-4, say).
 */
export function localDaysApart(fromDayStart: number, toDayStart: number): number {
  return Math.round((toDayStart - fromDayStart) / DAY_MS);
}

/**
 * How much was written per day over the last `span` days, and how many notes
 * exist at all.
 *
 * The shape is the point: a rail of five titles says what was touched, a strip
 * of days says whether this vault is being written in — and a shape survives
 * distance where a title does not.
 *
 * 🚨 Days are LOCAL days, not 24-hour slices off `now`: "today" has to mean the
 * same thing here as on the clock in the corner of the screen.
 *
 * 🪤 The day index is ROUNDED, not floored: a daylight-saving boundary makes a
 * local day 23 or 25 hours long, and flooring that difference silently drops a
 * note into the previous bucket twice a year.
 *
 * A note dated in the future (a clock disagreement, a file copied off another
 * machine) falls outside the window like a three-year-old one: it is counted in
 * `total`, because it exists, and bucketed nowhere, because it has no day here.
 *
 * @param now - Reference instant, injected so this stays testable
 * @param span - How many days the strip covers, today included
 */
export function writingPulse(
  files: NoteFile[],
  subFolderFiles: Record<string, NoteFile[]>,
  now: number,
  span = 14,
): WritingPulse {
  const width = Math.max(1, Math.floor(span));
  const days = new Array<number>(width).fill(0);
  const all = census(files, subFolderFiles);
  if (!Number.isFinite(now)) return { days, span: width, total: all.length };

  const today = startOfLocalDay(now);
  for (const f of all) {
    const back = localDaysApart(startOfLocalDay(f.mtime as number), today);
    if (back < 0 || back >= width) continue;
    days[width - 1 - back] = (days[width - 1 - back] as number) + 1;
  }
  return { days, span: width, total: all.length };
}
