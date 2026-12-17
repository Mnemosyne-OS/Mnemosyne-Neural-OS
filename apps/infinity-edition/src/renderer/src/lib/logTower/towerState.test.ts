// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * towerState.test.ts — the journal counted per app, and its errors counted
 * per PROBLEM.
 *
 * Measured on 2026-11-18: 377 errors that day, 370 of them one warning, and a
 * 2 000-line buffer that this machine fills in about twenty-six minutes.
 */
import { describe, it, expect } from 'vitest';
import {
  emptyTower, ingest, problemKey, rankSources, rankProblems, heatOf, isFresh, nextFreshExpiry,
  lastMainFreeze, sideTotals, countIsFloor, journalLine, problemsText, halfHeats, halfKey, rankHalves,
  ENTRIES_MAX, PROBLEMS_MAX, STAMPS_MAX, SOURCES_MAX, FRESH_MS, WRITING_MS, isWriting,
  type RawLogEntry,
} from './towerState';
import {
  REVIEW_DUPLICATE_KEY, EXPLORER_DUPLICATE_KEY, EXPLORER_OTHER_KEY, VOICE_RENDER_FAILED, VOICE_RENDER_FAILED_AGAIN,
  BRAIN_PAUSED, EMBED_GPU_IDLE, FREEZE, VAULT_MOUNT_FAILED, EXPLORER_THUMB,
} from './logFixtures';
import { formatConsoleArgs } from '../errorCapture';

const line = (ts: number, level: RawLogEntry['level'], text: string): RawLogEntry => ({ ts, level, text });
/** Two letters per index, and letters only: a digit would be flattened out of a problem's key. */
const word = (i: number) => String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26));

describe('ingest', () => {
  it('counts lines, errors and warnings per source', () => {
    const state = ingest(emptyTower(), [
      line(1, 'log', EMBED_GPU_IDLE),
      line(2, 'error', REVIEW_DUPLICATE_KEY),
      line(3, 'error', EXPLORER_DUPLICATE_KEY),
      line(4, 'error', REVIEW_DUPLICATE_KEY),
      line(5, 'error', VOICE_RENDER_FAILED),
    ]);
    expect(state.lines).toBe(5);
    expect(state.errors).toBe(4);
    expect(state.sources.get('window:review')).toMatchObject({ lines: 2, errors: 2, lastErrorTs: 4 });
    expect(state.sources.get('window:explorer')).toMatchObject({ lines: 1, errors: 1 });
    expect(state.sources.get('engine:models')).toMatchObject({ lines: 1, errors: 0, lastErrorTs: null });
    expect(state.since).toBe(1);
  });

  it('keeps one row per distinct problem, with how often and when', () => {
    const batch = Array.from({ length: 370 }, (_, i) => line(100 + i, 'error', REVIEW_DUPLICATE_KEY));
    const state = ingest(emptyTower(), [...batch, line(900, 'error', VOICE_RENDER_FAILED)]);
    expect(state.errors).toBe(371);
    expect(state.problems.size).toBe(2);
    const review = [...state.problems.values()].find(p => p.sourceId === 'window:review');
    expect(review).toMatchObject({ count: 370, firstTs: 100, lastTs: 469, level: 'error', side: 'renderer' });
    // The latest ones are kept, and exactly as many as the bound allows.
    expect(review?.stamps).toHaveLength(STAMPS_MAX);
    expect(review?.stamps[0]).toBe(469 - STAMPS_MAX + 1);
    expect(review?.stamps[review.stamps.length - 1]).toBe(469);
  });

  it('treats two render ids, or two generated keys, as the same problem', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', VOICE_RENDER_FAILED),
      line(2, 'error', VOICE_RENDER_FAILED_AGAIN),
      line(3, 'error', REVIEW_DUPLICATE_KEY),
      line(4, 'error', REVIEW_DUPLICATE_KEY.replace('rv_0mwfnnlrvoz5tx68', 'rv_0mwivg1v9zbi2l3u')),
    ]);
    expect(state.problems.size).toBe(2);
    expect(problemKey('error', 's', 'took 12 ms')).toBe(problemKey('error', 's', 'took 4031 ms'));
  });

  it('still groups them once the key is written INSIDE the message (errorCapture fills %s)', () => {
    const filled = (key: string) => [
      `[renderer] Warning: Encountered two children with the same key, \`${key}\`. Keys should be unique so that components maintain their identity across updates.`,
      '    at div',
      '    at FilmPage (http://localhost:5175/src/components/widgets/review/FilmPage.tsx:138:11)',
    ].join('\n');
    const state = ingest(emptyTower(), [
      line(1, 'error', filled('rv_0mwfnnlrvoz5tx68')),
      line(2, 'error', filled('rv_0mwj0b6omnnwv0ck')),
    ]);
    expect(state.problems.size).toBe(1);
    const [problem] = [...state.problems.values()];
    expect(problem).toMatchObject({ count: 2, sourceId: 'window:review' });
    // The card quotes the latest occurrence, with its real key.
    expect(problem?.head).toContain('`rv_0mwj0b6omnnwv0ck`');
  });

  it('keeps the Explorer warning ONE problem whichever folder is listed twice: its keys are paths, with spaces', () => {
    // What the journal writes since lot 3: React's own arguments through errorCapture's formatter.
    const FORMAT = 'Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.%s';
    const STACK = '\n    at section\n    at nav\n    at ExplorerSidebar (http://localhost:5175/src/components/widgets/explorer/ExplorerSidebar.tsx:40:43)\n    at div';
    const written = (key: string) => `[renderer] ${formatConsoleArgs([FORMAT, key, STACK])}`;
    const state = ingest(emptyTower(), [
      line(1, 'error', written('C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS\\docs\\architecture')),
      line(2, 'error', written(EXPLORER_OTHER_KEY)),
      line(3, 'error', written('C:\\Users\\ada\\Documents\\INFINITY\\notes\\chronicles')),
    ]);
    expect([...state.problems.values()].map(p => [p.sourceId, p.count])).toEqual([['window:explorer', 3]]);
    // The card still quotes the latest folder, verbatim.
    expect([...state.problems.values()][0]?.head).toContain('`C:\\Users\\ada\\Documents\\INFINITY\\notes\\chronicles`');

    // A short path with a space leaves no run of two separators: only the
    // backticks around it say where it starts and ends.
    const short = ingest(emptyTower(), [
      line(1, 'error', written('D:\\My Notes\\inbox')),
      line(2, 'error', written('D:\\My Notes\\archive')),
      line(3, 'error', written('notes/drafts')),
    ]);
    expect([...short.problems.values()].map(p => p.count)).toEqual([3]);
  });

  it('folds a bare path too: one refusal for every file of a folder is one problem', () => {
    // Verbatim, main-2026-11-12.log 07:54:42, three of the files of one folder.
    const thumb = (file: string) => `[EXPLORER-THUMB] no shell thumbnail for C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS\\docs\\architecture\\${file} - Failed to get thumbnail from local thumbnail cache reference`;
    const state = ingest(emptyTower(), [
      line(1, 'warn', thumb('01_core-rag.md')),
      line(2, 'warn', thumb('02_ui-rules.md')),
      line(3, 'warn', thumb('08_multi-vault-weighted-rag-phase42.md')),
    ]);
    expect([...state.problems.values()].map(p => p.count)).toEqual([3]);
  });

  it('keeps two problems apart when what is in backticks is WHAT failed, not which file', () => {
    const update = (a: string, b: string) =>
      `[renderer] Warning: Cannot update a component (\`${a}\`) while rendering a different component (\`${b}\`).`;
    const state = ingest(emptyTower(), [
      line(1, 'error', update('ChatWidget', 'ModelPicker')),
      line(2, 'error', update('VaultTile', 'SpineStudio')),
    ]);
    expect(state.problems.size).toBe(2);
    // And a word with one slash in it is not a path.
    expect(problemKey('error', 's', 'read/write refused')).not.toContain('<path>');
  });

  it('counts one failure once, whichever workspace it hit', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', VAULT_MOUNT_FAILED),
      line(2, 'error', VAULT_MOUNT_FAILED.replace(/app-god-s-eye-view/g, 'app-mnemosyne-plugins-mnemo-clio')),
    ]);
    expect(state.problems.size).toBe(1);
    // The row quotes the latest one, verbatim.
    expect([...state.problems.values()][0]).toMatchObject({ count: 2 });
    expect([...state.problems.values()][0]?.head).toContain('app-mnemosyne-plugins-mnemo-clio');
  });

  it('names a problem by its first line, and keeps the payload under it as detail', () => {
    const text = '[IMG] ✗ gemini · gemini-2.5-flash-image · Gemini 402: {\n  "error": {\n    "code": 402\n  }\n}';
    const [problem] = [...ingest(emptyTower(), [line(1, 'error', text)]).problems.values()];
    expect(problem?.head).toBe('[IMG] ✗ gemini · gemini-2.5-flash-image · Gemini 402: {');
    expect(problem?.body).toContain('"code": 402');
  });

  it('keeps the same message apart when it comes from two apps, or at two levels', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', REVIEW_DUPLICATE_KEY),
      line(2, 'error', EXPLORER_DUPLICATE_KEY),
      line(3, 'warn', VOICE_RENDER_FAILED),
      line(4, 'error', VOICE_RENDER_FAILED),
    ]);
    expect(state.problems.size).toBe(4);
  });

  it('holds a problem after the lines that carried it have left the buffer', () => {
    const chatter = Array.from({ length: ENTRIES_MAX + 50 }, (_, i) => line(10 + i, 'log', `[DEV-VAULT] row ${i}`));
    const state = ingest(ingest(emptyTower(), [line(1, 'error', VOICE_RENDER_FAILED)]), chatter);
    expect(state.entries).toHaveLength(ENTRIES_MAX);
    expect(state.entries.some(e => e.level === 'error')).toBe(false);
    expect(state.problems.size).toBe(1);
    expect(state.errors).toBe(1);
    expect(state.lastError?.text).toBe(VOICE_RENDER_FAILED);
  });

  it('folds identical lines in a row into one entry with a count', () => {
    const state = ingest(emptyTower(), [
      line(1, 'log', BRAIN_PAUSED), line(2, 'log', BRAIN_PAUSED), line(3, 'log', BRAIN_PAUSED),
      line(4, 'log', EMBED_GPU_IDLE), line(5, 'log', BRAIN_PAUSED),
    ]);
    expect(state.entries.map(e => [e.repeat, e.ts])).toEqual([[3, 3], [1, 4], [1, 5]]);
    expect(state.lines).toBe(5);
    expect(state.entries[0]?.body).toBe('[brain] paused while a window moves');
    expect(new Set(state.entries.map(e => e.seq)).size).toBe(3);
  });

  it("folds the watchdog's frame lines into the freeze they belong to", () => {
    const state = ingest(emptyTower(), FREEZE.map((text, i) => line(50 + i, 'warn', text)));
    // Nine warn-level lines, ONE warning.
    expect(state.lines).toBe(9);
    expect(state.warnings).toBe(1);
    expect(state.problems.size).toBe(1);
    const [freeze] = [...state.problems.values()];
    expect(freeze?.body).toContain('at runDocImageBackfill');
    expect(lastMainFreeze(state)).toEqual({ ms: 5217, ts: 50, count: 1 });
  });

  it('does not fold a frame line that follows another source\'s problem', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', VOICE_RENDER_FAILED),
      line(2, 'warn', FREEZE[1]),
    ]);
    expect(state.problems.size).toBe(2);
    expect(state.warnings).toBe(1);
  });

  it('never grows past its bounds, and lets a warning go before an error', () => {
    const errors = Array.from({ length: 5 }, (_, i) => line(i, 'error', `[voice] distinct error ${word(i)}`));
    const warns = Array.from({ length: PROBLEMS_MAX }, (_, i) => line(100 + i, 'warn', `[RAG] distinct warning ${word(i)}`));
    const state = ingest(emptyTower(), [...errors, ...warns]);
    expect(state.problems.size).toBe(PROBLEMS_MAX);
    expect([...state.problems.values()].filter(p => p.level === 'error')).toHaveLength(5);
    // Among the warnings, the oldest went: the five first written are gone, the last is there.
    const heads = [...state.problems.values()].map(p => p.head);
    expect(heads).not.toContain(`[RAG] distinct warning ${word(4)}`);
    expect(heads).toContain(`[RAG] distinct warning ${word(5)}`);
    expect(heads).toContain(`[RAG] distinct warning ${word(PROBLEMS_MAX - 1)}`);
  });

  it('files a source past the bound under the unattributed one, and still counts its lines', () => {
    const tag = (i: number) => `ZZ${word(i).toUpperCase()}`;
    const batch = Array.from({ length: SOURCES_MAX + 5 }, (_, i) => line(i, 'log', `[${tag(i)}] hello`));
    const state = ingest(emptyTower(), batch);
    // The bound, plus the one row the overflow is filed under.
    expect(state.sources.size).toBe(SOURCES_MAX + 1);
    expect(state.sources.has(`tag:${tag(SOURCES_MAX - 1)}`)).toBe(true);
    expect(state.sources.has(`tag:${tag(SOURCES_MAX)}`)).toBe(false);
    expect(state.sources.get('unknown')).toMatchObject({ lines: 5 });
    expect(state.lines).toBe(SOURCES_MAX + 5);
    // A source already on the rail keeps counting once the bound is reached.
    const again = ingest(state, [line(999, 'log', `[${tag(0)}] hello again`)]);
    expect(again.sources.get(`tag:${tag(0)}`)).toMatchObject({ lines: 2 });
  });

  it('knows which counts are a floor: the renderer folds identical errors before the journal sees them', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', REVIEW_DUPLICATE_KEY),
      line(2, 'error', VOICE_RENDER_FAILED),
    ]);
    const bySource = (id: string) => [...state.problems.values()].find(p => p.sourceId === id);
    const review = bySource('window:review');
    const voice = bySource('engine:voice');
    expect(review && countIsFloor(review)).toBe(true);
    expect(voice && countIsFloor(voice)).toBe(false);
  });

  it('returns a new state and leaves the previous one untouched', () => {
    const before = ingest(emptyTower(), [line(1, 'error', VOICE_RENDER_FAILED)]);
    const after = ingest(before, [line(2, 'error', VOICE_RENDER_FAILED_AGAIN)]);
    expect(after).not.toBe(before);
    expect(before.errors).toBe(1);
    expect([...before.problems.values()][0]?.count).toBe(1);
    expect(ingest(after, [])).toBe(after);
  });
});

describe('what moves, and until when', () => {
  const now = 1_000_000;

  it('calls a source hot only while its last problem is recent', () => {
    const state = ingest(emptyTower(), [
      line(now - 1_000, 'error', VOICE_RENDER_FAILED),
      line(now - FRESH_MS - 1, 'error', REVIEW_DUPLICATE_KEY),
      line(now - 5_000, 'warn', FREEZE[0]),
    ]);
    const heat = (id: string) => { const s = state.sources.get(id); return s ? heatOf(s, now) : null; };
    expect(heat('engine:voice')).toBe('error');
    expect(heat('window:review')).toBe('calm');
    expect(heat('engine:system')).toBe('warn');
    expect(isFresh(null, now)).toBe(false);
  });

  it('knows when the last fresh problem expires, and that nothing does after it', () => {
    const state = ingest(emptyTower(), [
      line(now - 100_000, 'error', VOICE_RENDER_FAILED),
      line(now - 10_000, 'warn', FREEZE[0]),
    ]);
    expect(nextFreshExpiry(state, now)).toBe(now - 100_000 + FRESH_MS);
    expect(nextFreshExpiry(state, now + FRESH_MS)).toBeNull();
    expect(nextFreshExpiry(emptyTower(), now)).toBeNull();
  });

  it('wakes for each problem of a source, not only for the last one', () => {
    // One source, two distinct problems: the first card must stop moving when
    // ITS two minutes end, not when the source's latest failure does.
    const state = ingest(emptyTower(), [
      line(now - 100_000, 'error', '[voice] render failed: voice not downloaded'),
      line(now - 10_000, 'error', '[voice] the sidecar is gone'),
    ]);
    expect(state.problems.size).toBe(2);
    expect(state.sources.get('engine:voice')?.lastErrorTs).toBe(now - 10_000);
    expect(nextFreshExpiry(state, now)).toBe(now - 100_000 + FRESH_MS);
  });

  it('ranks what is failing now first, then what failed, then what talks most', () => {
    const state = ingest(emptyTower(), [
      line(now - FRESH_MS - 5, 'error', REVIEW_DUPLICATE_KEY),
      line(now - 4_000, 'log', EMBED_GPU_IDLE), line(now - 3_000, 'log', EMBED_GPU_IDLE),
      line(now - 2_000, 'error', VOICE_RENDER_FAILED),
    ]);
    expect(rankSources(state, now).map(s => s.source.id))
      .toEqual(['engine:voice', 'window:review', 'engine:models']);
  });

  it('counts what each side of the bridge got wrong, and which side is failing now', () => {
    const state = ingest(emptyTower(), [
      line(now - FRESH_MS - 9, 'error', REVIEW_DUPLICATE_KEY),
      line(now - FRESH_MS - 8, 'error', REVIEW_DUPLICATE_KEY),
      line(now - 3_000, 'warn', FREEZE[0]),
      line(now - 2_000, 'error', VOICE_RENDER_FAILED),
    ]);
    expect(sideTotals(state, now)).toEqual({
      renderer: { errors: 2, warnings: 0, heat: 'calm' },
      main: { errors: 1, warnings: 1, heat: 'error' },
    });
    // A warning alone heats its side as a warning, and an old error not at all.
    const warned = ingest(emptyTower(), [line(now - 3_000, 'warn', FREEZE[0])]);
    expect(sideTotals(warned, now).main.heat).toBe('warn');
  });

  it('lists errors before warnings, the latest first, for one app or for all', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', REVIEW_DUPLICATE_KEY),
      line(2, 'warn', FREEZE[0]),
      line(3, 'error', VOICE_RENDER_FAILED),
    ]);
    expect(rankProblems(state, null).map(p => p.sourceId))
      .toEqual(['engine:voice', 'window:review', 'engine:system']);
    expect(rankProblems(state, 'window:review')).toHaveLength(1);
  });
});

describe('a half that is writing now', () => {
  const now = 10_000_000;
  const half = (state: ReturnType<typeof emptyTower>, id: string, side: 'main' | 'renderer', at = now) =>
    rankHalves(state, side, at).find(h => h.stat.source.id === id);

  it('is the side that wrote a line in the last few seconds, whatever its level', () => {
    const state = ingest(emptyTower(), [
      line(now - 1_000, 'log', EXPLORER_THUMB),          // main wrote for the Explorer just now
      line(now - 60_000, 'error', EXPLORER_DUPLICATE_KEY), // its renderer code, a minute ago
    ]);
    expect(half(state, 'window:explorer', 'main')?.writing).toBe(true);
    expect(half(state, 'window:explorer', 'renderer')?.writing).toBe(false);
    expect(state.sources.get('window:explorer')?.bySide.main.lastTs).toBe(now - 1_000);
  });

  it('goes by the time the line was written, so a journal read at opening lights nothing', () => {
    const state = ingest(emptyTower(), [line(now - 3_600_000, 'log', EXPLORER_THUMB)]);
    expect(half(state, 'window:explorer', 'main')?.writing).toBe(false);
  });

  it('keeps the latest time when lines arrive out of order', () => {
    const state = ingest(emptyTower(), [line(now - 1_000, 'log', EXPLORER_THUMB), line(now - 90_000, 'log', EXPLORER_THUMB)]);
    expect(state.sources.get('window:explorer')?.bySide.main.lastTs).toBe(now - 1_000);
  });

  it('stops after WRITING_MS, and the clock is told when', () => {
    const state = ingest(emptyTower(), [line(now - 1_000, 'log', EXPLORER_THUMB)]);
    expect(isWriting(now - 1_000, now)).toBe(true);
    expect(isWriting(now - WRITING_MS, now)).toBe(false);
    expect(isWriting(null, now)).toBe(false);
    // Nothing failed: the only thing that ends is the writing.
    expect(nextFreshExpiry(state, now)).toBe(now - 1_000 + WRITING_MS);
    expect(nextFreshExpiry(state, now - 1_000 + WRITING_MS)).toBeNull();
    expect(half(state, 'window:explorer', 'main', now - 1_000 + WRITING_MS)?.writing).toBe(false);
  });

  it('changes nothing to the order of the halves', () => {
    const quiet = ingest(emptyTower(), [
      line(now - 3_600_000, 'log', EMBED_GPU_IDLE), line(now - 3_600_000, 'log', EMBED_GPU_IDLE),
      line(now - 3_600_000, 'log', EXPLORER_THUMB),
    ]);
    const before = rankHalves(quiet, 'main', now).map(h => h.stat.source.id);
    const after = rankHalves(ingest(quiet, [line(now - 500, 'log', EXPLORER_THUMB)]), 'main', now).map(h => h.stat.source.id);
    // The Explorer wrote just now and still has fewer lines: it stays behind.
    expect(after).toEqual(before);
  });
});

describe('the two writers of a source', () => {
  const now = 1_000_000;

  it('counts what each side of the bridge wrote for one window', () => {
    const state = ingest(emptyTower(), [
      line(1, 'error', EXPLORER_DUPLICATE_KEY), // its renderer code
      line(2, 'warn', EXPLORER_THUMB),          // its main-side half, twice
      line(3, 'warn', EXPLORER_THUMB),
    ]);
    expect(state.sources.get('window:explorer')).toMatchObject({
      lines: 3, errors: 1, warnings: 2,
      bySide: { renderer: { lines: 1, errors: 1, warnings: 0 }, main: { lines: 2, errors: 0, warnings: 2 } },
    });
  });

  it('lights a half and its process from the same problem, never one without the other', () => {
    const state = ingest(emptyTower(), [
      line(now - 500_000, 'error', EXPLORER_DUPLICATE_KEY), // old, written by the interface
      line(now - 1_000, 'warn', EXPLORER_THUMB),            // fresh, written by main
    ]);
    const hot = halfHeats(state, now);
    expect(hot.get(halfKey('window:explorer', 'main'))).toBe('warn');
    expect(hot.has(halfKey('window:explorer', 'renderer'))).toBe(false);
    // The process a hot half is tied to is hot too, and the other one is not.
    const sides = sideTotals(state, now);
    expect([sides.main.heat, sides.renderer.heat]).toEqual(['warn', 'calm']);
    // An error on a half outranks a warning on it, whichever came last.
    const both = ingest(state, [
      line(now - 900, 'error', '[EXPLORER-THUMB] cache unreadable'),
      line(now - 800, 'warn', EXPLORER_THUMB),
    ]);
    expect(halfHeats(both, now).get(halfKey('window:explorer', 'main'))).toBe('error');
  });

  it('lists a source under each side that wrote for it, what is failing there first', () => {
    const state = ingest(emptyTower(), [
      line(now - 500_000, 'error', EXPLORER_DUPLICATE_KEY),
      line(now - 400_000, 'log', EMBED_GPU_IDLE),
      line(now - 1_000, 'warn', EXPLORER_THUMB),
      line(now - 900, 'log', BRAIN_PAUSED),
    ]);
    expect(rankHalves(state, 'renderer', now).map(h => [h.stat.source.id, h.heat])).toEqual([
      ['window:explorer', 'calm'], ['engine:board', 'calm'],
    ]);
    expect(rankHalves(state, 'main', now).map(h => [h.stat.source.id, h.heat])).toEqual([
      ['window:explorer', 'warn'], ['engine:models', 'calm'],
    ]);
  });
});

describe('journalLine', () => {
  it('writes a line as the journal file has it: stamp, level, the renderer marker, a repeat', () => {
    const ts = Date.UTC(2026, 10, 18, 0, 32, 36, 435);
    expect(journalLine({ ts, level: 'error', side: 'renderer', body: 'Warning: x', repeat: 1 }))
      .toBe('2026-11-18T00:32:36.435Z [ERROR] [renderer] Warning: x');
    expect(journalLine({ ts, level: 'warn', side: 'main', body: '[RAG] slow', repeat: 3 }))
      .toBe('2026-11-18T00:32:36.435Z [WARN] [RAG] slow ×3');
  });
});

describe('problemsText', () => {
  it('gives the errors alone, or the warnings alone: one block per distinct problem, the latest first', () => {
    const ts = Date.UTC(2026, 10, 18, 0, 32, 36, 435);
    const state = ingest(emptyTower(), [
      { ts, level: 'error', text: '[voice] sidecar died' },
      { ts: ts + 1000, level: 'warn', text: '[RAG] slow' },
      { ts: ts + 2000, level: 'error', text: '[voice] sidecar died' },
      { ts: ts + 3000, level: 'error', text: '[EMBED] no model' },
      { ts: ts + 4000, level: 'log', text: '[RAG] 12 chunks' },
    ]);
    // No warning, no calm line; the error seen twice is one block that says so.
    expect(problemsText(state, 'error')).toBe([
      '2026-11-18T00:32:39.435Z [ERROR] [EMBED] no model',
      '2026-11-18T00:32:38.435Z [ERROR] [voice] sidecar died ×2',
    ].join('\n\n'));
    expect(problemsText(state, 'warn')).toBe('2026-11-18T00:32:37.435Z [WARN] [RAG] slow');
    expect(problemsText(emptyTower(), 'error')).toBe('');
  });
});
