// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import {
  createCombat, rand, stepCombat, registerKill, applyPickup, dropBomb, weaponAt, clearFlying, drawCombat,
  START_LIVES, START_BOMBS, MAX_LIVES, MAX_BOMBS, ENEMY_POINTS, ENEMY_HP, FIRST_WAVE_MS, WAVE_BREAK_MS, WAVE_BONUS,
  waveSize, onScreenMax, enemyHp, enemyPoints, wavePace,
  HURT_GUARD_MS, WEAPON_MS, CHAIN_STEP, CHAIN_MS, BOMB_RADIUS, type CombatWords,
  ENEMIES, TANK_FROM_WAVE, KIND_FROM_WAVE, pickKind, type Enemy, type EnemyKind,
  BOSS_FAN, BOSS_BURST, BOSS_MINIONS, BOSS_DROPS, BOMB_BOSS_DAMAGE, BOSS_HP_PER_WAVE,
} from './arcadeCombat';
import {
  createArcade, resetRound, fire, stepArcade, drawArcadeHud, SHIPS, WEAPONS, type ArcadeState, type ArcadeLabels,
} from './arcadeGame';
import { createPilot, flatProjector } from './starPilot';

/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


const CAM = { x: 400, y: 300, scale: 1 };
const P = flatProjector(CAM);
const WORDS: CombatWords = {
  chain: 'CHAIN',
  pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' },
  wave: 'WAVE',
};

function playing(now = 0): { s: ArcadeState; ship: ReturnType<typeof createPilot> } {
  const s = createArcade();
  oldRules(s);
  s.on = true;
  s.phase = 'playing';
  s.startedAt = now;
  const ship = { ...createPilot(), active: true, heading: 0 };
  return { s, ship };
}

/** Runs the fight for `frames` frames from `from`, 16.7 ms apart; returns the last `now`. */
function run(s: ArcadeState, ship: ReturnType<typeof createPilot>, from: number, frames: number): number {
  let now = from;
  for (let i = 0; i < frames; i++) {
    now += 1000 / 60;
    stepCombat(s, 1, now, P, ship, 1, WORDS);
  }
  return now;
}

/**
 * The same, with every enemy made a gunner: a chaser that reaches the ship is
 * gone (by design), which would clear a wave the test is counting.
 */
function runGunners(s: ArcadeState, ship: ReturnType<typeof createPilot>, from: number, frames: number): number {
  let now = from;
  for (let i = 0; i < frames; i++) {
    for (const e of s.combat.enemies) e.kind = 'gunner';
    now = run(s, ship, now, 1);
  }
  return now;
}

describe('arcadeCombat — the generator', () => {
  it('the same seed plays the same game', () => {
    const a = createCombat(42), b = createCombat(42);
    const xs = Array.from({ length: 5 }, () => rand(a));
    expect(Array.from({ length: 5 }, () => rand(b))).toEqual(xs);
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
});

describe('arcadeCombat — enemies', () => {
  it('come in waves: the first a moment after the first shot, all of it, and no more', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    let now = run(s, ship, 0, 1);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.wave).toBe(0);
    now = runGunners(s, ship, now, Math.ceil((FIRST_WAVE_MS / 1000) * 60) + 2);
    expect(s.combat.wave).toBe(1);
    // A wave comes in one at a time, then stops: nothing more while it is alive.
    now = runGunners(s, ship, now, 60 * 10);
    expect(s.combat.enemies).toHaveLength(waveSize(1));
    expect(s.combat.toSpawn).toBe(0);
    runGunners(s, ship, now, 60 * 30);
    expect(s.combat.enemies).toHaveLength(waveSize(1));
    expect(s.combat.wave).toBe(1);
  });

  it('the next wave comes after the last enemy of one is down: a bonus, a pause, then more of them', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    let now = runGunners(s, ship, 0, 60 * 12);
    expect(s.combat.wave).toBe(1);
    const before = s.score;
    s.combat.enemies.length = 0;
    // The wave's enemies are down: its boss comes in first.
    now = run(s, ship, now, 1);
    expect(s.combat.events).toContain('boss');
    expect(s.combat.enemies.map((e) => e.kind)).toEqual(['boss']);
    // The boss down too: now the bonus.
    s.combat.enemies.length = 0;
    now = run(s, ship, now, 1);
    expect(s.combat.events).toContain('wave');
    expect(s.score).toBe(before + WAVE_BONUS * 1);
    // The pause: still wave 1 until it has passed.
    now = run(s, ship, now, Math.floor((WAVE_BREAK_MS / 1000) * 60) - 5);
    expect(s.combat.wave).toBe(1);
    now = run(s, ship, now, 10);
    expect(s.combat.wave).toBe(2);
    runGunners(s, ship, now, 60 * 15);
    expect(s.combat.enemies.length + s.combat.toSpawn).toBe(waveSize(2));
  });

  it('each wave is bigger, tougher, faster and worth more, within caps', () => {
    expect(waveSize(2)).toBeGreaterThan(waveSize(1));
    expect(waveSize(99)).toBe(24);
    expect(onScreenMax(99)).toBe(10);
    expect(onScreenMax(1)).toBeLessThan(waveSize(1) + 2);
    expect(enemyHp(1)).toBe(ENEMY_HP);
    expect(enemyHp(4)).toBe(ENEMY_HP + 1);
    expect(enemyPoints(1)).toBe(ENEMY_POINTS);
    expect(enemyPoints(3)).toBeGreaterThan(ENEMY_POINTS);
  });

  it('never more on screen at once than the wave allows', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    s.combat.wave = 9;
    s.combat.toSpawn = 30;
    s.combat.nextWaveAt = 0;
    s.combat.startedAt = 1;
    run(s, ship, 0, 60 * 30);
    expect(s.combat.enemies.length).toBe(onScreenMax(9));
  });

  it('a change of view puts the enemies on screen back into the wave, not out of it', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    run(s, ship, 0, 60 * 12);
    const inWave = s.combat.enemies.length + s.combat.toSpawn;
    clearFlying(s.combat);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.toSpawn).toBe(inWave);
  });

  it('close in on the ship, then circle it instead of ramming it', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    const now = run(s, ship, 0, 100);
    const e = s.combat.enemies[0]!;
    const far = Math.hypot(e.x - ship.x, e.y - ship.y);
    run(s, ship, now, 60 * 20);
    const near = Math.hypot(e.x - ship.x, e.y - ship.y);
    expect(near).toBeLessThan(far);
    expect(near).toBeGreaterThan(60);
  });

  it('shoot at the ship: a bullet leaves toward it', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    let now = run(s, ship, 0, 95);
    let fired = false;
    for (let i = 0; i < 60 * 5 && !fired; i++) {
      now = run(s, ship, now, 1);
      fired = s.combat.events.includes('enemyShot');
    }
    expect(fired).toBe(true);
    const b = s.combat.bullets[s.combat.bullets.length - 1]!;
    const toShip = Math.atan2(ship.y - b.y, ship.x - b.x);
    expect(Math.atan2(b.vy, b.vx)).toBeCloseTo(toShip, 1);
  });

  it('are gone when the round is not being played', () => {
    const { s, ship } = playing();
    const now = run(s, ship, 0, 100);
    expect(s.combat.enemies.length).toBeGreaterThan(0);
    s.phase = 'over';
    run(s, ship, now, 1);
    expect(s.combat.enemies).toHaveLength(0);
  });

  it('take two plain missiles, or one laser bolt, and are worth their points times the combo', () => {
    const { s, ship } = playing();
    s.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 50, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: ENEMY_HP, nextShot: Infinity, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    const shot = (damage: number) => s.missiles.push({ x: 50, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10, pierce: 0, damage });
    shot(1);
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(s.combat.enemies).toHaveLength(1);
    shot(1);
    stepCombat(s, 1, 200, P, ship, 1, WORDS);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.events).toContain('enemyDown');
    expect(s.score).toBe(ENEMY_POINTS);
    s.combat.enemies.push({ id: 2, kind: 'gunner' as const, x: 50, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: ENEMY_HP, nextShot: Infinity, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    shot(2);
    stepCombat(s, 1, 300, P, ship, 1, WORDS);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.score).toBe(ENEMY_POINTS + ENEMY_POINTS * 2);
  });
});

describe('arcadeCombat — being hit', () => {
  const bulletAtShip = (s: ArcadeState) => s.combat.bullets.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });

  it('a bullet on the ship costs a life, flashes red, and the next one inside the guard does nothing', () => {
    const { s, ship } = playing();
    bulletAtShip(s);
    stepCombat(s, 1, 1000, P, ship, 1, WORDS);
    expect(s.combat.lives).toBe(START_LIVES - 1);
    expect(s.combat.events).toContain('hurt');
    expect(s.combat.flash?.color).toBe('#ff3b3b');
    bulletAtShip(s);
    stepCombat(s, 1, 1000 + HURT_GUARD_MS - 1, P, ship, 1, WORDS);
    expect(s.combat.lives).toBe(START_LIVES - 1);
    bulletAtShip(s);
    stepCombat(s, 1, 1000 + HURT_GUARD_MS + 1, P, ship, 1, WORDS);
    expect(s.combat.lives).toBe(START_LIVES - 2);
  });

  it('a bullet that misses flies on', () => {
    const { s, ship } = playing();
    s.combat.bullets.push({ x: 200, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    stepCombat(s, 1, 1000, P, ship, 1, WORDS);
    expect(s.combat.lives).toBe(START_LIVES);
    expect(s.combat.bullets).toHaveLength(1);
  });

  it('the last life ends the round', () => {
    const { s } = playing();
    s.combat.lives = 0;
    stepArcade(s, 1, 10, P, new Map([[1, { sx: 999, sy: 999 }]]), () => ({ degree: 0, color: '#fff' }));
    expect(s.phase).toBe('over');
  });
});

describe('arcadeCombat — kills, combos and chains', () => {
  it('a kill pops its points where it happened, and may drop a pick-up', () => {
    const { s } = playing();
    registerKill(s, 0, { x: 5, y: 6, z: 0 }, 10, 1, WORDS);
    expect(s.combat.texts[0]).toMatchObject({ x: 5, y: 6, text: '+10' });
    expect(s.combat.pickups).toHaveLength(1);
    registerKill(s, 5000, { x: 5, y: 6, z: 0 }, 10, 0, WORDS);
    expect(s.combat.pickups).toHaveLength(1);
  });

  it(`${CHAIN_STEP} kills in a row, close together, make a chain: a bonus, and it says so`, () => {
    const { s } = playing();
    for (let i = 0; i < CHAIN_STEP; i++) registerKill(s, i * 100, { x: 0, y: 0, z: 0 }, 10, 0, WORDS);
    expect(s.combat.events).toContain('chain');
    expect(s.combat.texts.some((t) => t.text.startsWith('CHAIN'))).toBe(true);
    expect(s.combat.rings.length).toBeGreaterThan(0);
  });

  it('the same kills spread out make no chain', () => {
    const { s } = playing();
    for (let i = 0; i < CHAIN_STEP; i++) registerKill(s, i * (CHAIN_MS + 1), { x: 0, y: 0, z: 0 }, 10, 0, WORDS);
    expect(s.combat.events).not.toContain('chain');
  });
});

describe('arcadeCombat — pick-ups and weapons', () => {
  it('flying through a pick-up takes it', () => {
    const { s, ship } = playing();
    s.combat.pickups.push({ x: 0, y: 0, z: 0, kind: 'laser', life: 100 });
    s.combat.pickups.push({ x: 300, y: 0, z: 0, kind: 'bomb', life: 100 });
    stepCombat(s, 1, 50, P, ship, 1, WORDS);
    expect(s.combat.weapon).toBe('laser');
    expect(s.combat.pickups).toHaveLength(1);
    expect(s.combat.events).toContain('pickup');
  });

  it('a weapon lasts WEAPON_MS, then the ship’s own gun is back', () => {
    const { s } = playing();
    applyPickup(s, 'spread', 1000);
    expect(weaponAt(s.combat, 1000 + WEAPON_MS - 1)).toBe('spread');
    expect(weaponAt(s.combat, 1000 + WEAPON_MS)).toBe('base');
  });

  it('bombs and lives are capped', () => {
    const { s } = playing();
    for (let i = 0; i < 10; i++) { applyPickup(s, 'bomb', 0); applyPickup(s, 'shield', 0); }
    expect(s.combat.bombs).toBe(MAX_BOMBS);
    expect(s.combat.lives).toBe(MAX_LIVES);
  });

  it('the spread fires five, the rapid fire reloads faster, the laser is a beam and fires no missile', () => {
    const { s, ship } = playing();
    applyPickup(s, 'spread', 0);
    expect(fire(s, ship, 1, 1)).toBe(5);
    const r = playing();
    applyPickup(r.s, 'rapid', 0);
    fire(r.s, r.ship, 1, 1);
    expect(fire(r.s, r.ship, 1, 1 + SHIPS.dart.fireMs * WEAPONS.rapid.fireFactor)).toBe(1);
    const l = playing();
    applyPickup(l.s, 'laser', 0);
    expect(fire(l.s, l.ship, 1, 1)).toBe(1);
    expect(l.s.missiles).toHaveLength(0);
    expect(l.s.beams).toHaveLength(1);
    expect(l.s.beams[0]!.tick).toBe(true);
  });

  it('the laser beam takes down every star on its line when it ticks, and only then', () => {
    const { s, ship } = playing();
    applyPickup(s, 'laser', 0);
    const info = () => ({ degree: 0, color: '#fff' });
    // The ship at the origin (screen 400,300), the nose along +x.
    const stars = new Map([[1, { sx: 450, sy: 300 }], [2, { sx: 900, sy: 302 }], [3, { sx: 450, sy: 400 }]]);
    fire(s, ship, 1, 1);
    stepArcade(s, 1, 2, P, stars, info);
    expect(s.destroyed.has(1)).toBe(true);
    expect(s.destroyed.has(2)).toBe(true);
    expect(s.destroyed.has(3)).toBe(false);
    stepCombat(s, 1, 3, P, ship, 1, WORDS);
    // Held again before the gun reloads: it shines, it does not hit.
    fire(s, ship, 1, 4);
    expect(s.beams[0]!.tick).toBe(false);
    stepArcade(s, 1, 5, P, new Map([[4, { sx: 600, sy: 300 }]]), info);
    expect(s.destroyed.has(4)).toBe(false);
  });
});

describe('arcadeCombat — the bomb', () => {
  const info = () => ({ degree: 0, world: { x: 0, y: 0, z: 0 } });
  const points = () => 10;

  it('clears the stars and the enemies around the ship, and no further; the bullets go too', () => {
    const { s, ship } = playing();
    s.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 100, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    s.combat.enemies.push({ id: 2, kind: 'gunner' as const, x: BOMB_RADIUS + 50, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    s.combat.bullets.push({ x: 10, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10 });
    const stars = new Map([[1, { sx: 400 + 50, sy: 300 }], [2, { sx: 400 + BOMB_RADIUS + 5, sy: 300 }]]);
    const cleared = dropBomb(s, 0, P, ship, 1, stars, info, points, WORDS);
    expect(cleared).toEqual([1]);
    expect(s.destroyed.has(1)).toBe(true);
    expect(s.destroyed.has(2)).toBe(false);
    expect(s.combat.enemies.map((e) => e.id)).toEqual([2]);
    expect(s.combat.bullets).toHaveLength(0);
    expect(s.combat.bombs).toBe(START_BOMBS - 1);
    expect(s.combat.flash?.color).toBe('#ffffff');
    expect(s.combat.events).toContain('bomb');
  });

  it('does nothing without a bomb, or outside a round', () => {
    const { s, ship } = playing();
    s.combat.bombs = 0;
    expect(dropBomb(s, 0, P, ship, 1, new Map([[1, { sx: 400, sy: 300 }]]), info, points, WORDS)).toEqual([]);
    expect(s.combat.events).not.toContain('bomb');
    const o = playing();
    o.s.phase = 'ready';
    expect(dropBomb(o.s, 0, P, o.ship, 1, new Map([[1, { sx: 400, sy: 300 }]]), info, points, WORDS)).toEqual([]);
    expect(o.s.combat.bombs).toBe(START_BOMBS);
  });
});

describe('arcadeCombat — rounds and views', () => {
  it('a new round starts with full lives, one bomb, the ship’s gun and nothing flying', () => {
    const { s } = playing();
    Object.assign(s.combat, { lives: 1, bombs: 4, weapon: 'laser', weaponUntil: 1e9 });
    s.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    resetRound(s);
    expect([s.combat.lives, s.combat.bombs, s.combat.weapon, s.combat.enemies.length]).toEqual([START_LIVES, START_BOMBS, 'base', 0]);
  });

  it('a change of view clears what flies, and keeps lives and bombs', () => {
    const { s } = playing();
    s.combat.bombs = 3;
    s.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    s.combat.pickups.push({ x: 0, y: 0, z: 0, kind: 'bomb', life: 9 });
    clearFlying(s.combat);
    expect([s.combat.enemies.length, s.combat.pickups.length, s.combat.bombs]).toEqual([0, 0, 3]);
  });
});

describe('arcadeCombat — drawing', () => {
  function recorder() {
    const texts: string[] = [];
    const rects: number[][] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), strokeRect: vi.fn(),
      fillText: (t: string) => { texts.push(t); }, strokeText: vi.fn(),
      fillRect: (...r: number[]) => { rects.push(r); },
      fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic', lineWidth: 1, lineJoin: 'round',
    } as unknown as CanvasRenderingContext2D;
    return { ctx, texts, rects };
  }
  const LABELS: ArcadeLabels = {
    score: 'SCORE', best: 'BEST', over: 'OVER', newBest: 'NEW', again: 'AGAIN', ready: 'READY', down: 'DOWN', chain: 'CHAIN',
    weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' }, pickup: WORDS.pickup,
  };

  it('draws every enemy, the floating texts, and the flash over the whole map while it lasts', () => {
    const { s } = playing();
    s.combat.enemies.push({ id: 1, kind: 'gunner' as const, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 0, chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity });
    s.combat.texts.push({ x: 0, y: 0, z: 0, text: '+10', color: '#fff', life: 10, max: 55, size: 12 });
    s.combat.flash = { color: '#ff3b3b', at: 100 };
    const drawn: number[] = [];
    const { ctx, texts, rects } = recorder();
    drawCombat(ctx, s, P, 150, 800, 600, (e) => { drawn.push(e.id); });
    expect(drawn).toEqual([1]);
    expect(texts).toContain('+10');
    expect(rects).toContainEqual([0, 0, 800, 600]);
    const later = recorder();
    drawCombat(later.ctx, s, P, 1000, 800, 600, () => {});
    expect(later.rects).toHaveLength(0);
    expect(s.combat.flash).toBeNull();
  });

  it('the HUD shows the lives, the bombs and the weapon with its seconds; the end says why', () => {
    const { s } = playing();
    applyPickup(s, 'laser', 0);
    const { ctx, texts } = recorder();
    drawArcadeHud(ctx, s, LABELS, 800, 600, 5000, '#fff', '#000');
    // The lives are a drawn gauge now (drawLifeGauge), no longer a row of hearts.
    expect(texts.some((t) => t.includes('●'))).toBe(true);
    // The weapon is its own badge, with the seconds it has left.
    expect(texts).toContain('LASER  10s');
    expect(texts.some((t) => t.includes('♥'))).toBe(false);
    s.phase = 'over';
    s.combat.lives = 0;
    const end = recorder();
    drawArcadeHud(end.ctx, s, LABELS, 800, 600, 6000, '#fff', '#000');
    expect(end.texts.some((t) => t.startsWith('DOWN'))).toBe(true);
  });
});

/** An enemy placed by hand (a gunner unless said otherwise), never shooting unless asked. */
function foe(over: Partial<Enemy> & { kind?: EnemyKind } = {}): Enemy {
  const kind = over.kind ?? 'gunner';
  return {
    id: 1, kind, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hp: ENEMIES[kind].hp, nextShot: Infinity,
    chargeAt: 0, burstLeft: 0, burstAt: 0, orbit: 1, hitAt: -Infinity, ...over,
  };
}

/** A round in wave 1, with no new enemy nor wave coming in: only the ones placed by hand. */
function arena() {
  const { s, ship } = playing();
  s.combat.startedAt = 1;
  s.combat.wave = 1;
  s.combat.toSpawn = 0;
  // Never "cleared" and never due: clearing the arena does not bring a wave in.
  s.combat.nextWaveAt = Infinity;
  return { s, ship };
}

describe('arcadeCombat — the kinds of enemy', () => {
  it('come from every side on the flat map', () => {
    const { s, ship } = playing();
    s.combat.invulnerableUntil = Infinity;
    const sides = new Set<string>();
    let now = 0;
    for (let i = 0; i < 60; i++) {
      s.combat.enemies.length = 0;
      s.combat.startedAt = 1;
      s.combat.wave = Math.max(1, s.combat.wave);
      s.combat.toSpawn = 1;
      s.combat.nextSpawnAt = 0;
      now = run(s, ship, now, 1);
      const e = s.combat.enemies[0];
      if (e) sides.add(`${Math.sign(Math.round(e.x))}${Math.sign(Math.round(e.y))}`);
    }
    expect(sides.size).toBeGreaterThanOrEqual(3);
  });

  it('each kind comes in from its own wave, never before', () => {
    const { s } = playing();
    const seen = (wave: number) => {
      const kinds = new Set<EnemyKind>();
      for (let i = 0; i < 1500; i++) kinds.add(pickKind(s.combat, wave));
      return kinds;
    };
    expect([...seen(1)].sort()).toEqual(['chaser', 'gunner']);
    expect(seen(TANK_FROM_WAVE - 1).has('tank')).toBe(false);
    expect(seen(TANK_FROM_WAVE).has('tank')).toBe(true);
    for (const [kind, wave] of Object.entries(KIND_FROM_WAVE)) {
      if (wave > 1) expect(seen(wave - 1).has(kind as EnemyKind)).toBe(false);
      expect(seen(wave).has(kind as EnemyKind)).toBe(true);
    }
    expect(seen(6).size).toBe(Object.keys(KIND_FROM_WAVE).length);
  });

  it('a gunner closes in, then circles the ship instead of ramming it', () => {
    const { s, ship } = arena();
    s.combat.invulnerableUntil = Infinity;
    const e = foe({ x: 450, y: 0 });
    s.combat.enemies.push(e);
    const now = run(s, ship, 0, 10);
    const far = Math.hypot(e.x - ship.x, e.y - ship.y);
    run(s, ship, now, 60 * 20);
    const near = Math.hypot(e.x - ship.x, e.y - ship.y);
    expect(near).toBeLessThan(far);
    expect(near).toBeGreaterThan(100);
  });

  it('a chaser dives at the ship and explodes on it: a life lost, and it is gone', () => {
    const { s, ship } = arena();
    s.combat.enemies.push(foe({ kind: 'chaser', x: 200, y: 30 }));
    run(s, ship, 0, 200);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.lives).toBe(START_LIVES - 1);
  });

  it('a chaser that reaches the ship during the guard is gone and costs nothing', () => {
    const { s, ship } = arena();
    s.combat.invulnerableUntil = Infinity;
    s.combat.enemies.push(foe({ kind: 'chaser', x: 5, y: 0 }));
    run(s, ship, 0, 2);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.lives).toBe(START_LIVES);
  });

  it('a tank glows, then fires a fan at once', () => {
    const { s, ship } = arena();
    s.combat.invulnerableUntil = Infinity;
    const t = foe({ kind: 'tank', x: 200, y: 0, nextShot: 0 });
    s.combat.enemies.push(t);
    run(s, ship, 0, 1);
    expect(t.chargeAt).not.toBe(0);
    expect(s.combat.bullets).toHaveLength(0);
    let now = 0;
    while (s.combat.bullets.length === 0 && now < 5000) now = run(s, ship, now, 1);
    expect(s.combat.bullets).toHaveLength(ENEMIES.tank.volley);
    const angles = s.combat.bullets.map((b) => Math.atan2(b.vy, b.vx).toFixed(2));
    expect(new Set(angles).size).toBe(ENEMIES.tank.volley);
  });

  it('a gunner fires a burst: its shots leave one after another, spaced', () => {
    const { s, ship } = arena();
    s.combat.invulnerableUntil = Infinity;
    s.combat.enemies.push(foe({ x: 200, y: 0, nextShot: 0 }));
    let now = 0;
    while (s.combat.bullets.length === 0 && now < 5000) now = run(s, ship, now, 1);
    expect(s.combat.bullets).toHaveLength(1);
    now = run(s, ship, now, 3);
    expect(s.combat.bullets).toHaveLength(1);
    run(s, ship, now, 30);
    expect(s.combat.bullets.length).toBe(ENEMIES.gunner.volley);
  });

  it('a hit flashes the enemy, knocks it back, and counts for the accuracy', () => {
    const { s, ship } = arena();
    const e = foe({ kind: 'tank', x: 50, y: 0 });
    s.combat.enemies.push(e);
    s.missiles.push({ x: 50, y: 0, z: 0, vx: 10, vy: 0, vz: 0, life: 10, pierce: 0, damage: 1 });
    stepCombat(s, 1, 500, P, ship, 1, WORDS);
    expect(e.hitAt).toBe(500);
    expect(e.vx).toBeGreaterThan(0);
    expect(s.combat.hits).toBe(1);
  });

  it('each kind is worth its own points, more each wave', () => {
    expect(enemyPoints(1, 'tank')).toBe(ENEMIES.tank.points);
    expect(enemyPoints(1, 'chaser')).toBeLessThan(enemyPoints(1, 'gunner'));
    expect(enemyHp(1, 'tank')).toBe(ENEMIES.tank.hp);
    expect(enemyHp(4, 'chaser')).toBe(ENEMIES.chaser.hp + 1);
  });

  it('the round remembers its best chain, for the end-of-round bonuses', () => {
    const { s } = playing();
    for (let i = 0; i < 7; i++) registerKill(s, i * 100, { x: 0, y: 0, z: 0 }, 10, 0, WORDS);
    registerKill(s, 10_000, { x: 0, y: 0, z: 0 }, 10, 0, WORDS);
    expect(s.combat.bestChain).toBe(7);
  });
});

describe('arcadeCombat — the boss at the end of each wave', () => {
  /** Wave `n` with its regular enemies all down, the boss not come yet. */
  function waveCleared(n = 1) {
    const { s, ship } = playing();
    s.combat.startedAt = 1;
    s.combat.wave = n;
    s.combat.toSpawn = 0;
    s.combat.nextWaveAt = 0;
    s.combat.invulnerableUntil = Infinity;
    return { s, ship };
  }

  it('comes in once the wave\u2019s enemies are down, announced, and only once', () => {
    const { s, ship } = waveCleared();
    let now = run(s, ship, 0, 1);
    expect(s.combat.enemies.map((e) => e.kind)).toEqual(['boss']);
    expect(s.combat.events).toContain('boss');
    expect(s.combat.bossAt).toBeGreaterThan(0);
    // Shot down: the wave is over (the bonus), no second boss.
    s.combat.enemies.length = 0;
    now = run(s, ship, now, 1);
    expect(s.combat.events).toContain('wave');
    expect(s.combat.events).not.toContain('boss');
    run(s, ship, now, 30);
    expect(s.combat.enemies.some((e) => e.kind === 'boss')).toBe(false);
  });

  it('every wave has its boss: the next wave\u2019s comes too', () => {
    const { s, ship } = waveCleared();
    let now = run(s, ship, 0, 1);
    s.combat.enemies.length = 0;
    now = run(s, ship, now, 1);
    // The pause, then wave 2 comes in; its enemies down, its boss comes.
    while (s.combat.wave < 2 && now < 20_000) now = run(s, ship, now, 1);
    expect(s.combat.wave).toBe(2);
    s.combat.toSpawn = 0;
    s.combat.enemies.length = 0;
    now = run(s, ship, now, 1);
    expect(s.combat.enemies.map((e) => e.kind)).toEqual(['boss']);
    expect(s.combat.enemies[0]!.hp).toBe(enemyHp(2, 'boss'));
  });

  it('never before the wave\u2019s own enemies are down', () => {
    const { s, ship } = waveCleared();
    s.combat.toSpawn = 2;
    s.combat.nextSpawnAt = Infinity;
    run(s, ship, 0, 5);
    expect(s.combat.enemies.some((e) => e.kind === 'boss')).toBe(false);
  });

  it('each wave\u2019s boss is tougher and worth more', () => {
    expect(enemyHp(1, 'boss')).toBe(ENEMIES.boss.hp);
    expect(enemyHp(3, 'boss')).toBe(ENEMIES.boss.hp + 2 * BOSS_HP_PER_WAVE);
    expect(enemyPoints(2, 'boss')).toBeGreaterThan(enemyPoints(1, 'boss'));
    const { s, ship } = waveCleared(4);
    run(s, ship, 0, 1);
    expect(s.combat.enemies[0]!.hp).toBe(enemyHp(4, 'boss'));
  });

  it('attacks in turn: a wide fan, an aimed burst, then chasers let loose', () => {
    const { s, ship } = arena();
    s.combat.invulnerableUntil = Infinity;
    const b = foe({ kind: 'boss', x: 250, y: 0, nextShot: 0, pattern: 0, hp: 999 });
    s.combat.enemies.push(b);
    let now = 0;
    while (s.combat.bullets.length === 0 && now < 5000) now = run(s, ship, now, 1);
    expect(s.combat.bullets).toHaveLength(BOSS_FAN);
    s.combat.bullets.length = 0;
    while (s.combat.bullets.length === 0 && now < 10_000) now = run(s, ship, now, 1);
    expect(s.combat.bullets).toHaveLength(1);
    now = run(s, ship, now, 60);
    expect(s.combat.bullets).toHaveLength(BOSS_BURST);
    s.combat.bullets.length = 0;
    const count = () => s.combat.enemies.filter((e) => e.kind === 'chaser').length;
    while (count() === 0 && now < 20_000) now = run(s, ship, now, 1);
    expect(count()).toBe(BOSS_MINIONS);
    expect(s.combat.enemies.some((e) => e.kind === 'boss')).toBe(true);
  });

  it('is big: a missile that would miss a gunner hits it', () => {
    const { s, ship } = arena();
    const b = foe({ kind: 'boss', x: 100, y: 0, hp: 50 });
    const g = foe({ id: 2, x: 100, y: 200 });
    s.combat.enemies.push(b, g);
    s.missiles.push({ x: 100, y: 30, z: 0, vx: 0, vy: 0, vz: 0, life: 10, pierce: 0, damage: 1 });
    s.missiles.push({ x: 100, y: 230, z: 0, vx: 0, vy: 0, vz: 0, life: 10, pierce: 0, damage: 1 });
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(b.hp).toBe(49);
    expect(g.hp).toBe(ENEMIES.gunner.hp);
  });

  it('shot down: a blast, a flash, its pick-ups, and it counts', () => {
    const { s, ship } = arena();
    s.combat.enemies.push(foe({ kind: 'boss', x: 100, y: 0, hp: 1 }));
    s.missiles.push({ x: 100, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 10, pierce: 0, damage: 1 });
    stepCombat(s, 1, 100, P, ship, 1, WORDS);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.events).toContain('bossDown');
    expect(s.combat.bossKills).toBe(1);
    expect(s.combat.pickups).toHaveLength(BOSS_DROPS);
    expect(s.combat.flash?.color).toBe('#ffffff');
    expect(s.score).toBe(enemyPoints(1, 'boss'));
  });

  it('a bomb takes a heavy blow off it, not its end; a bomb on a weak one ends it', () => {
    const info = () => ({ degree: 0, world: { x: 0, y: 0, z: 0 } });
    const { s, ship } = arena();
    const b = foe({ kind: 'boss', x: 50, y: 0, hp: 20 });
    s.combat.enemies.push(b);
    dropBomb(s, 0, P, ship, 1, new Map(), info, () => 10, WORDS);
    expect(b.hp).toBe(20 - BOMB_BOSS_DAMAGE);
    expect(s.combat.enemies).toHaveLength(1);
    b.hp = 2;
    s.combat.bombs = 1;
    dropBomb(s, 1, P, ship, 1, new Map(), info, () => 10, WORDS);
    expect(s.combat.enemies).toHaveLength(0);
    expect(s.combat.bossKills).toBe(1);
  });

  it('a change of view brings the boss back as the boss, not as a regular enemy', () => {
    const { s } = arena();
    s.combat.bossCame = true;
    s.combat.enemies.push(foe({ kind: 'boss' }), foe({ id: 2 }));
    clearFlying(s.combat);
    expect(s.combat.toSpawn).toBe(1);
    expect(s.combat.bossCame).toBe(false);
  });

  it('draws its life across the top of the screen, with its name', () => {
    const { s } = arena();
    s.combat.enemies.push(foe({ kind: 'boss', hp: 10 }));
    const texts: string[] = [];
    const rects: number[][] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), strokeText: vi.fn(), fillText: (t: string) => { texts.push(t); },
      fillRect: (...r: number[]) => { rects.push(r); },
      fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic', lineWidth: 1, lineJoin: 'round',
    } as unknown as CanvasRenderingContext2D;
    drawCombat(ctx, s, P, 0, 800, 600, () => {}, 'JEFE');
    expect(texts).toContain(`JEFE · 10/${enemyHp(1, 'boss')}`);
    const w = Math.min(420, 400);
    expect(rects).toContainEqual([(800 - w) / 2, 88, (w * 10) / enemyHp(1, 'boss'), 8]);
  });
});

describe('arcadeCombat — each wave is quicker', () => {
  it('its pace rises wave after wave, capped', () => {
    expect(wavePace(1)).toBe(1);
    expect(wavePace(3)).toBeGreaterThan(wavePace(2));
    expect(wavePace(2)).toBeGreaterThan(wavePace(1));
    expect(wavePace(99)).toBe(1.6);
  });

  it('an enemy of a later wave covers more ground in the same time', () => {
    const travelled = (wave: number) => {
      const { s, ship } = arena();
      s.combat.wave = wave;
      s.combat.invulnerableUntil = Infinity;
      const e = foe({ x: 600, y: 0 });
      s.combat.enemies.push(e);
      run(s, ship, 0, 30);
      return 600 - e.x;
    };
    expect(travelled(8)).toBeGreaterThan(travelled(1) * 1.2);
  });
});
