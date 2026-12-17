// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { SHIP_MESHES, bankFor, shipAxes, toWorld, drawShip3d, shipFaces, MAX_BANK } from './shipModel';
import { chaseProjector, createPilot } from './starPilot';
import { SHIP_IDS } from './arcadeGame';

const W = 800, H = 600;

function recorder() {
  const fills: string[] = [];
  let style = '';
  const ctx = {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
    stroke: vi.fn(), arc: vi.fn(),
    fill: () => { fills.push(style); },
    set fillStyle(v: string) { style = v; }, get fillStyle() { return style; },
    strokeStyle: '', lineWidth: 1, lineJoin: 'round', globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
  return { ctx, fills };
}

const ship = (over: Partial<ReturnType<typeof createPilot>> = {}) => ({ ...createPilot(), heading: 0, ...over });

describe('the 3D ship', () => {
  it('every ship is fully in front of the chase camera, whatever the heading and pitch', () => {
    for (const id of SHIP_IDS) {
      for (const [heading, pitch, bank] of [[0, 0, 0], [2, 0.8, 0.5], [-1, -1.2, -0.6]] as const) {
        const s = ship({ x: 40, y: -20, z: 15, heading, pitch, bank });
        const { ctx } = recorder();
        expect(drawShip3d(ctx, chaseProjector(s, W, H), s, id, '#00e5ff', false)).toBe(SHIP_MESHES[id].length);
      }
    }
  });

  it('is shaded: its faces are not all one colour, and none is black', () => {
    for (const id of SHIP_IDS) {
      const s = ship();
      const { ctx, fills } = recorder();
      drawShip3d(ctx, chaseProjector(s, W, H), s, id, '#00e5ff', false);
      expect(new Set(fills).size).toBeGreaterThan(1);
      expect(fills).not.toContain('rgb(0,0,0)');
    }
  });

  it('lights the engine only while it moves', () => {
    const s = ship();
    const still = recorder();
    drawShip3d(still.ctx, chaseProjector(s, W, H), s, 'dart', '#00e5ff', false);
    const moving = recorder();
    drawShip3d(moving.ctx, chaseProjector(s, W, H), s, 'dart', '#00e5ff', true);
    expect(moving.fills).toContain('#ffb347');
    expect(still.fills).not.toContain('#ffb347');
  });

  it('leans into a turn: turning right dips the right wing', () => {
    expect(bankFor(0.05)).toBeGreaterThan(0);
    expect(bankFor(-0.05)).toBeLessThan(0);
    const s = ship({ bank: bankFor(0.05) });
    const p = chaseProjector(s, W, H);
    const axes = shipAxes(s.heading, s.pitch, s.bank);
    const right = toWorld(s, axes, [0, 4, 0]);
    const left = toWorld(s, axes, [0, -4, 0]);
    expect(p(right.x, right.y, right.z)!.sy).toBeGreaterThan(p(left.x, left.y, left.z)!.sy);
  });

  it('never rolls over, however fast the turn', () => {
    expect(bankFor(10)).toBe(MAX_BANK);
    expect(bankFor(-10)).toBe(-MAX_BANK);
  });

  it('flat and level with no bank: the wings are at the same height on screen', () => {
    const s = ship();
    const p = chaseProjector(s, W, H);
    const axes = shipAxes(0, 0, 0);
    const r = toWorld(s, axes, [0, 4, 0]), l = toWorld(s, axes, [0, -4, 0]);
    expect(p(r.x, r.y, r.z)!.sy).toBeCloseTo(p(l.x, l.y, l.z)!.sy, 9);
  });
});

describe('the 3D ship, face by face', () => {
  it('paints the far faces first, so the near ones cover them', () => {
    for (const id of SHIP_IDS) {
      const s = ship({ heading: 0.7, pitch: -0.4, bank: 0.3 });
      const depths = shipFaces(chaseProjector(s, W, H), s, id, '#00e5ff').map((f) => f.depth);
      expect(depths).toEqual([...depths].sort((a, b) => b - a));
      expect(new Set(depths).size).toBeGreaterThan(1);
    }
  });

  it('leaves out a face with only one corner behind the camera', () => {
    const s = ship();
    const real = chaseProjector(s, W, H);
    // A camera that loses the back of the saucer's rim (its faces fan out
    // from the centre, so some keep every corner and some lose one).
    const cut = (x: number, y: number, z?: number) => (x < s.x - 2.5 ? null : real(x, y, z));
    const all = shipFaces(real, s, 'saucer', '#00e5ff').length;
    const some = shipFaces(cut, s, 'saucer', '#00e5ff').length;
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(all);
  });
});
