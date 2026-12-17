// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import {
  magnetize, sparkle, orbPulse, drawPickupOrb, drawShipAura, PICKUP_COLOR, WEAPON_COLOR, SHIELD_COLOR, GOLD, MAGNET_PX,
} from './arcadePowerFx';
import { createArcade, fire, type Particle } from './arcadeGame';
import { stepCombat, applyPickup, WEAPON_MS, type CombatWords } from './arcadeCombat';
import { applySpineBonus, SHIELD_MS } from './arcadeSpines';
import { createPilot, flatProjector } from './starPilot';

import { createCombat } from './arcadeCombat';
import type { ArcadeState } from './arcadeGame';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


const P = flatProjector({ x: 400, y: 300, scale: 1 });
const WORDS: CombatWords = {
  chain: 'CHAIN', pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' },
};
const SPINE_WORDS = {
  life: 'L', bomb: 'B', double: 'x2', shield: 'S', malus: 'M',
  weapon: { base: 'G', spread: 'SP', rapid: 'R', laser: 'LA' },
};

function recorder() {
  const arcs: { r: number; start: number; end: number; style: string }[] = [];
  const fills: string[] = [];
  const texts: string[] = [];
  let fill = '', stroke = '', last = { r: 0, start: 0, end: 0 };
  const ctx = {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(),
    arc: (_x: number, _y: number, r: number, start: number, end: number) => { last = { r, start, end }; },
    fill: () => { fills.push(fill); },
    stroke: () => { arcs.push({ ...last, style: stroke }); },
    fillText: (t: string) => { texts.push(t); },
    set fillStyle(v: string) { fill = v; }, get fillStyle() { return fill; },
    set strokeStyle(v: string) { stroke = v; }, get strokeStyle() { return stroke; },
    globalAlpha: 1, lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
  return { ctx, arcs, fills, texts };
}

describe('pick-ups that can be seen', () => {
  it('pulse and bob with time, each out of step with the next', () => {
    const a = orbPulse(0, 0), b = orbPulse(300, 0), c = orbPulse(0, 2);
    expect(a.scale).not.toBeCloseTo(b.scale, 3);
    expect(a.scale).not.toBeCloseTo(c.scale, 3);
    for (const p of [a, b, c]) {
      expect(p.scale).toBeGreaterThanOrEqual(0.85);
      expect(p.scale).toBeLessThanOrEqual(1.15);
    }
  });

  it('draw a halo, the orb in its colour, three turning arcs and their letter', () => {
    const { ctx, arcs, fills, texts } = recorder();
    drawPickupOrb(ctx, 100, 100, 1, 'laser', 500, 0, 0);
    expect(fills.filter((f) => f === PICKUP_COLOR.laser).length).toBe(4);
    expect(arcs).toHaveLength(3);
    expect(texts).toEqual(['L']);
  });

  it('the arcs turn: they are elsewhere a moment later', () => {
    const a = recorder(), b = recorder();
    drawPickupOrb(a.ctx, 100, 100, 1, 'bomb', 500, 0, 0);
    drawPickupOrb(b.ctx, 100, 100, 1, 'bomb', 500, 400, 0);
    expect(a.arcs[0]!.start).not.toBeCloseTo(b.arcs[0]!.start, 3);
  });
});

describe('the magnet', () => {
  it('pulls a pick-up close to the ship, not one further away', () => {
    const ship = { x: 0, y: 0, z: 0 };
    const near = { x: 50, y: 0, z: 0 };
    expect(magnetize(near, ship, { sx: 450, sy: 300 }, { sx: 400, sy: 300 }, 1)).toBe(true);
    expect(near.x).toBeLessThan(50);
    const far = { x: MAGNET_PX + 20, y: 0, z: 0 };
    expect(magnetize(far, ship, { sx: 400 + MAGNET_PX + 20, sy: 300 }, { sx: 400, sy: 300 }, 1)).toBe(false);
    expect(far.x).toBe(MAGNET_PX + 20);
  });

  it('nothing to pull toward when either is off screen', () => {
    const p = { x: 5, y: 0, z: 0 };
    expect(magnetize(p, { x: 0, y: 0, z: 0 }, null, { sx: 0, sy: 0 }, 1)).toBe(false);
  });

  it('in the fight: a pick-up near the ship comes to it and is taken, with a burst of its colour', () => {
    const s = createArcade();
    oldRules(s);
    s.on = true;
    s.phase = 'playing';
    Object.assign(s.combat, { startedAt: 1, wave: 1, toSpawn: 0, nextWaveAt: Infinity });
    const ship = { ...createPilot(), active: true };
    s.combat.pickups.push({ x: 80, y: 0, z: 0, kind: 'spread', life: 500 });
    let now = 0;
    for (let i = 0; i < 60 && s.combat.pickups.length > 0; i++) {
      now += 16;
      stepCombat(s, 1, now, P, ship, 1, WORDS);
    }
    expect(s.combat.pickups).toHaveLength(0);
    expect(s.combat.weapon).toBe('spread');
    expect(s.particles.some((p: Particle) => p.color === PICKUP_COLOR.spread)).toBe(true);
  });
});

describe('the ship with its power-ups', () => {
  it('fires shots of the weapon’s colour; its own gun keeps the ship’s', () => {
    const s = createArcade();
    oldRules(s);
    s.on = true;
    fire(s, createPilot(), 1, 0);
    expect(s.missiles[0]!.color).toBeUndefined();
    applyPickup(s, 'rapid', 1000);
    fire(s, createPilot(), 1, 1000);
    expect(s.missiles.at(-1)!.color).toBe(WEAPON_COLOR.rapid);
  });

  it('wears the weapon’s aura, and a ring that empties with its time', () => {
    const full = recorder(), half = recorder();
    drawShipAura(full.ctx, 0, 0, 0, 'laser', 1, 0);
    drawShipAura(half.ctx, 0, 0, 0, 'laser', 0.5, 0);
    expect(full.fills).toContain(WEAPON_COLOR.laser);
    const span = (r: ReturnType<typeof recorder>) => r.arcs[0]!.end - r.arcs[0]!.start;
    expect(span(full)).toBeCloseTo(Math.PI * 2, 6);
    expect(span(half)).toBeCloseTo(Math.PI, 6);
  });

  it('no aura with its own gun', () => {
    const r = recorder();
    drawShipAura(r.ctx, 0, 0, 0, 'base', 0, 0);
    expect(r.fills).toHaveLength(0);
    expect(r.arcs).toHaveLength(0);
  });

  it('a bubble while the violet shield holds, flickering in its last half second', () => {
    const on = recorder();
    drawShipAura(on.ctx, 0, 0, 0, 'base', 0, 2000);
    expect(on.arcs.some((a) => a.style === SHIELD_COLOR)).toBe(true);
    const flicker = [0, 70].map((t) => {
      const r = recorder();
      drawShipAura(r.ctx, 0, 0, t, 'base', 0, 300);
      return r.arcs.length;
    });
    expect(flicker).toContain(0);
    expect(flicker.some((n) => n > 0)).toBe(true);
  });

  it('the violet star raises the shield’s bubble for as long as it protects', () => {
    const s = createArcade();
    oldRules(s);
    applySpineBonus(s, 'shield', 10, 1000, { x: 0, y: 0, z: 0 }, SPINE_WORDS);
    expect(s.combat.shieldUntil).toBe(1000 + SHIELD_MS);
    expect(s.combat.invulnerableUntil).toBe(1000 + SHIELD_MS);
  });

  it('a yellow star paying double throws a gold burst', () => {
    const s = createArcade();
    oldRules(s);
    applySpineBonus(s, 'double', 10, 0, { x: 0, y: 0, z: 0 }, SPINE_WORDS);
    expect(s.particles.filter((p) => p.color === GOLD).length).toBeGreaterThan(0);
  });

  it('sparks fly outward, at the given scale', () => {
    const list: Particle[] = [];
    sparkle(list, 0, 0, 0, '#fff', 2, 8);
    expect(list).toHaveLength(8);
    expect(Math.hypot(list[0]!.vx, list[0]!.vy)).toBeGreaterThan(Math.hypot(1, 0));
  });

  it('WEAPON_MS is what the ring measures against', () => {
    expect(WEAPON_MS).toBeGreaterThan(0);
  });
});
