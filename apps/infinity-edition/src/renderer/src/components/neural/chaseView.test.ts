// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  chaseProjector, stepChase, chaseInputOf, aimBy, altitudeOf, islandAltitude, createPilot, CHASE, PILOT,
  chaseZoomBy, CHASE_ZOOM_MIN, CHASE_ZOOM_MAX,
  type ChaseInput,
} from './starPilot';

const W = 800, H = 600;
const IDLE: ChaseInput = { turn: 0, forward: 0, strafe: 0, lift: 0 };
const ship = (over: Partial<ReturnType<typeof createPilot>> = {}) => ({ ...createPilot(), heading: 0, ...over });

describe('the chase camera, in 3D', () => {
  const s = ship({ x: 100, y: 50, z: 20 });
  const proj = chaseProjector(s, W, H);

  it('puts the ship in the middle, a little below the line of sight', () => {
    const at = proj(s.x, s.y, s.z)!;
    expect(at.sx).toBeCloseTo(W / 2, 9);
    expect(at.sy).toBeGreaterThan(CHASE.centreAt * H);
    expect(at.depth).toBeCloseTo(CHASE.back, 9);
  });

  it('a star higher up is higher on screen; ahead is smaller; behind is not drawn', () => {
    const level = proj(s.x + 200, s.y, s.z)!;
    const above = proj(s.x + 200, s.y, s.z + 80)!;
    expect(above.sy).toBeLessThan(level.sy);
    expect(level.k).toBeLessThan(1);
    expect(proj(s.x - 200, s.y, s.z)).toBeNull();
  });

  it('a star beyond the far limit is not drawn (no wall of dots)', () => {
    expect(proj(s.x + CHASE.far + 100, s.y, s.z)).toBeNull();
  });

  it('a star to the right of the nose is right of the centre', () => {
    expect(proj(s.x + 100, s.y + 30, s.z)!.sx).toBeGreaterThan(W / 2);
    expect(proj(s.x + 100, s.y - 30, s.z)!.sx).toBeLessThan(W / 2);
  });

  it('looks where the nose points, up and down included', () => {
    for (const [heading, pitch] of [[0, 0], [1, 0.5], [Math.PI, -0.8], [-2, 1.2]] as const) {
      const p = chaseProjector(ship({ x: 0, y: 0, z: 0, heading, pitch }), W, H);
      const d = 300;
      const at = p(Math.cos(heading) * Math.cos(pitch) * d, Math.sin(heading) * Math.cos(pitch) * d, Math.sin(pitch) * d)!;
      expect(at.sx).toBeCloseTo(W / 2, 6);
      // On the line of sight, which the ship sits just below.
      expect(at.sy).toBeGreaterThan(CHASE.centreAt * H - 1);
      expect(at.sy).toBeLessThan(p(0, 0, 0)!.sy);
    }
  });

  it('never grows a star past its cap, however close', () => {
    expect(proj(s.x - CHASE.back + CHASE.near + 0.5, s.y, s.z + CHASE.height)!.k).toBeLessThanOrEqual(CHASE.maxK);
  });
});

describe('the stars get an altitude', () => {
  it('stable: the same star is at the same height every time', () => {
    expect(altitudeOf({ id: 7, vaultId: 'v' })).toBe(altitudeOf({ id: 7, vaultId: 'v' }));
  });

  it('near its island, and the islands are spread out', () => {
    for (let id = 0; id < 50; id++) {
      expect(Math.abs(altitudeOf({ id, vaultId: 'notes' }) - islandAltitude('notes'))).toBeLessThanOrEqual(CHASE.starSpread);
    }
    const heights = ['a', 'b', 'c', 'd', 'e', 'f'].map(islandAltitude);
    for (const h of heights) expect(Math.abs(h)).toBeLessThanOrEqual(CHASE.islandSpread);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(CHASE.islandSpread / 2);
  });
});

describe('flying in the third person', () => {
  it('reads the keys: arrows turn, W/S forward and back, A/D sideways, E/Q up and down', () => {
    expect(chaseInputOf(new Set(['ArrowLeft']))).toEqual({ turn: -1, forward: 0, strafe: 0, lift: 0 });
    expect(chaseInputOf(new Set(['KeyW', 'KeyD', 'KeyE']))).toEqual({ turn: 0, forward: 1, strafe: 1, lift: 1 });
    expect(chaseInputOf(new Set(['ArrowDown', 'KeyA', 'KeyQ']))).toEqual({ turn: 0, forward: -1, strafe: -1, lift: -1 });
  });

  it('the mouse aims: right turns right, up lifts the nose, never past the vertical', () => {
    const s = ship();
    aimBy(s, 100, 0);
    expect(s.heading).toBeCloseTo(100 * CHASE.mouse, 9);
    aimBy(s, 0, -100);
    expect(s.pitch).toBeCloseTo(100 * CHASE.mouse, 9);
    aimBy(s, 0, -100000);
    expect(s.pitch).toBe(CHASE.maxPitch);
    aimBy(s, 0, 100000);
    expect(s.pitch).toBe(-CHASE.maxPitch);
  });

  it('forward flies along the nose, climb included, up to the top speed', () => {
    const s = ship({ heading: 0, pitch: 0.5 });
    for (let i = 0; i < 300; i++) stepChase(s, { ...IDLE, forward: 1 }, false, 1);
    expect(s.z).toBeGreaterThan(0);
    expect(Math.atan2(s.vz, Math.hypot(s.vx, s.vy))).toBeCloseTo(0.5, 6);
    expect(Math.hypot(s.vx, s.vy, s.vz)).toBeCloseTo(PILOT.maxSpeed / CHASE.scale, 6);
  });

  it('E climbs straight up the camera, sideways stays level', () => {
    const up = ship();
    for (let i = 0; i < 20; i++) stepChase(up, { ...IDLE, lift: 1 }, false, 1);
    expect(up.z).toBeGreaterThan(0);
    expect(Math.hypot(up.x, up.y)).toBeLessThan(1e-9);
    const side = ship();
    for (let i = 0; i < 20; i++) stepChase(side, { ...IDLE, strafe: 1 }, false, 1);
    expect(side.y).toBeGreaterThan(0);
    expect(side.z).toBe(0);
  });

  it('the arrows turn without moving; a key cancels a flight; a still ship says it stopped', () => {
    const s = ship();
    s.flight = { x: 9, y: 9, scale: null };
    stepChase(s, { ...IDLE, turn: -1 }, false, 1);
    expect(s.heading).toBeCloseTo(-CHASE.turn, 9);
    expect([s.x, s.y, s.z]).toEqual([0, 0, 0]);
    expect(s.flight).toBeNull();
    expect(stepChase(s, IDLE, false, 1)).toBe(false);
  });

  it('drifts to a stop with no key', () => {
    const s = ship();
    for (let i = 0; i < 20; i++) stepChase(s, { ...IDLE, forward: 1 }, false, 1);
    let frames = 0;
    while (stepChase(s, IDLE, false, 1) && frames < 500) frames++;
    expect(frames).toBeLessThan(500);
    expect([s.vx, s.vy, s.vz]).toEqual([0, 0, 0]);
  });
});

describe('the chase camera\u2019s distance', () => {
  it('the wheel moves it further (down) or closer (up), within its range', () => {
    expect(chaseZoomBy(1, 100)).toBeGreaterThan(1);
    expect(chaseZoomBy(1, -100)).toBeLessThan(1);
    expect(chaseZoomBy(1, 1e6)).toBe(CHASE_ZOOM_MAX);
    expect(chaseZoomBy(1, -1e6)).toBe(CHASE_ZOOM_MIN);
  });

  it('a further camera sees the ship further away', () => {
    const s = ship({ chaseZoom: 2 });
    expect(chaseProjector(s, W, H)(s.x, s.y, s.z)!.depth).toBeCloseTo(CHASE.back * 2, 9);
  });
});
