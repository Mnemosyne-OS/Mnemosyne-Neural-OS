// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbSizing.test.ts — the window's handles are the orb's only control.
 *
 * She had a 220px ceiling, so past roughly 400px of window the handles stopped
 * doing anything: you dragged a corner and nothing moved. A control that
 * answers for half its range and then goes quiet is worse than no control —
 * there is nothing on screen to tell you it has stopped.
 */
import { describe, it, expect } from 'vitest';
import { farOrbRoom, farOrbSize, farToolsScale } from './orbSizing';

describe('farOrbSize', () => {
  it('follows the box up, with no ceiling', () => {
    const small = farOrbSize({ w: 400, h: 400 });
    const big = farOrbSize({ w: 1200, h: 1200 });
    expect(big).toBeGreaterThan(small);
    // The old cap: a box three times wider must not give the same orb.
    expect(big).toBeGreaterThan(220);
  });

  it('answers every step of the way, never in plateaus', () => {
    let prev = 0;
    for (const side of [400, 600, 800, 1000, 1400, 2000]) {
      const size = farOrbSize({ w: side, h: side });
      expect(size, String(side)).toBeGreaterThan(prev);
      prev = size;
    }
  });

  it('leaves room for the line under her', () => {
    // Half the height, at most — the running session's status line needs the
    // other half, and an orb filling its box would push it out of view.
    expect(farOrbSize({ w: 1000, h: 400 })).toBeLessThanOrEqual(200);
  });

  it('stays recognisable in a box too small for it', () => {
    expect(farOrbSize({ w: 40, h: 40 })).toBe(64);
  });

  it('draws something before the box has been measured', () => {
    // A zero box is "not measured yet", one frame at most. A zero orb there
    // would read as a widget that failed to open.
    expect(farOrbSize({ w: 0, h: 0 })).toBe(140);
    expect(farOrbSize({ w: Number.NaN, h: Number.NaN })).toBe(140);
  });
});

describe('farToolsScale — the ring row under her in the far view (doc 59 §6.11)', () => {
  it('scales the row with her, so it keeps the ring proportions at any size', () => {
    expect(farToolsScale(168, 168)).toBe(1);
    expect(farToolsScale(336, 168)).toBe(2);
  });

  it('stops shrinking below half the rest size: smaller icons would be dust', () => {
    expect(farToolsScale(64, 168)).toBe(0.5);
    expect(farToolsScale(84, 168)).toBe(0.5);
  });

  it('a size that is not a number lands on the floor, never on NaN', () => {
    expect(farToolsScale(Number.NaN, 168)).toBe(0.5);
  });
});

describe('farOrbRoom — the title bar keeps its room over the row (doc 59 §6.11)', () => {
  it('takes the bar off the height, never off the width', () => {
    expect(farOrbRoom({ w: 460, h: 560 }, 36)).toEqual({ w: 460, h: 524 });
  });

  it("keeps the row and a two-line note under the bar, from the chat window's smallest height up", () => {
    // ChatWidget's minH is 510; the bar is 36; the far view pads 14 and keeps the bar's height on top.
    for (const h of [510, 560, 800, 1200]) {
      const orbPx = farOrbSize(farOrbRoom({ w: 4000, h }, 36));
      const k = farToolsScale(orbPx, 168);
      const centre = 14 + 36 + (h - 28 - 36) / 2;
      // Over her centre, in the row's own units: ring radius + gap + one icon,
      // then a two-line note over it (OrbRingTools: 6 px apart, ~38 px tall).
      const rowTop = centre - (84 + 16 + 13) * k;
      const noteTop = centre - (84 + 16 + 13 + 6 + 38) * k;
      expect(rowTop).toBeGreaterThanOrEqual(36);
      expect(noteTop).toBeGreaterThanOrEqual(36);
      // And she still fits in the padded box.
      expect(centre + orbPx / 2).toBeLessThanOrEqual(h - 14);
    }
  });

  it('an unmeasured box stays unmeasured, a box shorter than the bar gets the smallest orb', () => {
    expect(farOrbSize(farOrbRoom({ w: 0, h: 0 }, 36))).toBe(farOrbSize({ w: 0, h: 0 }));
    expect(farOrbSize(farOrbRoom({ w: 400, h: 20 }, 36))).toBe(64);
  });
});
