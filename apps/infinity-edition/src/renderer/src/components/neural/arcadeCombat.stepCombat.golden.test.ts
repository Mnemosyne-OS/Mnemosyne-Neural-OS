// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * stepCombat, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds one round by hand (enemies, bullets, missiles, beams,
 * pick-ups and modules placed where they meet), then plays a scripted series
 * of steps, changing the clock, the camera or the state between them. After
 * every step the WHOLE arcade state is recorded, the generator's seed included:
 * the seed pins how many random draws were made and in which order, so moving
 * one draw before another changes the reference.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { stepCombat, createCombat, type CombatWords, type Bullet, type Pickup } from './arcadeCombat';
import type { Enemy, EnemyKind } from './arcadeEnemyKinds';
import type { DifficultyId } from './arcadeDifficulty';
import { createArcade, type ArcadeState, type Missile } from './arcadeGame';
import { createPilot, flatProjector, chaseProjector, type PilotState, type Projector } from './starPilot';
import type { Beam } from './arcadeLaser';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

const WORDS: CombatWords = {
  chain: 'CHAIN',
  pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' },
  wave: 'WAVE',
  addonLost: '-1 MOD',
  enraged: 'RAGE',
};
/** The older callers: no wave word, no module word. */
const BARE: CombatWords = { chain: 'CHAIN', pickup: WORDS.pickup };

const FLAT: Projector = flatProjector({ x: 400, y: 300, scale: 1 });
/** A projector that loses what is far below the ship (the chase camera's "behind"). */
const CLIPPED: Projector = (x, y, z = 0) => (z < -200 ? null : { sx: 400 + x, sy: 300 + y, k: 1.5, depth: z });

interface Ctx { s: ArcadeState; ship: PilotState }

function round(level: DifficultyId = 'easy', seed = 7): Ctx {
  const s = createArcade();
  s.level = level;
  s.combat = createCombat(seed, level);
  s.on = true;
  s.phase = 'playing';
  s.startedAt = 1;
  const ship = { ...createPilot(), active: true, heading: 0 };
  return { s, ship };
}

function enemy(id: number, kind: EnemyKind, x: number, y: number, extra: Partial<Enemy> = {}): Enemy {
  return {
    id, kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, hp: 3, nextShot: 1e9, chargeAt: 0, burstLeft: 0, burstAt: 0,
    orbit: 1, hitAt: -Infinity, ...extra,
  };
}
const bullet = (x: number, y: number, extra: Partial<Bullet> = {}): Bullet =>
  ({ x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 100, ...extra });
const missile = (x: number, y: number, extra: Partial<Missile> = {}): Missile =>
  ({ x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 30, pierce: 0, damage: 1, ...extra });
const pickup = (x: number, y: number, kind: Pickup['kind'], life = 300): Pickup => ({ x, y, z: 0, kind, life });
const beam = (x: number, y: number, extra: Partial<Beam> = {}): Beam =>
  ({ x, y, z: 0, dx: 1, dy: 0, dz: 0, len: 400, until: 1e9, tick: true, ...extra });

interface Step {
  now: number;
  dt?: number;
  unit?: number;
  words?: CombatWords;
  project?: (c: Ctx) => Projector;
  before?: (c: Ctx) => void;
}
interface Scenario { name: string; level?: DifficultyId; seed?: number; setup?: (c: Ctx) => void; steps: Step[] }

/** `n` steps 17 ms apart from `from`, sharing the same options. */
const frames = (from: number, n: number, opts: Omit<Step, 'now'> = {}): Step[] =>
  Array.from({ length: n }, (_, i) => ({ ...opts, now: from + i * 17 }));

const SCENARIOS: Scenario[] = [
  {
    name: 'not playing: what flies is cleared, effects still fade, an expired weapon drops',
    setup: ({ s }) => {
      s.phase = 'ready';
      const c = s.combat;
      c.enemies.push(enemy(1, 'gunner', 50, 0));
      c.bullets.push(bullet(10, 10));
      c.texts.push({ x: 0, y: 0, z: 0, text: 'a', color: '#fff', size: 12, life: 1.5, max: 40 });
      c.texts.push({ x: 0, y: 0, z: 0, text: 'b', color: '#fff', size: 12, life: 30, max: 40 });
      c.rings.push({ x: 0, y: 0, z: 0, radius: 20, color: '#fff', life: 0.5, max: 20 });
      c.weapon = 'spread';
      c.weaponUntil = 50;
      c.events.push('hurt');
    },
    steps: [{ now: 100 }, { now: 120, before: ({ s }) => { s.phase = 'over'; } }],
  },
  {
    name: 'waves: the clock starts, wave 1 comes in one by one, its boss, the bonus, wave 2 and its newcomer',
    setup: ({ s }) => { s.combat.invulnerableUntil = Infinity; },
    steps: [
      { now: 100 },
      { now: 900 },
      { now: 1400 },
      { now: 1500 },
      { now: 1900 },
      { now: 2400 },
      { now: 2900 },
      // The wave is shot down by hand: its boss comes in.
      { now: 3000, before: ({ s }) => { s.combat.enemies.length = 0; s.combat.toSpawn = 0; } },
      // The boss is down by hand: the bonus, then the break.
      { now: 3100, before: ({ s }) => { s.combat.enemies.length = 0; s.combat.bullets.length = 0; } },
      { now: 4000 },
      { now: 5400 },
      { now: 5500 },
      { now: 6000 },
    ],
  },
  {
    name: 'waves without the wave word, at the hard level',
    level: 'hard',
    seed: 99,
    setup: ({ s }) => { s.combat.invulnerableUntil = Infinity; s.combat.wave = 4; s.combat.startedAt = 1; s.combat.bossCame = true; },
    steps: [
      { now: 100, words: BARE },
      { now: 2400, words: BARE },
      { now: 2900, words: BARE },
      { now: 3400, words: BARE },
    ],
  },
  {
    name: 'the chase camera: arrivals and the boss within what it sees, high and low',
    seed: 3,
    setup: ({ s, ship }) => {
      s.camera = 'chase';
      ship.heading = 0.7;
      s.combat.invulnerableUntil = Infinity;
      s.combat.startedAt = 1;
      s.combat.wave = 2;
      s.combat.toSpawn = 3;
    },
    steps: [
      { now: 100, project: ({ ship }) => chaseProjector(ship, 800, 600) },
      { now: 600, project: ({ ship }) => chaseProjector(ship, 800, 600) },
      { now: 1100, project: ({ ship }) => chaseProjector(ship, 800, 600), before: ({ s }) => { s.combat.enemies.length = 0; s.combat.toSpawn = 0; } },
    ],
  },
  {
    name: 'every kind moves and fires: ring keepers, a leading chaser, a weaver, fans, bursts, a mine, a sniper',
    seed: 11,
    setup: ({ s, ship }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 3;
      c.toSpawn = 0;
      c.bossCame = true;
      c.invulnerableUntil = Infinity;
      ship.vx = 2;
      ship.vy = -1;
      c.enemies.push(
        enemy(1, 'gunner', 600, 0, { nextShot: 0 }),
        enemy(2, 'gunner', 100, 60, { nextShot: 0, orbit: -1 }),
        enemy(3, 'chaser', 300, 200),
        enemy(4, 'weaver', 150, -120, { nextShot: 0 }),
        enemy(5, 'tank', 200, 100, { nextShot: 0 }),
        enemy(6, 'splitter', -180, 90, { nextShot: 0 }),
        enemy(7, 'sniper', -300, -200, { nextShot: 0 }),
        enemy(8, 'layer', 120, 160, { nextShot: 0 }),
        enemy(9, 'gunner', 900, 0, { nextShot: 0 }),
      );
    },
    steps: frames(200, 40, { dt: 3 }),
  },
  {
    name: 'the warden and its satellites: one carried, one orphaned, a shot rings off the shield',
    seed: 5,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 3;
      c.bossCame = true;
      c.invulnerableUntil = Infinity;
      c.enemies.push(
        enemy(20, 'boss', 200, 0, { hp: 40, design: 'warden', summoned: true, pattern: 0, nextShot: 1e9 }),
        enemy(21, 'satellite', 280, 0, { parent: 20, pattern: 1 }),
        enemy(22, 'satellite', 100, 100, { parent: 99, pattern: 2 }),
      );
      s.missiles.push(missile(200, 0, { vx: 5 }));
    },
    steps: [
      { now: 300 },
      { now: 317 },
      {
        now: 334,
        before: ({ s }) => {
          s.combat.enemies = s.combat.enemies.filter((e) => e.kind !== 'satellite');
          s.missiles.push(missile(200, 0, { vx: 5, damage: 3 }));
        },
      },
    ],
  },
  {
    name: 'a chaser hits: a module goes, then a life, then the last life blows the ship up; one during the guard',
    seed: 13,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 1;
      c.bossCame = true;
      c.lives = 2;
      c.addons.push('drone');
      c.enemies.push(enemy(30, 'chaser', 5, 0), enemy(99, 'gunner', 900, 900));
    },
    steps: [
      { now: 500 },
      { now: 600, before: ({ s }) => { s.combat.enemies.push(enemy(31, 'chaser', 4, 2)); } },
      { now: 700, before: ({ s }) => { s.combat.enemies.push(enemy(32, 'chaser', -3, 1)); } },
      { now: 2300, before: ({ s }) => { s.combat.enemies.push(enemy(33, 'chaser', 2, -3)); } },
      {
        now: 2400,
        words: BARE,
        before: ({ s }) => {
          s.combat.lives = 3;
          s.combat.addons.push('orb');
          s.combat.invulnerableUntil = 0;
          s.combat.enemies.push(enemy(34, 'chaser', 2, 2));
        },
      },
    ],
  },
  {
    name: 'bullets: one runs out, an orb eats one, a mine and a shot hit, one flies on through the guard',
    seed: 17,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 1;
      c.bossCame = true;
      c.enemies.push(enemy(99, 'gunner', 900, 900));
      c.addons.push('orb');
      c.bullets.push(
        bullet(300, 300, { life: 1 }),
        bullet(46, 0),
        bullet(3, 3, { mine: true, life: 700 }),
        bullet(-200, -200, { vx: 1 }),
        bullet(0, 2, { vy: -1 }),
      );
    },
    steps: [
      { now: 0 },
      { now: 50, before: ({ s }) => { s.combat.bullets.push(bullet(1, 1)); } },
      { now: 2000, before: ({ s }) => { s.combat.bullets.push(bullet(0, 1)); s.combat.lives = 1; } },
      {
        now: 2100,
        project: () => CLIPPED,
        before: ({ s }) => { s.combat.bullets.push(bullet(0, 0, { z: -500 }), bullet(0, 0, { z: 40 })); },
      },
    ],
  },
  {
    name: 'homing pods fire at the nearest, homing missiles turn, a plain one does not',
    seed: 19,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 2;
      c.bossCame = true;
      c.invulnerableUntil = Infinity;
      c.addons.push('homing', 'drone', 'homing');
      c.enemies.push(enemy(40, 'gunner', 300, 50, { hp: 9 }), enemy(41, 'tank', -250, -40, { hp: 9 }));
      s.missiles.push(missile(0, 0, { homing: true, vx: 3, life: 80 }), missile(10, 10, { vx: 2, life: 80 }));
    },
    steps: [
      { now: 1000 },
      { now: 1017 },
      { now: 2000 },
      {
        now: 2017,
        before: ({ s }) => { s.combat.enemies.length = 0; s.combat.toSpawn = 5; s.combat.nextSpawnAt = 1e9; },
      },
    ],
  },
  {
    name: 'hits: a piercing shot, a beam that ticks, one that only shines, an orb, kills that split and drop',
    seed: 23,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 4;
      c.bossCame = true;
      c.invulnerableUntil = Infinity;
      c.addons.push('orb');
      c.enemies.push(
        enemy(50, 'gunner', 100, 0, { hp: 1 }),
        enemy(51, 'splitter', 160, 0, { hp: 1 }),
        enemy(52, 'tank', 400, 200, { hp: 5 }),
        enemy(53, 'gunner', 46, 0, { hp: 2 }),
        enemy(54, 'chaser', -400, 300, { hp: 1 }),
        enemy(55, 'gunner', 500, -300, { hp: 1 }),
      );
      s.missiles.push(
        missile(100, 0, { pierce: 1, damage: 1 }),
        missile(160, 0, { damage: 1 }),
        missile(-400, 300, { life: 0 }),
        missile(500, -300, { damage: 2 }),
      );
      s.beams.push(beam(0, 200), beam(0, 200, { tick: false }), beam(0, -500, { until: 10 }));
    },
    steps: [
      { now: 700 },
      { now: 717 },
      {
        now: 1100,
        before: ({ s }) => {
          s.combat.enemies.push(enemy(56, 'boss', 300, 300, { hp: 1, design: 'hydra', pattern: 0 }));
          s.missiles.push(missile(300, 300, { damage: 2 }));
        },
      },
      { now: 1200, unit: 0.5 },
    ],
  },
  {
    name: 'pick-ups: every kind taken, a module with the ship full, one pulled in, one that runs out',
    seed: 29,
    setup: ({ s }) => {
      const c = s.combat;
      c.startedAt = 1;
      c.wave = 1;
      c.bossCame = true;
      c.invulnerableUntil = Infinity;
      c.lives = 2;
      c.enemies.push(enemy(99, 'gunner', 900, 900));
      c.pickups.push(
        pickup(0, 0, 'spread'), pickup(2, 0, 'bomb'), pickup(0, 2, 'shield'), pickup(-2, 0, 'drone'),
        pickup(60, 0, 'rapid'), pickup(500, 500, 'laser', 0.5),
      );
    },
    steps: [
      { now: 100 },
      { now: 117 },
      {
        now: 134,
        before: ({ s }) => {
          s.combat.addons.push('orb', 'orb', 'homing');
          s.combat.pickups.push(pickup(0, 0, 'homing'), pickup(1, 1, 'laser'));
        },
      },
      { now: 25000 },
    ],
  },
];

function play(sc: Scenario): unknown {
  const ctx = round(sc.level, sc.seed);
  sc.setup?.(ctx);
  return sc.steps.map((st) => {
    st.before?.(ctx);
    const project = st.project ? st.project(ctx) : FLAT;
    stepCombat(ctx.s, st.dt ?? 1, st.now, project, ctx.ship, st.unit ?? 1, st.words ?? WORDS);
    return { now: st.now, state: compact(plain(ctx.s)) };
  });
}

/** Lists of things (enemies, bullets, particles…) as one line per thing: the reference stays readable in a diff. */
function compact(v: unknown): unknown {
  if (Array.isArray(v)) return v.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : x));
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compact(x)]));
}

const GOLDEN = join(__dirname, 'arcadeCombat.stepCombat.golden.json');

describe('stepCombat, pinned (golden)', () => {
  it('every scripted step leaves exactly the state it left before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
