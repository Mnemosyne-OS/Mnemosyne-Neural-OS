// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { assignColours, colourIn, createPalette, hexOfHue } from './arcadeColours';
import { bonusOfColor, hueOf } from './arcadeSpines';

const BASE: Record<string, string> = {
  // The shipped greys.
  REFERENCE: '#90a4ae', DOC_WATCH: '#78909c',
  // One spine of each family but green, twice for blue.
  BUG: '#ef5350', IDEA: '#ffd600', DECISION: '#4fc3f7', NOTE: '#29b6f6', DREAM: '#9575cd',
};
const baseOf = (s: string) => BASE[s] ?? 'not a colour';

const gap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

describe('arcadeColours — a grey star wears a colour nobody else wears', () => {
  it('the shipped greys play a bonus, never the malus', () => {
    const p = createPalette();
    assignColours(p, ['REFERENCE', 'DOC_WATCH', 'BUG'], baseOf);
    for (const s of ['REFERENCE', 'DOC_WATCH']) {
      const c = colourIn(p, s, baseOf);
      expect(bonusOfColor(c)).not.toBe('malus');
      expect(bonusOfColor(c)).not.toBeNull();
    }
  });

  it('it joins the family the fewest spines wear (here green, worn by none)', () => {
    const p = createPalette();
    assignColours(p, Object.keys(BASE), baseOf);
    expect(bonusOfColor(colourIn(p, 'DOC_WATCH', baseOf))).toBe('life');
    // Now every family but blue has one: a tie, green comes first.
    expect(bonusOfColor(colourIn(p, 'REFERENCE', baseOf))).toBe('life');
  });

  it('the colour it gets is not one already taken', () => {
    const p = createPalette();
    assignColours(p, Object.keys(BASE), baseOf);
    const worn = ['BUG', 'IDEA', 'DECISION', 'NOTE', 'DREAM'].map((s) => hueOf(BASE[s]!)!.hue);
    const a = hueOf(colourIn(p, 'DOC_WATCH', baseOf))!.hue;
    const b = hueOf(colourIn(p, 'REFERENCE', baseOf))!.hue;
    for (const h of worn) {
      expect(gap(a, h)).toBeGreaterThan(10);
      expect(gap(b, h)).toBeGreaterThan(10);
    }
    expect(gap(a, b)).toBeGreaterThan(10);
  });

  it('a colour that cannot be read is given one too', () => {
    const p = createPalette();
    assignColours(p, ['UNKNOWN_SPINE', 'BUG'], baseOf);
    expect(bonusOfColor(colourIn(p, 'UNKNOWN_SPINE', baseOf))).not.toBeNull();
  });

  it('a coloured spine keeps its own colour', () => {
    const p = createPalette();
    assignColours(p, Object.keys(BASE), baseOf);
    expect(colourIn(p, 'BUG', baseOf)).toBe(BASE.BUG);
    expect(p.given.has('BUG')).toBe(false);
  });

  it('a spine keeps its colour when others appear, and a newcomer takes what is still free', () => {
    const p = createPalette();
    assignColours(p, ['DOC_WATCH', 'BUG'], baseOf);
    const first = colourIn(p, 'DOC_WATCH', baseOf);
    assignColours(p, ['DOC_WATCH', 'BUG', 'REFERENCE', 'IDEA'], baseOf);
    expect(colourIn(p, 'DOC_WATCH', baseOf)).toBe(first);
    expect(colourIn(p, 'REFERENCE', baseOf)).not.toBe(first);
  });

  it('a board already looked at is not looked at again (the loop asks every frame)', () => {
    const p = createPalette();
    let asked = 0;
    const counted = (sp: string) => { asked++; return baseOf(sp); };
    assignColours(p, ['REFERENCE', 'BUG'], counted);
    asked = 0;
    assignColours(p, ['REFERENCE', 'BUG'], counted);
    expect(asked).toBe(0);
  });

  it('the same board gives the same colours, whatever order the spines arrive in', () => {
    const a = createPalette();
    const b = createPalette();
    assignColours(a, ['REFERENCE', 'DOC_WATCH', 'BUG'], baseOf);
    assignColours(b, ['BUG', 'DOC_WATCH', 'REFERENCE'], baseOf);
    expect([...a.given.entries()].sort()).toEqual([...b.given.entries()].sort());
  });

  it('an automatic colour reads as the family it was picked for', () => {
    expect(bonusOfColor(hexOfHue(100))).toBe('life');
    expect(bonusOfColor(hexOfHue(200))).toBe('bomb');
    expect(bonusOfColor(hexOfHue(40))).toBe('double');
    expect(bonusOfColor(hexOfHue(290))).toBe('shield');
    expect(bonusOfColor(hexOfHue(365))).toBe('weapon');
  });
});
