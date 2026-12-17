// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * notesFarModel.test.ts — the rules the Notes window's distance layout draws.
 *
 * The three that matter are the ones an interface gets wrong quietly: a file
 * with no readable mtime must not be dated to 1970 and shown as the oldest note
 * in the vault; a special view must not be named as if it were a note; and an
 * age nobody could measure must come back as nothing rather than as "0 min".
 */
import { describe, it, expect } from 'vitest';
import type { NoteFile, NoteTab } from './NotesAppTypes';
import {
  MAX_FAR_ROWS, census, farBands, heroAge, localDaysApart, noteAge, noteTitle,
  openNotePaths, openNoteTabs, recentNotes, workspaceLabel, writingPulse,
} from './notesFarModel';

const T0 = 1_700_000_000_000;

function file(name: string, mtime: number, dir = '/notes'): NoteFile {
  return { name, path: `${dir}/${name}`, isDirectory: false, mtime };
}

describe('recentNotes', () => {
  it('ranks by mtime, newest first, and stops at the limit', () => {
    const files = [
      file('a.md', T0 - 5_000),
      file('b.md', T0 - 1_000),
      file('c.md', T0 - 9_000),
      file('d.md', T0 - 2_000),
    ];
    const out = recentNotes(files, {}, new Set(), {}, 3);
    expect(out.map(n => n.title)).toEqual(['b', 'd', 'a']);
  });

  it('leaves a file with no measured mtime OUT rather than dating it to 1970', () => {
    // dialog:readDir keeps zeroed stats for an entry that vanished mid-scan.
    // Zero is the absence of a measurement, not an old file.
    const files = [file('vanished.md', 0), file('real.md', T0 - 1_000)];
    const out = recentNotes(files, {}, new Set());
    expect(out.map(n => n.title)).toEqual(['real']);
  });

  it('merges the deep crawl with the top listing, one entry per path', () => {
    const root = [file('a.md', T0 - 3_000)];
    const sub = {
      '/notes': [file('a.md', T0 - 3_000)],
      '/notes/deep': [file('b.md', T0 - 1_000, '/notes/deep')],
    };
    const out = recentNotes(root, sub, new Set());
    expect(out.map(n => n.path)).toEqual(['/notes/deep/b.md', '/notes/a.md']);
  });

  it('keeps only what the editor can actually open', () => {
    const files = [
      file('note.md', T0 - 1_000),
      file('scan.pdf', T0 - 500),
      file('sheet.xlsx', T0 - 100),
      file('log.txt', T0 - 2_000),
    ];
    const out = recentNotes(files, {}, new Set());
    expect(out.map(n => n.title)).toEqual(['note', 'log']);
  });

  it('skips directories, however recently they were touched', () => {
    const dir: NoteFile = { name: 'folder', path: '/notes/folder', isDirectory: true, mtime: T0 };
    const out = recentNotes([dir, file('a.md', T0 - 9_000)], {}, new Set());
    expect(out).toHaveLength(1);
  });

  it('marks the notes that are already open', () => {
    const files = [file('a.md', T0 - 1_000), file('b.md', T0 - 2_000)];
    const out = recentNotes(files, {}, new Set(['/notes/a.md']));
    expect(out.map(n => n.open)).toEqual([true, false]);
  });

  it('prefers the frontmatter title so a note is not named twice', () => {
    const files = [file('2026-08-30-raw.md', T0 - 1_000)];
    const contents = { '/notes/2026-08-30-raw.md': '---\ntitle: Le pont de Theia\nspine: EPIPHANY\n---\n\nbody' };
    expect(recentNotes(files, {}, new Set(), contents)[0]?.title).toBe('Le pont de Theia');
  });
});

describe('noteTitle', () => {
  it('falls back to the file name, extension removed', () => {
    expect(noteTitle(file('Ideas.md', T0))).toBe('Ideas');
    expect(noteTitle(file('Ideas.md', T0), 'no frontmatter here')).toBe('Ideas');
  });
});

describe('workspaceLabel', () => {
  const note: NoteTab = { id: '/n/a.md', type: 'note', title: 'A', path: '/n/a.md', spine: 'EPIPHANY' };
  const map: NoteTab = { id: 'special:neuralmap', type: 'neuralmap', title: 'Neural Map' };

  it('names the active note', () => {
    expect(workspaceLabel([note], '/n/a.md', null)).toEqual({
      kind: 'note', path: '/n/a.md', title: 'A', spine: 'EPIPHANY', dirty: false,
    });
  });

  it('gives a special view a DIFFERENT shape, so the badge cannot dress it as a note', () => {
    const label = workspaceLabel([map], 'special:neuralmap', null);
    expect(label.kind).toBe('view');
    // The point of the shape: there is no `spine` to reach for.
    expect(label).not.toHaveProperty('spine');
  });

  it('says nothing is open rather than naming the first tab it finds', () => {
    expect(workspaceLabel([note], null, null)).toEqual({ kind: 'none' });
    expect(workspaceLabel([], null, null)).toEqual({ kind: 'none' });
  });

  it('falls back to the right pane when the left holds nothing', () => {
    const label = workspaceLabel([note], null, '/n/a.md');
    expect(label.kind).toBe('note');
  });
});

describe('openNoteTabs / openNotePaths', () => {
  const tabs: NoteTab[] = [
    { id: '/n/a.md', type: 'note', title: 'A', path: '/n/a.md', spine: 'BUGFIX' },
    { id: 'special:kanban', type: 'kanban', title: 'Board' },
    { id: '/n/b.md', type: 'note', title: 'B', path: '/n/b.md' },
  ];

  it('counts notes only — a board is not a note', () => {
    expect(openNoteTabs(tabs).map(x => x.id)).toEqual(['/n/a.md', '/n/b.md']);
    expect([...openNotePaths(tabs)]).toEqual(['/n/a.md', '/n/b.md']);
  });
});

describe('noteAge', () => {
  it('walks the coarse scale a distance reading needs', () => {
    expect(noteAge(T0 - 30_000, T0)).toEqual({ key: 'notes.far.ageNow', n: 0 });
    expect(noteAge(T0 - 5 * 60_000, T0)).toEqual({ key: 'notes.far.ageMinutes', n: 5 });
    expect(noteAge(T0 - 3 * 3_600_000, T0)).toEqual({ key: 'notes.far.ageHours', n: 3 });
    expect(noteAge(T0 - 2 * 86_400_000, T0)).toEqual({ key: 'notes.far.ageDays', n: 2 });
    expect(noteAge(T0 - 20 * 86_400_000, T0)).toEqual({ key: 'notes.far.ageWeeks', n: 2 });
    expect(noteAge(T0 - 800 * 86_400_000, T0)).toEqual({ key: 'notes.far.ageLongAgo', n: 0 });
  });

  it('returns nothing when there is nothing to state', () => {
    expect(noteAge(0, T0)).toBeNull();
    expect(noteAge(Number.NaN, T0)).toBeNull();
    // A file dated well in the future is a clock disagreement, not an age.
    expect(noteAge(T0 + 3_600_000, T0)).toBeNull();
  });

  it('absorbs a save timestamped a beat ahead rather than blanking it', () => {
    expect(noteAge(T0 + 900, T0)).toEqual({ key: 'notes.far.ageNow', n: 0 });
  });
});

describe('heroAge — the number apart from its unit', () => {
  const NOW = new Date('2026-09-13T12:00:00').getTime();

  it('splits a countable age so the hero can set them at two scales', () => {
    expect(heroAge(NOW - 3 * 3_600_000, NOW)).toEqual({
      kind: 'count', n: 3, unitKey: 'notes.far.unitHours',
    });
    expect(heroAge(NOW - 2 * 86_400_000, NOW)).toEqual({
      kind: 'count', n: 2, unitKey: 'notes.far.unitDays',
    });
    expect(heroAge(NOW - 3 * 7 * 86_400_000, NOW)).toEqual({
      kind: 'count', n: 3, unitKey: 'notes.far.unitWeeks',
    });
  });

  it('returns a PHRASE for the two ages that carry no number', () => {
    // "just now" and "over a year ago" have no count. A hero that printed a
    // big 0 above either would be stating a measurement nobody took.
    expect(heroAge(NOW - 2_000, NOW)).toEqual({ kind: 'phrase', key: 'notes.far.ageNow' });
    expect(heroAge(NOW - 400 * 86_400_000, NOW)).toEqual({
      kind: 'phrase', key: 'notes.far.ageLongAgo',
    });
  });

  it('has NO age of its own to state when noteAge has none', () => {
    expect(heroAge(0, NOW)).toBeNull();
    expect(heroAge(NOW + 600_000, NOW)).toBeNull();
  });

  it('agrees with the rows about how old the same note is', () => {
    // One clock rule, not two: the hero and the row under it must never give
    // different answers for the same file.
    const mtime = NOW - 5 * 3_600_000;
    expect(noteAge(mtime, NOW)?.n).toBe((heroAge(mtime, NOW) as { n: number }).n);
  });
});

describe('census — one note, once', () => {
  it('counts a file listed twice only once', () => {
    // The crawl lists a folder under its own key AND the top-level listing
    // repeats the root's children. A ranking survives the duplicate; a COUNT
    // does not.
    const f = { name: 'a.md', path: '/n/a.md', isDirectory: false, mtime: 1000 };
    expect(census([f], { '/n': [f] })).toHaveLength(1);
  });

  it('leaves out what it could not date, rather than dating it to 1970', () => {
    const files = [
      { name: 'a.md', path: '/n/a.md', isDirectory: false, mtime: 1000 },
      { name: 'b.md', path: '/n/b.md', isDirectory: false, mtime: 0 },
      { name: 'sub', path: '/n/sub', isDirectory: true, mtime: 1000 },
      { name: 'c.png', path: '/n/c.png', isDirectory: false, mtime: 1000 },
    ];
    expect(census(files, {}).map(f => f.path)).toEqual(['/n/a.md']);
  });
});

describe('writingPulse — the shape of a fortnight', () => {
  const NOON = new Date('2026-09-13T12:00:00').getTime();
  const day = (back: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      name: `d${back}-${i}.md`,
      path: `/n/d${back}-${i}.md`,
      isDirectory: false,
      mtime: NOON - back * 86_400_000,
    }));

  it('buckets by LOCAL day, today last', () => {
    const files = [...day(0, 2), ...day(1, 1), ...day(3, 4)];
    const p = writingPulse(files, {}, NOON, 5);
    expect(p.days).toEqual([0, 4, 0, 1, 2]);
    expect(p.span).toBe(5);
    expect(p.total).toBe(7);
  });

  it('draws a day with nothing as a MEASURED zero, not as a gap', () => {
    const p = writingPulse([], {}, NOON, 4);
    // Four zeros, not an empty array: the census was walked, and those days
    // held nothing. The view draws that differently from "no measurement".
    expect(p.days).toEqual([0, 0, 0, 0]);
    expect(p.total).toBe(0);
  });

  it('counts a note outside the window without bucketing it', () => {
    const files = [...day(0, 1), ...day(90, 1)];
    const p = writingPulse(files, {}, NOON, 7);
    expect(p.days.reduce((a, b) => a + b, 0)).toBe(1);
    // It exists, so it is counted. It has no day here, so it has no bar.
    expect(p.total).toBe(2);
  });

  it('gives a note dated in the FUTURE no bar either', () => {
    const ahead = [{ name: 'x.md', path: '/n/x.md', isDirectory: false, mtime: NOON + 86_400_000 }];
    const p = writingPulse(ahead, {}, NOON, 7);
    expect(p.days).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(p.total).toBe(1);
  });

  it('counts a 23-hour local day as ONE day', () => {
    // 🪤 A local day is 23 or 25 hours long twice a year, and only the
    // SHORT one breaks a floor: 23/24 floors to 0, so on a spring-forward every
    // note written yesterday would move onto today's bar. Exercised with a
    // literal gap rather than a real date: this machine sits in a zone whose
    // clock never shifts (UTC-4), so a calendar-dependent test would skip here
    // and nothing would hold the rule.
    expect(localDaysApart(0, 23 * 3_600_000)).toBe(1);
    expect(localDaysApart(0, 25 * 3_600_000)).toBe(1);
    expect(localDaysApart(0, 24 * 3_600_000)).toBe(1);
    expect(localDaysApart(0, 47 * 3_600_000)).toBe(2);
  });

  it('never returns a strip shorter than the span it claims', () => {
    expect(writingPulse([], {}, NOON, 0).days).toHaveLength(1);
    expect(writingPulse([], {}, Number.NaN, 5).days).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('farBands — what the box can afford', () => {
  const UNIT = 42;
  const PAD = 12;

  it('drops the rows before the pulse, and the pulse before nothing', () => {
    const tall = farBands(600, UNIT, PAD, true);
    expect(tall.showPulse).toBe(true);
    expect(tall.rowCount).toBeGreaterThan(0);

    const mid = farBands(200, UNIT, PAD, true);
    expect(mid.showPulse).toBe(true);
    expect(mid.rowCount).toBe(0);

    const short = farBands(140, UNIT, PAD, true);
    expect(short.showPulse).toBe(false);
    expect(short.rowCount).toBe(0);
  });

  it('hands back the height it reserved, so the band drawn is the band granted', () => {
    // Recomputing it in the view is how the space reserved and the space taken
    // drift apart on the next tweak to the scale.
    const tall = farBands(600, UNIT, PAD, true);
    const short = farBands(140, UNIT, PAD, true);
    expect(tall.pulseH).toBeGreaterThan(0);
    // Reserved or not, the height is a property of the SCALE, not of the box.
    expect(short.pulseH).toBe(tall.pulseH);
    expect(farBands(0, UNIT, PAD, true).pulseH).toBe(tall.pulseH);
  });

  it('caps the rail at four however tall the window gets', () => {
    expect(farBands(4000, UNIT, PAD, true).rowCount).toBe(MAX_FAR_ROWS);
  });

  it('gives the pulse room back to the rows when there is no pulse', () => {
    const withPulse = farBands(260, UNIT, PAD, true);
    const without = farBands(260, UNIT, PAD, false);
    expect(without.showPulse).toBe(false);
    expect(without.rowCount).toBeGreaterThan(withPulse.rowCount);
  });

  it('draws EVERYTHING on a box nobody has measured yet', () => {
    // 🪤 Withholding a band because the ResizeObserver has not run reads as a
    // missing feature; the root clips its overflow, so the cost is one frame.
    expect(farBands(0, UNIT, PAD, true))
      .toMatchObject({ showPulse: true, rowCount: MAX_FAR_ROWS });
    expect(farBands(Number.NaN, UNIT, PAD, false))
      .toMatchObject({ showPulse: false, rowCount: MAX_FAR_ROWS });
  });
});
