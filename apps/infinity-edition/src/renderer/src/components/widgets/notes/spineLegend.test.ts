// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * spineLegend.test — the rules that keep the neural map's family strip bounded
 * without letting it hide a filter.
 *
 * `SpineType` is `string`, so the number of families has no ceiling, and the
 * strip rendered every one of them as a wrapping chip row. Bounding it is easy;
 * bounding it without ever putting an ACTIVE filter out of sight is the part
 * worth testing — a map short of 68 notes with nothing on screen explaining it
 * is worse than a strip that takes two lines.
 */
import { describe, it, expect } from 'vitest';
import { buildSpineLegend, SPINE_CHIPS_MAX, type ConstellationSpine } from './notesNeuralMap';

/** The workspace that prompted this: 242 notes, 10 families. */
const REAL: ConstellationSpine[] = [
  { spine: 'ARCHITECTURE', count: 113 },
  { spine: 'IDEATIONAL', count: 68 },
  { spine: 'DOCUMENT', count: 30 },
  { spine: 'FEATURE', count: 16 },
  { spine: 'REFLECTION', count: 5 },
  { spine: 'EPIPHANY', count: 3 },
  { spine: 'RESEARCH_PAPER', count: 3 },
  { spine: 'DECISION', count: 2 },
  { spine: 'NOTE', count: 1 },
  { spine: 'REFACTOR', count: 1 },
];

const names = (list: ReadonlyArray<{ spine: string }>): string[] => list.map(s => s.spine);

describe('the strip is bounded', () => {
  it('keeps the biggest families and puts the tail behind the overflow', () => {
    const legend = buildSpineLegend(REAL, new Set());
    expect(legend.chips).toHaveLength(SPINE_CHIPS_MAX);
    expect(names(legend.chips)).toEqual([
      'ARCHITECTURE', 'IDEATIONAL', 'DOCUMENT', 'FEATURE', 'REFLECTION', 'EPIPHANY',
    ]);
    expect(names(legend.overflow)).toEqual(['RESEARCH_PAPER', 'DECISION', 'NOTE', 'REFACTOR']);
    // Nothing is lost on the way.
    expect(legend.chips.length + legend.overflow.length).toBe(REAL.length);
  });

  it('never exceeds the cap, at any number of families', () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ spine: `S${i}`, count: 400 - i }));
    const legend = buildSpineLegend(many, new Set());
    expect(legend.chips).toHaveLength(SPINE_CHIPS_MAX);
    expect(legend.overflow).toHaveLength(400 - SPINE_CHIPS_MAX);
  });

  it('has no overflow while everything fits', () => {
    const legend = buildSpineLegend(REAL.slice(0, 4), new Set());
    expect(legend.chips).toHaveLength(4);
    expect(legend.overflow).toEqual([]);
  });

  it('survives a cap of zero rather than emptying the strip', () => {
    const legend = buildSpineLegend(REAL, new Set(), 0);
    expect(legend.chips).toHaveLength(1);
  });

  it('holds nothing when there is nothing to hold', () => {
    const legend = buildSpineLegend([], new Set(['GONE']));
    expect(legend).toEqual({ chips: [], overflow: [] });
  });
});

describe('a hidden family is never out of sight', () => {
  // 🚨 The one rule that matters. IDEATIONAL is rank 2 so it would be on the
  // strip anyway; REFACTOR is last and would not.
  it('forces a hidden family onto the strip whatever its rank', () => {
    const legend = buildSpineLegend(REAL, new Set(['REFACTOR']));
    expect(names(legend.chips)).toContain('REFACTOR');
    expect(names(legend.overflow)).not.toContain('REFACTOR');
    expect(legend.chips).toHaveLength(SPINE_CHIPS_MAX);
    // It displaced the smallest family that was not hidden.
    expect(names(legend.chips)).not.toContain('EPIPHANY');
  });

  it('forces several, and still respects the cap', () => {
    const hidden = new Set(['REFACTOR', 'NOTE', 'DECISION']);
    const legend = buildSpineLegend(REAL, hidden);
    expect(legend.chips).toHaveLength(SPINE_CHIPS_MAX);
    for (const h of hidden) expect(names(legend.chips)).toContain(h);
    expect(legend.overflow.every(s => !hidden.has(s.spine))).toBe(true);
  });

  // Past the cap it cannot be done, so what the overflow HOLDS is what the
  // control reports instead — never silence.
  it('leaves the hidden ones it could not seat in the overflow, marked', () => {
    const hidden = new Set(names(REAL).slice(0, 8));
    const legend = buildSpineLegend(REAL, hidden);
    expect(legend.chips).toHaveLength(SPINE_CHIPS_MAX);
    expect(legend.chips.every(c => c.hidden)).toBe(true);
    expect(legend.overflow.filter(s => s.hidden)).toHaveLength(8 - SPINE_CHIPS_MAX);
  });

  // A family toggled off but no longer present is not a hidden family, it is
  // nothing at all — it must not be seated, counted, or invented.
  it('ignores a hidden family that is no longer in the corpus', () => {
    const legend = buildSpineLegend(REAL, new Set(['VANISHED']));
    expect(names(legend.chips)).not.toContain('VANISHED');
    expect(names(legend.overflow)).not.toContain('VANISHED');
    expect(legend.chips.every(c => !c.hidden)).toBe(true);
    // The seat it did not take went to the biggest families, as if it had
    // never been named.
    expect(names(legend.chips)).toEqual(names(buildSpineLegend(REAL, new Set()).chips));
  });

  it('marks each entry with its own state', () => {
    const legend = buildSpineLegend(REAL, new Set(['IDEATIONAL']));
    const byName = new Map(legend.chips.map(c => [c.spine, c.hidden]));
    expect(byName.get('IDEATIONAL')).toBe(true);
    expect(byName.get('ARCHITECTURE')).toBe(false);
  });
});

describe('order', () => {
  // Toggling a chip already on the strip must not make it jump: the strip is
  // drawn count-descending whether a family is hidden or not.
  it('draws both halves count-descending, hidden or not', () => {
    const legend = buildSpineLegend(REAL, new Set(['REFACTOR', 'NOTE']));
    const counts = legend.chips.map(c => c.count);
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);
    const oCounts = legend.overflow.map(c => c.count);
    expect([...oCounts].sort((a, b) => b - a)).toEqual(oCounts);
  });

  it('breaks a count tie by name, so the strip does not reshuffle on reload', () => {
    const tied: ConstellationSpine[] = [
      { spine: 'ZEBRA', count: 4 }, { spine: 'ALPHA', count: 4 }, { spine: 'MIKE', count: 4 },
    ];
    expect(names(buildSpineLegend(tied, new Set()).chips)).toEqual(['ALPHA', 'MIKE', 'ZEBRA']);
  });

  it('does not depend on the order it was handed', () => {
    const shuffled = [...REAL].reverse();
    expect(names(buildSpineLegend(shuffled, new Set()).chips))
      .toEqual(names(buildSpineLegend(REAL, new Set()).chips));
  });
});
