// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  createPilot, thrustOf, stepPilot, followCamera, nearestStar, islandTargets, cordNeighbours,
  clampScale, minimapFit, minimapToWorld, minimapShown, worldBounds, PILOT, MINIMAP,
} from './starPilot';
import { islandIndexOf } from './useStarPilot';
import type { GraphLink } from './neuralTypes';
import type { VaultSpot } from './neuralGraphFrame';

const link = (source: number, target: number, weight = 0.5): GraphLink =>
  ({ source, target, weight, flowOffset: 0, interVault: false });

describe('starPilot — steering', () => {
  it('reads the keys by physical position: WASD and arrows are the same thrust', () => {
    expect(thrustOf(new Set(['KeyW']))).toEqual(thrustOf(new Set(['ArrowUp'])));
    expect(thrustOf(new Set(['KeyD', 'KeyS']))).toEqual({ ax: 1, ay: 1 });
    expect(thrustOf(new Set(['ArrowLeft', 'ArrowRight']))).toEqual({ ax: 0, ay: 0 });
  });

  it('keeps the same screen speed at every zoom', () => {
    const run = (scale: number) => {
      const s = createPilot();
      for (let i = 0; i < 60; i++) stepPilot(s, { ax: 1, ay: 0 }, false, 1, scale);
      return s.x * scale;
    };
    expect(run(4)).toBeCloseTo(run(0.5), 6);
  });

  it('caps the speed, and Shift lifts the cap', () => {
    const top = (boost: boolean) => {
      const s = createPilot();
      for (let i = 0; i < 200; i++) stepPilot(s, { ax: 1, ay: 0 }, boost, 1, 1);
      return Math.hypot(s.vx, s.vy);
    };
    expect(top(false)).toBeCloseTo(PILOT.maxSpeed, 6);
    expect(top(true)).toBeCloseTo(PILOT.maxSpeed * PILOT.boost, 6);
  });

  it('a diagonal is not faster than a straight line, from the first frame to top speed', () => {
    const d = createPilot(), straight = createPilot();
    stepPilot(d, { ax: 1, ay: 1 }, false, 1, 1);
    stepPilot(straight, { ax: 1, ay: 0 }, false, 1, 1);
    expect(Math.hypot(d.vx, d.vy)).toBeCloseTo(Math.hypot(straight.vx, straight.vy), 9);
    for (let i = 0; i < 200; i++) stepPilot(d, { ax: 1, ay: 1 }, false, 1, 1);
    expect(Math.hypot(d.vx, d.vy)).toBeCloseTo(PILOT.maxSpeed, 6);
  });

  it('drifts to a stop with no key, and then says nothing moves', () => {
    const s = createPilot();
    for (let i = 0; i < 10; i++) stepPilot(s, { ax: 1, ay: 0 }, false, 1, 1);
    let frames = 0;
    while (stepPilot(s, { ax: 0, ay: 0 }, false, 1, 1) && frames < 500) frames++;
    expect(frames).toBeGreaterThan(5);
    expect(frames).toBeLessThan(500);
    expect(s.vx).toBe(0);
  });

  it('a flight lands exactly on its target, and a key press cancels it', () => {
    const s = createPilot();
    s.flight = { x: 100, y: -50, scale: null };
    let frames = 0;
    while (s.flight && frames < 500) { stepPilot(s, { ax: 0, ay: 0 }, false, 1, 1); frames++; }
    expect(frames).toBeLessThan(500);
    expect([s.x, s.y]).toEqual([100, -50]);

    s.flight = { x: 0, y: 0, scale: null };
    stepPilot(s, { ax: 0, ay: 1 }, false, 1, 1);
    expect(s.flight).toBeNull();
    expect(s.x).toBe(100);
  });
});

describe('starPilot — camera', () => {
  it('converges on the camera that puts the ship at the centre', () => {
    let cam = { x: 0, y: 0, scale: 2 };
    for (let i = 0; i < 200; i++) cam = followCamera(cam, 10, 20, 800, 600, PILOT.follow);
    expect(cam.x + 10 * cam.scale).toBeCloseTo(400, 3);
    expect(cam.y + 20 * cam.scale).toBeCloseTo(300, 3);
    expect(cam.scale).toBe(2);
  });

  it('zooms toward a target scale without throwing the ship off-centre', () => {
    let cam = { x: 400 - 10 * 1, y: 300 - 20 * 1, scale: 1 };
    for (let i = 0; i < 300; i++) {
      cam = followCamera(cam, 10, 20, 800, 600, PILOT.follow, 3);
      // At EVERY step, not only on arrival: a zoom that swings the ship away
      // and back reads as the map lurching.
      expect(cam.x + 10 * cam.scale).toBeCloseTo(400, 6);
      expect(cam.y + 20 * cam.scale).toBeCloseTo(300, 6);
    }
    expect(cam.scale).toBeCloseTo(3, 3);
  });

  it('never zooms a flight out of the readable range', () => {
    expect(clampScale(100)).toBe(6);
    expect(clampScale(0.01)).toBe(0.35);
    expect(clampScale(2)).toBe(2);
  });
});

describe('starPilot — targets', () => {
  it('locks the nearest drawn star inside the radius, and none outside', () => {
    const m = new Map([[1, { sx: 110, sy: 100 }], [2, { sx: 104, sy: 100 }], [3, { sx: 300, sy: 300 }]]);
    expect(nearestStar(m, 100, 100, 40)).toBe(2);
    expect(nearestStar(m, 200, 200, 40)).toBeNull();
  });

  it('numbers the islands in the labels\' order, in world coordinates, with a fitting zoom', () => {
    const spots: VaultSpot[] = [
      { vaultId: 'a', name: 'A', x: 500, y: 300, count: 50, spread: 40 },
      { vaultId: 'b', name: 'B', x: 100, y: 100, count: 20, spread: 0 },
    ];
    const cam = { x: 100, y: 100, scale: 2 };
    const t = islandTargets(spots, cam, 900, 600);
    expect(t.map((i) => i.vaultId)).toEqual(['a', 'b']);
    expect([t[0]!.x, t[0]!.y]).toEqual([200, 100]);
    // spread 40 px at scale 2 = 20 world units; 600 / 3 / (20 × 1.5) ≈ 6.67 → capped at 6.
    expect(t[0]!.scale).toBe(6);
    // A vault of one point has no spread to fit: the zoom is left alone.
    expect(t[1]!.scale).toBeNull();
  });

  it('offers at most nine islands', () => {
    const spots = Array.from({ length: 12 }, (_, i): VaultSpot =>
      ({ vaultId: `v${i}`, name: `V${i}`, x: i, y: 0, count: 100 - i, spread: 10 }));
    expect(islandTargets(spots, { x: 0, y: 0, scale: 1 }, 800, 600)).toHaveLength(9);
  });

  it('maps digit keys and the keypad to islands 0 … 8, and nothing else', () => {
    expect(islandIndexOf('Digit1')).toBe(0);
    expect(islandIndexOf('Numpad9')).toBe(8);
    expect(islandIndexOf('Digit0')).toBeNull();
    expect(islandIndexOf('KeyA')).toBeNull();
  });

  it('follows the strongest drawn cord first, the same order every time', () => {
    const links = [link(1, 2, 0.4), link(3, 1, 0.9), link(1, 4, 0.4), link(1, 5, 0.99), link(6, 7, 1)];
    const drawn = new Map([[2, 0], [3, 0], [4, 0]]);
    // 5 is not drawn: Tab never flies to a star that is not on screen.
    expect(cordNeighbours(1, links, drawn)).toEqual([3, 2, 4]);
  });

  it('counts a pair linked twice once, at its stronger weight', () => {
    const links = [link(1, 2, 0.2), link(2, 1, 0.8), link(1, 3, 0.5)];
    expect(cordNeighbours(1, links, new Map([[2, 0], [3, 0]]))).toEqual([2, 3]);
  });
});

describe('starPilot — minimap', () => {
  it('fits the world inside the minimap and maps a press back to the same point', () => {
    const fit = minimapFit({ minX: -100, minY: -50, maxX: 100, maxY: 50 }, MINIMAP.w, MINIMAP.h);
    const toMini = (x: number, y: number) => ({ x: fit.ox + x * fit.k, y: fit.oy + y * fit.k });
    for (const [x, y] of [[-100, -50], [100, 50]] as const) {
      const m = toMini(x, y);
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x).toBeLessThanOrEqual(MINIMAP.w);
      expect(m.y).toBeGreaterThanOrEqual(0);
      expect(m.y).toBeLessThanOrEqual(MINIMAP.h);
      const back = minimapToWorld(fit, m.x, m.y);
      expect(back.x).toBeCloseTo(x, 6);
      expect(back.y).toBeCloseTo(y, 6);
    }
  });

  it('bounds the drawn stars in world units, and nothing when nothing is drawn', () => {
    const p = (x: number, y: number) => ({ n: { x, y } as never, sx: 0, sy: 0, sz: 0, scale3: 1, r3: 1 });
    expect(worldBounds([p(1, 5), p(-3, 2)])).toEqual({ minX: -3, minY: 2, maxX: 1, maxY: 5 });
    expect(worldBounds([])).toBeNull();
  });

  it('is left off a map too small to hold it and the stars', () => {
    expect(minimapShown(800, 600)).toBe(true);
    expect(minimapShown(800, MINIMAP.h + MINIMAP.bottom + 59)).toBe(false);
    expect(minimapShown(MINIMAP.w + 59, 600)).toBe(false);
  });
});
