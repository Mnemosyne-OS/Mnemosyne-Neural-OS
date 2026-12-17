// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  stepCombat, applyPickup, dropBomb, clearFlying, makeEnemy, newKindAt,
  ENEMIES, SPLIT_INTO, MINE_LIFE, KIND_FROM_WAVE, HOMING_LIFE, WAVE_BREAK_MS,
  type CombatWords, type Enemy, type EnemyKind,
} from './arcadeCombat';
import { createArcade, fire, type ArcadeState } from './arcadeGame';
import {
  bossDesignFor, bossShielded, lancerBeams, BOSS_DESIGNS, WARDEN_SATELLITES, LANCER_AIM_MS, SPIN_MS,
} from './arcadeBosses';
import { MAX_ADDONS, ADDON_FULL_POINTS, HOMING_MS, addonPositions } from './arcadeAddons';
import { LASER_TICK_DAMAGE, segmentDist2 } from './arcadeLaser';
import { createPilot, flatProjector } from './starPilot';

import { createCombat } from './arcadeCombat';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


const P = flatProjector({ x: 400, y: 300, scale: 1 });
const WORDS: CombatWords = {
  chain: 'CHAIN',
  pickup: { spread: 'S', rapid: 'R', laser: 'L', bomb: 'B', shield: 'H', drone: 'D', orb: 'O', homing: 'M' },
  wave: 'WAVE', addonLost: 'LOST', enraged: 'RAGE',
};

function arena(wave = 1): { s: ArcadeState; ship: ReturnType<typeof createPilot> } {
  const s = createArcade();
  oldRules(s);
  s.on = true;
  s.phase = 'playing';
  s.combat.startedAt = 1;
  s.combat.wave = wave;
  s.combat.toSpawn = 0;
  s.combat.nextWaveAt = Infinity;
  const ship = { ...createPilot(), active: true, heading: 0 };
  return { s, ship };
}

function foe(over: Partial<Enemy> & { kind?: EnemyKind } = {}): Enemy {
  const kind = over.kind ?? 'gunner';
  return {
    id: 1, kind, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: ENEMIES[kind].hp, nextShot: Infinity,
    chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity, ...over,
  };
}

function run(s: ArcadeState, ship: ReturnType<typeof createPilot>, from: number, frames: number): number {
  let now = from;
  for (let i = 0; i < frames; i++) {
    now += 1000 / 60;
    stepCombat(s, 1, now, P, ship, 1, WORDS);
  }
  return now;
}

const shot = (x: number, y: number) => ({ x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 10, pierce: 0, damage: 1 });

describe('arcadeBosses — a different boss each wave', () => {
  it('the five come in turn, then the cycle starts again', () => {
    expect([1, 2, 3, 4, 5].map(bossDesignFor)).toEqual(BOSS_DESIGNS);
    expect(bossDesignFor(6)).toBe('hydra');
    const { s } = arena(3);
    expect(makeEnemy(s.combat, 'boss', 0, 0, 0, 0).design).toBe('warden');
    expect(makeEnemy(s.combat, 'gunner', 0, 0, 0, 0).design).toBeUndefined();
  });

  it('the warden calls its satellites and cannot be hurt while one lives', () => {
    const { s, ship } = arena(3);
    s.combat.invulnerableUntil = Infinity;
    const w = foe({ kind: 'boss', design: 'warden', x: 200, y: 0, hp: 50, id: 7 });
    s.combat.enemies.push(w);
    run(s, ship, 0, 1);
    const sats = s.combat.enemies.filter((e) => e.kind === 'satellite');
    expect(sats).toHaveLength(WARDEN_SATELLITES);
    expect(sats.every((e) => e.parent === 7)).toBe(true);
    expect(bossShielded(s.combat, w)).toBe(true);
    // A shot rings off it.
    s.missiles.push(shot(w.x, w.y));
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(w.hp).toBe(50);
    expect(s.missiles).toHaveLength(0);
    // A bomb does not touch it either.
    dropBomb(s, 110, P, { ...ship, x: w.x, y: w.y }, 1, new Map(), () => ({ degree: 0, world: { x: 0, y: 0, z: 0 } }), () => 10, WORDS);
    expect(w.hp).toBe(50);
    // Satellites gone: it can be hurt.
    s.combat.enemies = s.combat.enemies.filter((e) => e.kind !== 'satellite');
    expect(bossShielded(s.combat, w)).toBe(false);
    s.missiles.push(shot(w.x, w.y));
    stepCombat(s, 1, 200, P, ship, 1, WORDS);
    expect(w.hp).toBe(49);
  });

  it('satellites follow their boss, and go with it', () => {
    const { s, ship } = arena(3);
    s.combat.invulnerableUntil = Infinity;
    const w = foe({ kind: 'boss', design: 'warden', x: 200, y: 0, hp: 50, id: 7 });
    s.combat.enemies.push(w);
    run(s, ship, 0, 2);
    const sat = s.combat.enemies.find((e) => e.kind === 'satellite')!;
    expect(Math.hypot(sat.x - w.x, sat.y - w.y)).toBeCloseTo(82, 0);
    s.combat.enemies = s.combat.enemies.filter((e) => e.kind !== 'boss');
    run(s, ship, 100, 1);
    expect(s.combat.enemies.filter((e) => e.kind === 'satellite')).toHaveLength(0);
  });

  it('at half its life a boss turns enraged, once, and the warden calls its satellites again', () => {
    const { s, ship } = arena(3);
    s.combat.invulnerableUntil = Infinity;
    // Wave 3: its full life is 48, so 20 is past half.
    const w = foe({ kind: 'boss', design: 'warden', x: 200, y: 0, hp: 20, id: 7, summoned: true });
    s.combat.enemies.push(w);
    run(s, ship, 0, 1);
    expect(w.enraged).toBe(true);
    expect(s.combat.enemies.filter((e) => e.kind === 'satellite')).toHaveLength(WARDEN_SATELLITES);
    run(s, ship, 100, 3);
    expect(s.combat.enemies.filter((e) => e.kind === 'satellite')).toHaveLength(WARDEN_SATELLITES);
    // Above half: not enraged.
    const h = arena(1);
    const b = foe({ kind: 'boss', design: 'hydra', x: 200, y: 0, hp: 20 });
    h.s.combat.enemies.push(b);
    run(h.s, h.ship, 0, 1);
    expect(b.enraged).toBeUndefined();
  });

  it('the spiral spins out bullets for a while, then dashes at the ship', () => {
    const { s, ship } = arena(2);
    s.combat.invulnerableUntil = Infinity;
    const b = foe({ kind: 'boss', design: 'spiral', x: 250, y: 0, hp: 999, nextShot: 0, pattern: 0 });
    s.combat.enemies.push(b);
    let now = 0;
    while (b.spinUntil === undefined && now < 5000) now = run(s, ship, now, 1);
    const n0 = s.combat.bullets.length;
    now = run(s, ship, now, 30);
    // 30 frames = 500 ms: five volleys of two arms.
    expect(s.combat.bullets.length).toBeGreaterThanOrEqual(n0 + 8);
    while (b.dashUntil === undefined && now < 20_000) now = run(s, ship, now, 1);
    const before = Math.hypot(b.x, b.y);
    const speed = Math.hypot(b.vx, b.vy);
    run(s, ship, now, 10);
    expect(Math.hypot(b.x, b.y)).toBeLessThan(before - 40);
    // A dash keeps its speed (the regular steering would brake it).
    expect(Math.hypot(b.vx, b.vy)).toBeGreaterThan(speed * 0.95);
    expect(now).toBeGreaterThan(SPIN_MS);
  });

  it('the hive blinks to the other side of the ship after an attack', () => {
    const { s, ship } = arena(4);
    s.combat.invulnerableUntil = Infinity;
    const b = foe({ kind: 'boss', design: 'hive', x: 250, y: 0, hp: 999, nextShot: 0, pattern: 0 });
    s.combat.enemies.push(b);
    let now = 0;
    while ((b.pattern ?? 0) === 0 && now < 5000) now = run(s, ship, now, 1);
    expect(b.x).toBeLessThan(0);
    expect(s.combat.enemies.filter((e) => e.kind === 'weaver').length).toBeGreaterThan(0);
  });

  it('the lancer aims (harmless), then fires a beam that hits the ship under it', () => {
    const { s, ship } = arena(5);
    const b = foe({ kind: 'boss', design: 'lancer', x: 300, y: 0, hp: 999, nextShot: 0, pattern: 0 });
    s.combat.enemies.push(b);
    let now = 0;
    while (b.beamAt === undefined && now < 5000) now = run(s, ship, now, 1);
    const lives = s.combat.lives;
    expect(lancerBeams(b, now, 1, 1)?.firing).toBe(false);
    now = run(s, ship, now, Math.floor((LANCER_AIM_MS - 100) / (1000 / 60)));
    expect(s.combat.lives).toBe(lives);
    now = run(s, ship, now, 20);
    expect(lancerBeams(b, now, 1, 1)?.firing).toBe(true);
    expect(s.combat.lives).toBe(lives - 1);
  });

  it('a boss shot down leaves a module among its drops', () => {
    const { s, ship } = arena();
    s.combat.enemies.push(foe({ kind: 'boss', x: 100, y: 0, hp: 1 }));
    s.missiles.push(shot(100, 0));
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(['drone', 'orb', 'homing']).toContain(s.combat.pickups[0]!.kind);
  });

  it('a change of view does not count satellites as the wave’s', () => {
    const { s } = arena(3);
    s.combat.enemies.push(foe({ kind: 'boss', design: 'warden' }), foe({ kind: 'satellite', id: 2 }), foe({ id: 3 }));
    clearFlying(s.combat);
    expect(s.combat.toSpawn).toBe(1);
  });
});

describe('arcadeCombat — new kinds, wave after wave', () => {
  it('a wave that brings a kind for the first time names it, and sends it in first', () => {
    expect(newKindAt(1)).toBeNull();
    expect(newKindAt(KIND_FROM_WAVE.weaver)).toBe('weaver');
    expect(newKindAt(KIND_FROM_WAVE.layer)).toBe('layer');
    const { s, ship } = arena(1);
    s.combat.invulnerableUntil = Infinity;
    s.combat.nextWaveAt = 1;
    s.combat.bossCame = true;
    run(s, ship, 10, 2);
    expect(s.combat.wave).toBe(2);
    expect(s.combat.newKind).toBe('weaver');
    expect(s.combat.enemies[0]?.kind).toBe('weaver');
    expect(s.combat.forceKind).toBeNull();
    expect(WAVE_BREAK_MS).toBeGreaterThan(0);
  });

  it('a splitter shot down breaks into chasers; bombed, it does not', () => {
    const { s, ship } = arena(4);
    s.combat.enemies.push(foe({ kind: 'splitter', x: 150, y: 0, hp: 1 }));
    s.missiles.push(shot(150, 0));
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(s.combat.enemies.filter((e) => e.kind === 'chaser')).toHaveLength(SPLIT_INTO);
    const b = arena(4);
    b.s.combat.enemies.push(foe({ kind: 'splitter', x: 50, y: 0, hp: 1 }));
    dropBomb(b.s, 0, P, b.ship, 1, new Map(), () => ({ degree: 0, world: { x: 0, y: 0, z: 0 } }), () => 10, WORDS);
    expect(b.s.combat.enemies).toHaveLength(0);
  });

  it('a layer leaves a mine that stays put, and goes off when the ship comes close', () => {
    const { s, ship } = arena(6);
    const l = foe({ kind: 'layer', x: 150, y: 0, nextShot: 0 });
    s.combat.enemies.push(l);
    let now = 0;
    while (s.combat.bullets.length === 0 && now < 3000) now = run(s, ship, now, 1);
    const mine = s.combat.bullets[0]!;
    expect(mine.mine).toBe(true);
    expect(mine.life).toBeGreaterThan(MINE_LIFE - 5);
    const at = { x: mine.x, y: mine.y };
    s.combat.enemies.length = 0;
    run(s, ship, now, 5);
    expect(s.combat.bullets[0]).toMatchObject(at);
    const lives = s.combat.lives;
    ship.x = mine.x;
    ship.y = mine.y;
    run(s, ship, now + 200, 1);
    expect(s.combat.lives).toBe(lives - 1);
  });

  it('a weaver drifts across its path, a gunner of the same start does not', () => {
    const path = (kind: EnemyKind) => {
      const { s, ship } = arena(2);
      s.combat.invulnerableUntil = Infinity;
      const e = foe({ kind, x: 500, y: 0, id: 3 });
      s.combat.enemies.push(e);
      let maxY = 0;
      let now = 0;
      for (let i = 0; i < 40; i++) {
        now = run(s, ship, now, 1);
        maxY = Math.max(maxY, Math.abs(e.y));
      }
      return maxY;
    };
    expect(path('weaver')).toBeGreaterThan(path('gunner') + 5);
  });
});

describe('arcadeAddons — modules that fly with the ship', () => {
  it('a module pick-up adds one, up to the most the ship carries; past that it pays points', () => {
    const { s } = arena();
    for (let i = 0; i < MAX_ADDONS; i++) expect(applyPickup(s, 'drone', 0)).toBe(true);
    expect(s.combat.addons).toHaveLength(MAX_ADDONS);
    expect(applyPickup(s, 'orb', 0)).toBe(false);
    expect(s.combat.addons).toHaveLength(MAX_ADDONS);
    expect(s.score).toBe(ADDON_FULL_POINTS);
  });

  it('a hit takes the last module before a life', () => {
    const { s, ship } = arena();
    applyPickup(s, 'drone', 0);
    applyPickup(s, 'orb', 0);
    s.combat.bullets.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    // The orb would eat a bullet on the ship: take it out of the way first.
    s.combat.addons = ['drone'];
    const lives = s.combat.lives;
    run(s, ship, 0, 1);
    expect(s.combat.addons).toHaveLength(0);
    expect(s.combat.lives).toBe(lives);
    expect(s.combat.texts.some((t) => t.text === 'LOST')).toBe(true);
  });

  it('a drone fires every shot the ship fires, from its own place', () => {
    const { s, ship } = arena();
    applyPickup(s, 'drone', 0);
    expect(fire(s, ship, 1, 1)).toBe(2);
    expect(new Set(s.missiles.map((m) => `${m.x},${m.y}`)).size).toBe(2);
    // Under the laser, each drone has a beam of its own.
    applyPickup(s, 'laser', 0);
    fire(s, ship, 1, 1000);
    expect(s.beams).toHaveLength(2);
  });

  it('an orb eats the bullets it touches and hurts the enemy it touches', () => {
    const { s, ship } = arena();
    applyPickup(s, 'orb', 0);
    const at = addonPositions(s.combat.addons, ship, 50, 1)[0]!;
    s.combat.bullets.push({ x: at.x, y: at.y, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    const e = foe({ kind: 'tank', x: at.x, y: at.y, id: 4 });
    s.combat.enemies.push(e);
    stepCombat(s, 1e-9, 50, P, ship, 1, WORDS);
    expect(s.combat.bullets).toHaveLength(0);
    expect(e.hp).toBe(ENEMIES.tank.hp - 1);
  });

  it('a homing pod launches at the nearest enemy, and its missile turns toward it', () => {
    const { s, ship } = arena();
    applyPickup(s, 'homing', 0);
    const e = foe({ x: 0, y: 300, id: 5, nextShot: Infinity });
    s.combat.enemies.push(e);
    stepCombat(s, 1e-9, 10, P, ship, 1, WORDS);
    const m = s.missiles.find((x) => x.homing);
    expect(m).toBeDefined();
    expect(m!.life).toBe(HOMING_LIFE);
    // Not again before HOMING_MS.
    stepCombat(s, 1e-9, 10 + HOMING_MS / 2, P, ship, 1, WORDS);
    expect(s.missiles.filter((x) => x.homing)).toHaveLength(1);
    // Turned off course, it comes back toward its target.
    m!.vx = 13;
    m!.vy = 0;
    for (let i = 0; i < 20; i++) stepCombat(s, 1, 20 + i, P, ship, 1, WORDS);
    expect(m!.vy).toBeGreaterThan(5);
  });
});

describe('arcadeLaser — the beam against enemies', () => {
  it('an enemy under a ticking beam loses a tick of damage, and the tick is spent', () => {
    const { s, ship } = arena();
    applyPickup(s, 'laser', 0);
    const e = foe({ kind: 'tank', x: 200, y: 0, id: 6 });
    s.combat.enemies.push(e);
    fire(s, ship, 1, 1);
    stepCombat(s, 1e-9, 2, P, ship, 1, WORDS);
    expect(e.hp).toBe(ENEMIES.tank.hp - LASER_TICK_DAMAGE);
    expect(s.beams[0]!.tick).toBe(false);
    stepCombat(s, 1e-9, 3, P, ship, 1, WORDS);
    expect(e.hp).toBe(ENEMIES.tank.hp - LASER_TICK_DAMAGE);
  });

  it('the distance to a segment is to its nearest point, ends included', () => {
    expect(segmentDist2(5, 3, 0, 0, 10, 0)).toBe(9);
    expect(segmentDist2(-4, 0, 0, 0, 10, 0)).toBe(16);
    expect(segmentDist2(13, 4, 0, 0, 10, 0)).toBe(25);
  });
});
