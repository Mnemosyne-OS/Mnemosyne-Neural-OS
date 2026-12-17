// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dockLens — the maths of the dock's swell under the pointer (doc 59 §8.1).
 *
 * jsdom lays nothing out, so these hold the decisions and nothing about the
 * painted effect: that one is measured in a browser.
 */
import { describe, it, expect } from 'vitest';
import {
  LENS_BLUR_MAX_PX, LENS_ELASTIC_MAX_SCALE, LENS_ELASTIC_ROOM_PX, LENS_FAR_MAX_SCALE, LENS_MAX_FRAME_MS, LENS_MAX_SCALE, LENS_RADIUS_PX, LENS_RAIL_BAND_PX, LENS_REST, NAV_BUTTON_TRANSITION, SPRING_STILL,
  elasticRooms, followFactor, lensElasticMax, isLensFar, lensFilter, lensMaxForZoom, lensPoses, lensRooms, lensScale, lensTransform, pointerOnAxis, springStep, stepDock, stepPose,
  type LensPose, type LensSlot, type SpringState,
} from './dockLens';

/** The dock as drawn: 36 px buttons with a 4 px gap, the first centred at 22 px. */
function dock(count: number): LensSlot[] {
  return Array.from({ length: count }, (_, i) => ({ center: 22 + 40 * i, size: 36 }));
}

/** The rail is 52 px thick, one of them its border: the dock scroller clips across the 51 left. */
const RAIL_PX = LENS_RAIL_BAND_PX;

describe('lensScale', () => {
  it('is the full swell right under the pointer', () => {
    expect(lensScale(0)).toBeCloseTo(LENS_MAX_SCALE, 10);
  });

  it('keeps the largest icon inside the 52 px rail', () => {
    expect(36 * lensScale(0)).toBeLessThan(RAIL_PX);
  });

  it('fades to exactly 1 at the radius and stays there', () => {
    expect(lensScale(LENS_RADIUS_PX)).toBe(1);
    expect(lensScale(LENS_RADIUS_PX + 50)).toBe(1);
    expect(lensScale(-LENS_RADIUS_PX - 1)).toBe(1);
  });

  it('falls off with distance, the same on both sides', () => {
    const near = lensScale(20);
    const far = lensScale(60);
    expect(near).toBeLessThan(LENS_MAX_SCALE);
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThan(1);
    expect(lensScale(-60)).toBe(far);
  });

  it('starts without a step at the edge of the radius', () => {
    // A raised cosine has zero slope there: one px inside, the swell is tiny.
    expect(lensScale(LENS_RADIUS_PX - 1) - 1).toBeLessThan(0.001);
  });

  it('gives no lens for numbers nobody measured', () => {
    expect(lensScale(Number.NaN)).toBe(1);
    expect(lensScale(10, 0)).toBe(1);
    expect(lensScale(10, LENS_RADIUS_PX, 1)).toBe(1);
  });
});

describe('lensPoses', () => {
  it('leaves the whole dock at rest when the pointer is off it', () => {
    expect(lensPoses(dock(5), null)).toEqual(dock(5).map(() => LENS_REST));
  });

  it('swells the entry under the pointer most, its neighbours less', () => {
    const poses = lensPoses(dock(7), 22 + 40 * 3);
    expect(poses[3]!.scale).toBeCloseTo(LENS_MAX_SCALE, 10);
    expect(poses[2]!.scale).toBeCloseTo(poses[4]!.scale, 10);
    expect(poses[2]!.scale).toBeLessThan(poses[3]!.scale);
    expect(poses[1]!.scale).toBeLessThan(poses[2]!.scale);
    expect(poses[0]!.scale).toBe(1);
    expect(poses[6]!.scale).toBe(1);
  });

  it('keeps the entry under the pointer under the pointer', () => {
    // Balanced growth on both sides: the aimed icon does not run away.
    const poses = lensPoses(dock(7), 22 + 40 * 3);
    expect(Math.abs(poses[3]!.shift)).toBeLessThan(1e-9);
  });

  it('pushes the neighbours apart, outwards on each side', () => {
    const poses = lensPoses(dock(7), 22 + 40 * 3);
    expect(poses[2]!.shift).toBeLessThan(0);
    expect(poses[4]!.shift).toBeGreaterThan(0);
    expect(poses[1]!.shift).toBeLessThan(poses[2]!.shift);
    expect(poses[5]!.shift).toBeGreaterThan(poses[4]!.shift);
  });

  it('leaves no two swollen neighbours overlapping', () => {
    // The point of sliding them: each painted box ends before the next begins.
    for (let pointer = 0; pointer <= 22 + 40 * 7; pointer += 3) {
      const slots = dock(8);
      const poses = lensPoses(slots, pointer);
      for (let i = 0; i + 1 < slots.length; i++) {
        const endA = slots[i]!.center + poses[i]!.shift + (slots[i]!.size * poses[i]!.scale) / 2;
        const startB = slots[i + 1]!.center + poses[i + 1]!.shift - (slots[i + 1]!.size * poses[i + 1]!.scale) / 2;
        expect(startB - endA).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it('without an edge, pushes the first entry out by more than the 12 px the dock has', () => {
    // The trap the rooms exist for: half the whole growth, pointer mid-dock.
    const slots = dock(8);
    const first = lensPoses(slots, 22 + 40 * 3)[0]!;
    const paintedStart = slots[0]!.center + first.shift - (36 * first.scale) / 2;
    expect(slots[0]!.center - 18 - paintedStart).toBeGreaterThan(12);
  });

  it('never pushes the first entry past the room it has before the clip', () => {
    const slots = dock(8);
    for (let pointer = 0; pointer <= 22 + 40 * 7; pointer += 2) {
      const first = lensPoses(slots, pointer, { roomStart: 12 })[0]!;
      const paintedStart = slots[0]!.center + first.shift - (36 * first.scale) / 2;
      expect(slots[0]!.center - 18 - paintedStart).toBeLessThanOrEqual(12 + 1e-9);
    }
  });

  it('never pushes the last entry past the room it has at the far end', () => {
    const slots = dock(8);
    const last = slots.length - 1;
    for (let pointer = 0; pointer <= 22 + 40 * 7; pointer += 2) {
      const pose = lensPoses(slots, pointer, { roomEnd: 4 })[last]!;
      const paintedEnd = slots[last]!.center + pose.shift + (36 * pose.scale) / 2;
      expect(paintedEnd - (slots[last]!.center + 18)).toBeLessThanOrEqual(4 + 1e-9);
    }
  });

  it('keeps the aimed icon under the pointer even when held back by an edge', () => {
    // Pointer on the third icon, 12 px before the first: the dock slides back
    // a few px, never so far that the pointer leaves the icon it is on.
    const slots = dock(8);
    const k = 2;
    const pose = lensPoses(slots, slots[k]!.center, { roomStart: 12 })[k]!;
    expect(Math.abs(pose.shift)).toBeLessThan((36 * pose.scale) / 2);
    expect(Math.abs(pose.shift)).toBeGreaterThan(0);
  });

  it('swells LESS when both ends are tight, and stays inside both', () => {
    // A dock that just fits its rail: 12 px before the first icon, 4 after the last.
    const slots = dock(8);
    const last = slots.length - 1;
    const free = lensPoses(slots, 22 + 40 * 3);
    const tight = lensPoses(slots, 22 + 40 * 3, { roomStart: 12, roomEnd: 4 });
    expect(tight[3]!.scale).toBeLessThan(free[3]!.scale);
    expect(tight[3]!.scale).toBeGreaterThan(1);
    const start = slots[0]!.center + tight[0]!.shift - (36 * tight[0]!.scale) / 2;
    const end = slots[last]!.center + tight[last]!.shift + (36 * tight[last]!.scale) / 2;
    expect(slots[0]!.center - 18 - start).toBeLessThanOrEqual(12 + 1e-9);
    expect(end - (slots[last]!.center + 18)).toBeLessThanOrEqual(4 + 1e-9);
  });

  it('keeps the gaps when held back by an edge (the slide is the same for all)', () => {
    const slots = dock(6);
    const free = lensPoses(slots, 100);
    const held = lensPoses(slots, 100, { roomStart: 12 });
    const offset = held[0]!.shift - free[0]!.shift;
    held.forEach((p, i) => expect(p.shift - free[i]!.shift).toBeCloseTo(offset, 9));
  });

  it('moves smoothly with the pointer, with no jump between two icons', () => {
    const slots = dock(6);
    let prev = lensPoses(slots, 60);
    for (let pointer = 61; pointer <= 160; pointer += 1) {
      const next = lensPoses(slots, pointer);
      for (let i = 0; i < slots.length; i++) {
        expect(Math.abs(next[i]!.shift - prev[i]!.shift)).toBeLessThan(1);
        expect(Math.abs(next[i]!.scale - prev[i]!.scale)).toBeLessThan(0.02);
      }
      prev = next;
    }
  });

  it('gives a slot with no readable size a swell but no push on its neighbours', () => {
    const slots: LensSlot[] = [{ center: 22, size: 36 }, { center: 62, size: Number.NaN }, { center: 102, size: 36 }];
    const poses = lensPoses(slots, 62);
    expect(poses[0]!.shift).toBeLessThan(0);
    expect(Number.isFinite(poses[0]!.shift)).toBe(true);
    expect(Number.isFinite(poses[2]!.shift)).toBe(true);
  });
});

describe('lensRooms', () => {
  // A bottom rail: the scroller's padding box runs from 100 to 900 px.
  const slotsAt = (firstStart: number, count: number): LensSlot[] =>
    Array.from({ length: count }, (_, i) => ({ center: firstStart + 18 + 40 * i, size: 36 }));

  it('measures the free px before the first icon and after the last one', () => {
    const rooms = lensRooms(slotsAt(112, 5), 100, 900);
    expect(rooms.roomStart).toBe(12);
    // Last ends at 112 + 4*40 + 36 = 308; the end padding is kept out of the room.
    expect(rooms.roomEnd).toBe(900 - 4 - 308);
  });

  it('has no edge at an end scrolled out of view', () => {
    // First icon scrolled off to the left, last one past the right edge.
    const rooms = lensRooms(slotsAt(40, 30), 100, 900);
    expect(rooms.roomStart).toBe(Infinity);
    expect(rooms.roomEnd).toBe(Infinity);
  });

  it('has no edge on an empty dock', () => {
    expect(lensRooms([], 0, 100)).toEqual({ roomStart: Infinity, roomEnd: Infinity });
  });
});

describe('followFactor', () => {
  it('covers more of the way in a longer frame, never all of it', () => {
    const at60 = followFactor(1000 / 60);
    const at144 = followFactor(1000 / 144);
    expect(at144).toBeLessThan(at60);
    expect(at60).toBeLessThan(1);
    expect(at60).toBeGreaterThan(0);
  });

  it('reaches the target at the same moment whatever the frame rate', () => {
    // 100 ms as 6 frames at 60 Hz or 12 at 120 Hz: the same distance is left.
    const left = (fps: number, frames: number) => {
      let remaining = 1;
      for (let f = 0; f < frames; f++) remaining *= 1 - followFactor(1000 / fps);
      return remaining;
    };
    expect(left(120, 12)).toBeCloseTo(left(60, 6), 9);
  });

  it('does not move on a frame of no length', () => {
    expect(followFactor(0)).toBe(0);
    expect(followFactor(Number.NaN)).toBe(0);
  });
});

describe('stepPose', () => {
  it('moves part of the way', () => {
    const next = stepPose(LENS_REST, { ...LENS_REST, scale: 1.3, shift: 10 }, 0.5);
    expect(next.scale).toBeCloseTo(1.15, 10);
    expect(next.shift).toBeCloseTo(5, 10);
  });

  it('never lands on its target by itself: the dock decides that (stepDock)', () => {
    const almost = { scale: 1.0005, shift: 0.02, blur: 0.01, glow: 0.001 };
    expect(stepPose(almost, LENS_REST, 0.3)).not.toEqual(LENS_REST);
  });
});

describe('stepDock', () => {
  const still = (pose: LensPose): SpringState => ({ pose, velocity: SPRING_STILL });
  const almost: LensPose = { scale: 1.0005, shift: 0.02, blur: 0.01, glow: 0.001 };
  const swollen: LensPose = { ...LENS_REST, scale: LENS_MAX_SCALE, shift: 6 };

  it('lands the whole dock EXACTLY on its targets once every entry is close: truly at rest', () => {
    const out = stepDock([still(almost), still(almost)], [LENS_REST, LENS_REST], 16, 'smooth');
    expect(out.moving).toBe(false);
    expect(out.states.map(st => st.pose)).toEqual([LENS_REST, LENS_REST]);
  });

  it('never lands one entry alone while another still moves', () => {
    const out = stepDock([still(almost), still(LENS_REST)], [LENS_REST, swollen], 16, 'smooth');
    expect(out.moving).toBe(true);
    expect(out.states[0]!.pose).not.toEqual(LENS_REST);
  });

  it('is not settled while a spring crosses its target at speed', () => {
    const out = stepDock([{ pose: swollen, velocity: { ...SPRING_STILL, scale: 3 } }], [swollen], 1, 'elastic');
    expect(out.moving).toBe(true);
    expect(out.states[0]!.velocity.scale).not.toBe(0);
  });
});

describe('the 4 px gap under a moving pointer', () => {
  /**
   * A slow sweep along 25 icons, frame by frame, as the paint loop runs it.
   * Each icon landing on its target alone, while its neighbour still followed,
   * closed the gap to 3.2 px at 144-240 Hz (logic verifier, 2026-11-16).
   */
  function minGap(motion: 'smooth' | 'elastic', hz: number, pxPerSecond: number): number {
    const slots: LensSlot[] = Array.from({ length: 25 }, (_, i) => ({ center: 30 + 40 * i, size: 36 }));
    let states: SpringState[] = slots.map(() => ({ pose: LENS_REST, velocity: SPRING_STILL }));
    const dt = 1000 / hz;
    let min = Infinity;
    const rooms = lensRooms(slots, 0, 1800);
    for (let t = 0; t < (1000 / pxPerSecond) * 1000; t += dt) {
      const pointer = 12 + (t / 1000) * pxPerSecond;
      const targets = lensPoses(slots, pointer, motion === 'elastic' ? elasticRooms(rooms) : rooms);
      states = stepDock(states, targets, dt, motion).states;
      for (let i = 1; i < slots.length; i++) {
        const a = states[i - 1]!.pose;
        const b = states[i]!.pose;
        const endA = slots[i - 1]!.center + a.shift + (36 * a.scale) / 2;
        const startB = slots[i]!.center + b.shift - (36 * b.scale) / 2;
        min = Math.min(min, startB - endA);
      }
    }
    return min;
  }

  it.each([
    ['smooth', 60, 50], ['smooth', 144, 200], ['smooth', 240, 50],
    ['elastic', 144, 50], ['elastic', 240, 200],
  ] as const)('%s at %i Hz, %i px/s: never under 4 px', (motion, hz, speed) => {
    expect(minGap(motion, hz, speed)).toBeGreaterThanOrEqual(4 - 1e-6);
  });
});

describe('lensTransform', () => {
  it('writes nothing at rest', () => {
    expect(lensTransform(LENS_REST, false)).toBe('');
    expect(lensTransform(LENS_REST, true)).toBe('');
  });

  it('slides along the rail: X on a row, Y on a column', () => {
    expect(lensTransform({ ...LENS_REST, scale: 1.2, shift: -4 }, false)).toBe('translateX(-4px) scale(1.2)');
    expect(lensTransform({ ...LENS_REST, scale: 1.2, shift: 4 }, true)).toBe('translateY(4px) scale(1.2)');
  });

  it('translates BEFORE it scales, so the painted centre is the rest centre plus the shift', () => {
    expect(lensTransform({ ...LENS_REST, scale: 1.1, shift: 3 }, false).indexOf('translate')).toBe(0);
  });
});

describe('pointerOnAxis', () => {
  const rail = { left: 0, right: 800, top: 548, bottom: 600 };

  it('reads x along a row and y along a column', () => {
    expect(pointerOnAxis({ x: 120, y: 570 }, rail, false)).toBe(120);
    expect(pointerOnAxis({ x: 20, y: 300 }, { left: 0, right: 52, top: 0, bottom: 600 }, true)).toBe(300);
  });

  it('is null off the rail ACROSS it: a pointer that left the band swells nothing', () => {
    expect(pointerOnAxis({ x: 120, y: 400 }, rail, false)).toBeNull();
    expect(pointerOnAxis({ x: 200, y: 300 }, { left: 0, right: 52, top: 0, bottom: 600 }, true)).toBeNull();
  });
});

describe('NAV_BUTTON_TRANSITION', () => {
  it('never transitions transform or filter (the lens paints both every frame)', () => {
    expect(NAV_BUTTON_TRANSITION).not.toMatch(/\ball\b/);
    expect(NAV_BUTTON_TRANSITION).not.toMatch(/transform/);
    expect(NAV_BUTTON_TRANSITION).not.toMatch(/filter/);
  });
});

describe('effects (blur, halo)', () => {
  const aimed = 22 + 40 * 3;

  it('adds nothing unless ticked', () => {
    for (const p of lensPoses(dock(7), aimed)) {
      expect(p.blur).toBe(0);
      expect(p.glow).toBe(0);
    }
  });

  it('blur: the aimed icon sharp, the far ones at the full blur, the near ones between', () => {
    const poses = lensPoses(dock(8), aimed, { effects: { blur: true } });
    expect(poses[3]!.blur).toBeCloseTo(0, 9);
    expect(poses[7]!.blur).toBeCloseTo(LENS_BLUR_MAX_PX, 9);
    expect(poses[2]!.blur).toBeGreaterThan(0);
    expect(poses[2]!.blur).toBeLessThan(LENS_BLUR_MAX_PX);
  });

  it('halo: on the aimed icon, fading fast on its neighbours', () => {
    const poses = lensPoses(dock(8), aimed, { effects: { halo: true } });
    expect(poses[3]!.glow).toBeCloseTo(1, 9);
    expect(poses[2]!.glow).toBeLessThan(0.6);
    expect(poses[7]!.glow).toBe(0);
  });

  it('nothing at rest, ticked or not', () => {
    for (const p of lensPoses(dock(5), null, { effects: { blur: true, halo: true } })) expect(p).toEqual(LENS_REST);
  });

  it('keeps its focus when the swell is cut down for a tight dock', () => {
    const poses = lensPoses(dock(8), aimed, { roomStart: 12, roomEnd: 4, effects: { blur: true, halo: true } });
    expect(poses[3]!.blur).toBeCloseTo(0, 9);
    expect(poses[3]!.glow).toBeCloseTo(1, 9);
  });
});

describe('lensFilter', () => {
  it('writes nothing at rest', () => {
    expect(lensFilter(LENS_REST)).toBe('');
  });

  it('writes a blur, a halo in the app accent, or both', () => {
    expect(lensFilter({ ...LENS_REST, blur: 1 })).toBe('blur(1px)');
    expect(lensFilter({ ...LENS_REST, glow: 1 })).toMatch(/^drop-shadow\(0 0 \d+px color-mix\(in srgb, var\(--accent\) 90%, transparent\)\)$/);
    expect(lensFilter({ ...LENS_REST, blur: 0.5, glow: 0.5 })).toMatch(/^blur\(0\.5px\) drop-shadow\(/);
  });

  it('clamps an elastic overshoot: no negative blur, no halo past full', () => {
    expect(lensFilter({ ...LENS_REST, blur: -0.3 })).toBe('');
    expect(lensFilter({ ...LENS_REST, blur: 9 })).toBe(`blur(${LENS_BLUR_MAX_PX}px)`);
    expect(lensFilter({ ...LENS_REST, glow: 1.4 })).toMatch(/var\(--accent\) 90%/);
  });

  it('never uses box-shadow or background (the button\'s ring and hover own them)', () => {
    const css = lensFilter({ ...LENS_REST, blur: 1, glow: 1 });
    expect(css).not.toMatch(/box-shadow|background/);
  });
});

describe('lensElasticMax', () => {
  it('is the elastic swell of the rail for the maximum of the magnify', () => {
    expect(lensElasticMax(LENS_MAX_SCALE)).toBe(LENS_ELASTIC_MAX_SCALE);
  });

  it('keeps the same share of the swell for a far-boosted maximum, so the bounce peaks near it', () => {
    const share = (LENS_ELASTIC_MAX_SCALE - 1) / (LENS_MAX_SCALE - 1);
    expect(lensElasticMax(LENS_FAR_MAX_SCALE)).toBeCloseTo(1 + (LENS_FAR_MAX_SCALE - 1) * share, 10);
    expect(lensElasticMax(LENS_FAR_MAX_SCALE)).toBeLessThan(LENS_FAR_MAX_SCALE);
  });
});

describe('springStep (elastic)', () => {
  const run = (from: LensPose, to: LensPose, ms: number, frame = 1000 / 60) => {
    let state: SpringState = { pose: from, velocity: SPRING_STILL };
    let peak = from.scale;
    let low = from.scale;
    for (let t = 0; t < ms; t += frame) {
      state = stepDock([state], [to], frame, 'elastic').states[0]!;
      peak = Math.max(peak, state.pose.scale);
      low = Math.min(low, state.pose.scale);
    }
    return { state, peak, low };
  };
  const swollen: LensPose = { ...LENS_REST, scale: LENS_ELASTIC_MAX_SCALE };

  it('overshoots by a third of its swell: a bounce one SEES, not a slower ease (field 2026-11-17)', () => {
    // The first spring overshot by 0.06 (2 px): Tony saw no difference with the magnify.
    expect(run(LENS_REST, swollen, 600).peak).toBeGreaterThan(LENS_ELASTIC_MAX_SCALE + 0.08);
  });

  it('wobbles: after the first peak it dips back under its target before it settles', () => {
    let state: SpringState = { pose: LENS_REST, velocity: SPRING_STILL };
    let crossings = 0;
    let above = false;
    for (let t = 0; t < 1500; t += 1000 / 60) {
      state = stepDock([state], [swollen], 1000 / 60, 'elastic').states[0]!;
      const nowAbove = state.pose.scale > LENS_ELASTIC_MAX_SCALE + 0.005;
      const nowBelow = state.pose.scale < LENS_ELASTIC_MAX_SCALE - 0.005;
      if ((nowAbove && !above) || (nowBelow && above)) { crossings++; above = nowAbove; }
    }
    expect(crossings).toBeGreaterThanOrEqual(3);
  });

  it('peaks inside the 51 px band of the rail, from rest to the full swell, at 60, 120 and 144 Hz', () => {
    // At a damping ratio of 0.45 the integrated peak was 51.1 px: cut on the
    // rail by a tenth of a pixel, and by half of one in the Settings preview.
    for (const hz of [60, 120, 144]) {
      expect(36 * run(LENS_REST, swollen, 1000, 1000 / hz).peak).toBeLessThanOrEqual(RAIL_PX);
    }
  });

  it('settles EXACTLY on its target, still, within a second and a half', () => {
    const { state } = run(LENS_REST, swollen, 1500);
    expect(state.pose).toEqual(swollen);
    expect(state.velocity).toEqual(SPRING_STILL);
  });

  it('bounces back below rest when the pointer leaves, then lands on rest', () => {
    const out = run(swollen, LENS_REST, 1500);
    // A visible dip: more than 2 px on a 36 px button.
    expect(36 * (1 - out.low)).toBeGreaterThan(2);
    expect(out.low).toBeLessThan(1);
    expect(out.state.pose).toEqual(LENS_REST);
  });

  it('a frame of seconds (a hidden window coming back) moves no further than a capped one', () => {
    const start: SpringState = { pose: LENS_REST, velocity: SPRING_STILL };
    const long = springStep(start, swollen, 5000);
    const capped = springStep(start, swollen, LENS_MAX_FRAME_MS);
    expect(long.pose.scale).toBeCloseTo(capped.pose.scale, 9);
    expect(Number.isFinite(long.pose.scale)).toBe(true);
  });

  it('keeps a bounce margin at each finite end, none at an end with no edge', () => {
    expect(elasticRooms({ roomStart: 12, roomEnd: Infinity })).toEqual({ roomStart: 12 - LENS_ELASTIC_ROOM_PX, roomEnd: Infinity });
    expect(elasticRooms({ roomStart: 1, roomEnd: 8 })).toEqual({ roomStart: 0, roomEnd: 8 - LENS_ELASTIC_ROOM_PX });
  });

});

describe('the lens for a board zoomed out (doc 59 §8.2)', () => {
  it('counts a board measured at 97 % or more as 100 %: a painted size is not a whole px', () => {
    expect(isLensFar(1)).toBe(false);
    expect(isLensFar(0.999)).toBe(false);
    expect(isLensFar(0.97)).toBe(false);
    expect(isLensFar(0.96)).toBe(true);
    expect(isLensFar(0.5)).toBe(true);
  });

  it('a zoom that cannot be read is 100 %', () => {
    expect(isLensFar(Number.NaN)).toBe(false);
    expect(isLensFar(0)).toBe(false);
    expect(isLensFar(-1)).toBe(false);
  });

  it('swells base / zoom: the row under the pointer is seen at its 100 % swell', () => {
    expect(lensMaxForZoom(1)).toBe(LENS_MAX_SCALE);
    expect(lensMaxForZoom(0.999)).toBe(LENS_MAX_SCALE);
    expect(lensMaxForZoom(0.9)).toBeCloseTo(LENS_MAX_SCALE / 0.9, 10);
    expect(lensMaxForZoom(0.75)).toBeCloseTo(1.8, 10);
  });

  it('never above its ceiling, never below the base', () => {
    expect(lensMaxForZoom(0.5)).toBe(LENS_FAR_MAX_SCALE);
    expect(lensMaxForZoom(0.1)).toBe(LENS_FAR_MAX_SCALE);
    expect(lensMaxForZoom(2)).toBe(LENS_MAX_SCALE);
  });

  it('is continuous across the far-view threshold: no jump of the swollen rows at 70 %', () => {
    expect(Math.abs(lensMaxForZoom(0.701) - lensMaxForZoom(0.699))).toBeLessThan(0.01);
  });
});
