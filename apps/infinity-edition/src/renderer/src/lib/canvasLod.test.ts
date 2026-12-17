// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  isFarView, farIconScale, decideFarView, centreBandHit,
  LOD_FAR_ENTER, LOD_FAR_EXIT, LOD_ICON_FULL, LOD_ICON_FREEZE, LOD_CENTRE_FRACTION,
} from './canvasLod';

describe('canvasLod', () => {
  it('shows the detailed layout at 100%', () => {
    expect(isFarView(1, false)).toBe(false);
  });

  it('enters the far layout below the enter threshold', () => {
    expect(isFarView(LOD_FAR_ENTER - 0.01, false)).toBe(true);
    expect(isFarView(0.22, false)).toBe(true);
  });

  it('does not enter it at the threshold itself', () => {
    expect(isFarView(LOD_FAR_ENTER, false)).toBe(false);
  });

  it('holds the far layout across the enter threshold (hysteresis)', () => {
    // A wheel tick that lands just above 0.70 must NOT flip the panel back:
    // that boundary flicker is the whole reason the two thresholds differ.
    expect(isFarView(LOD_FAR_ENTER + 0.01, true)).toBe(true);
  });

  it('returns to the detailed layout at the exit threshold', () => {
    expect(isFarView(LOD_FAR_EXIT, true)).toBe(false);
  });

  it('never hides content for an unreadable zoom', () => {
    expect(isFarView(Number.NaN, true)).toBe(false);
    expect(isFarView(0, true)).toBe(false);
    expect(isFarView(-1, false)).toBe(false);
  });
});

describe('farIconScale', () => {
  it('leaves icons alone at and above the zoom where they already read', () => {
    expect(farIconScale(1)).toBe(1);
    expect(farIconScale(LOD_ICON_FULL)).toBe(1);
    expect(farIconScale(2)).toBe(1);
  });

  it('grows them to hold their apparent size while it still follows the wheel', () => {
    // 45%: between the two thresholds, so the compensation is exact there.
    expect(farIconScale(0.45)).toBeCloseTo(LOD_ICON_FULL / 0.45);
    expect(farIconScale(0.45) * 0.45).toBeCloseTo(LOD_ICON_FULL);
  });

  it('freezes at the floor, so a zoom-out stops rearranging the grid', () => {
    // The size is not the point: the auto-filled grid drops a column every time
    // the tile grows, so following the wheel all the way down moved every icon
    // under the cursor for the whole gesture.
    const frozen = farIconScale(LOD_ICON_FREEZE);
    expect(frozen).toBeCloseTo(LOD_ICON_FULL / LOD_ICON_FREEZE);
    for (const zoom of [0.35, 0.25, 0.1, 0.05, 0.01]) {
      expect(farIconScale(zoom), String(zoom)).toBe(frozen);
    }
  });

  it('never moves the icons twice for one wheel tick', () => {
    // Monotonic and bounded: a scale that could go DOWN as you pull away would
    // reflow the grid in the wrong direction, which reads as a glitch.
    let prev = farIconScale(1);
    for (let z = 1; z >= 0.02; z -= 0.01) {
      const s = farIconScale(z);
      expect(s).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(s).toBeLessThanOrEqual(LOD_ICON_FULL / LOD_ICON_FREEZE + 1e-9);
      prev = s;
    }
  });

  it('is safe on a zoom that makes no sense', () => {
    expect(farIconScale(0)).toBe(1);
    expect(farIconScale(Number.NaN)).toBe(1);
    expect(farIconScale(-2)).toBe(1);
  });
});


/**
 * The distance rule, once it knows WHERE the window is.
 *
 * Field call (2026-08-29, Tony): zooming in on one window woke every other
 * window on the plane at the same threshold. « si on sait que c'est pas ce
 * widget que l'user veut agrandir on y touche pas ».
 */
const VIEW = { w: 1000, h: 800 };

describe('canvasLod — the centre band', () => {
  it('takes the middle half of the viewport', () => {
    expect(LOD_CENTRE_FRACTION).toBe(0.5);
    // Middle half of 1000 = [250, 750].
    expect(centreBandHit({ x: 240, y: 300, w: 5, h: 5 }, VIEW)).toBe(false);
    expect(centreBandHit({ x: 260, y: 300, w: 5, h: 5 }, VIEW)).toBe(true);
  });

  it('counts a window that REACHES the middle, not only one centred in it', () => {
    // A window being zoomed into grows past the edges of the screen: asking for
    // its centre to be central would drop it exactly when it fills the view.
    expect(centreBandHit({ x: -400, y: -200, w: 1800, h: 1400 }, VIEW)).toBe(true);
  });

  it('leaves a window pushed off to the side out of it', () => {
    expect(centreBandHit({ x: 760, y: 20, w: 300, h: 200 }, VIEW)).toBe(false);
    expect(centreBandHit({ x: -400, y: 20, w: 300, h: 200 }, VIEW)).toBe(false);
  });

  it('says no when the viewport has not been measured', () => {
    expect(centreBandHit({ x: 0, y: 0, w: 10, h: 10 }, { w: 0, h: 0 })).toBe(false);
  });
});

describe('canvasLod — decideFarView', () => {
  it('pulls the WHOLE board away, wherever each window sits', () => {
    // Entering is not aimed: at 30% every panel is texture.
    expect(decideFarView(0.3, false, 'aside')).toBe(true);
    expect(decideFarView(0.3, false, 'attended')).toBe(true);
  });

  it('wakes only the window being looked at', () => {
    expect(decideFarView(1, true, 'attended')).toBe(false);
    expect(decideFarView(1, true, 'aside')).toBe(true);
  });

  it('holds a window aside in its distant layout however far you zoom IN', () => {
    // The complaint, verbatim: « on garde l'état Z même à fort zoom ».
    expect(decideFarView(2.5, true, 'aside')).toBe(true);
    expect(decideFarView(4, true, 'aside')).toBe(true);
  });

  it('never traps a window it could not locate', () => {
    // An unknown is not a refusal: a window nobody registered must still wake.
    expect(decideFarView(1, true, 'unknown')).toBe(false);
  });

  it('keeps the hysteresis gap ahead of the question of where you are looking', () => {
    // Between the two thresholds nothing wakes, central or not — the gap is
    // there to swallow a wheel tick, and asking about position inside it would
    // hand the flicker back.
    const between = (LOD_FAR_ENTER + LOD_FAR_EXIT) / 2;
    expect(decideFarView(between, true, 'attended')).toBe(true);
    expect(decideFarView(between, true, 'aside')).toBe(true);
  });

  it('is one-way: drifting off to the side never puts a woken window back', () => {
    // Only zooming out puts the board back to sleep. A window that wakes and is
    // then panned aside stays awake — « on y touche pas », in both directions.
    expect(decideFarView(1, false, 'aside')).toBe(false);
    expect(decideFarView(2, false, 'aside')).toBe(false);
  });

  it('shows the detailed layout for a zoom it cannot read', () => {
    expect(decideFarView(Number.NaN, true, 'aside')).toBe(false);
    expect(decideFarView(0, true, 'aside')).toBe(false);
  });
});
