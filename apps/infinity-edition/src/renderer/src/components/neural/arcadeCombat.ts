// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeCombat — what fights back in the arcade: enemies that shoot at the
 * ship, lives, a bomb, pick-ups that change the weapon, and the effects that
 * make a streak feel like one (points where the hit was, chains, shock rings,
 * flashes).
 *
 * 🚨 Still fictional: enemies, bullets and pick-ups exist only on screen, and
 * a star a bomb clears is one more entry in the arcade's drawing filter.
 *
 * Positions are in the pilot's VIEW coordinates (with an altitude, used by the
 * third person only). Every distance is written in SCREEN pixels and turned
 * into view units with `unit` (view units per pixel), so the game plays the
 * same at every zoom. Collisions are decided on screen, where the human sees
 * them, with a depth tolerance under the chase camera so a bullet far behind
 * the ship on the same line of sight does not count.
 *
 * Randomness goes through the state's own seeded generator: the same seed
 * plays the same game (and a test can pin it).
 */
import type { ArcadeState } from './arcadeGame';
import type { PilotState, Projector } from './starPilot';
import { applySpineBonus, bonusOfColor, createTally, type SpineTally, type SpineWords } from './arcadeSpines';
import { PICKUP_COLOR, magnetize, sparkle } from './arcadePowerFx';
import {
  addAddon, addonPositions, loseAddon, nearest, steerHoming,
  ADDON_COLOR, ADDON_FULL_POINTS, ADDON_KINDS, HOMING_MS, ORB_RADIUS, ORB_TICK_MS, type AddonKind,
} from './arcadeAddons';
import {
  bossAttack, bossDesignFor, bossShielded, satelliteAt, stepBoss,
  BOSS_LOOK, type BossKit,
} from './arcadeBosses';
import { beamOnScreen, underBeam, LASER_TICK_DAMAGE } from './arcadeLaser';
import { DIFFICULTIES, type DifficultyId, type DifficultySpec } from './arcadeDifficulty';
import {
  BOMB_BOSS_DAMAGE, BOSS_DROPS, BOSS_SCALE, BURST_GAP_MS, ENEMIES, ENEMY_LOOK, KIND_FROM_WAVE, KIND_WEIGHT, MINE_LIFE, MINE_RADIUS, SPLIT_INTO, enemyHp, enemyPoints, newKindAt, onScreenMax, wavePace, waveSize, type Enemy, type EnemyKind, type EnemySpec, type RegularKind,
} from './arcadeEnemyKinds';
import {
  MAX_BOMBS, MAX_LIVES, SHIP_RADIUS, WEAPON_MS, popText, rand, ring,
  type FloatText, type Ring, type WeaponId,
} from './arcadeCombatCore';

// The kinds, the drawing and the core pieces live in their own files; this one
// keeps their old address so no importer had to move.
export * from './arcadeEnemyKinds';
export { drawCombat } from './arcadeCombatDraw';
export { BOSS_FAN, BOSS_BURST, BOSS_MINIONS } from './arcadeBosses';
export {
  MAX_BOMBS, MAX_LIVES, SHIP_RADIUS, WEAPON_MS, popText, rand, ring,
  type FloatText, type Ring, type WeaponId,
};

/** What a pick-up is (arcadePowerFx gives each its colour and letter). */
export type PickupKind = 'spread' | 'rapid' | 'laser' | 'bomb' | 'shield' | AddonKind;
export const PICKUP_KINDS: ReadonlyArray<PickupKind> = ['spread', 'rapid', 'laser', 'bomb', 'shield', ...ADDON_KINDS];

export interface Bullet {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number;
  /** A mine: it does not move, and goes off within MINE_RADIUS. */
  mine?: boolean;
}
export interface Pickup { x: number; y: number; z: number; kind: PickupKind; life: number }
export type CombatEvent = 'enemyShot' | 'enemyDown' | 'hurt' | 'pickup' | 'bomb' | 'chain' | 'wave' | 'shipDown' | 'boss' | 'bossDown';

/** Everything that fights back in a round: lives, bombs, weapon, enemies, bullets, pick-ups, effects, waves. */
export interface CombatState {
  lives: number;
  bombs: number;
  weapon: WeaponId;
  weaponUntil: number;
  invulnerableUntil: number;
  enemies: Enemy[];
  bullets: Bullet[];
  pickups: Pickup[];
  texts: FloatText[];
  rings: Ring[];
  flash: { color: string; at: number } | null;
  /** Until when the violet shield holds (its bubble; the protection itself is `invulnerableUntil`). */
  shieldUntil: number;
  /** When the recent kills happened, for chains. */
  chain: number[];
  nextSpawnAt: number;
  startedAt: number;
  seed: number;
  nextEnemyId: number;
  /** What happened this frame (the hook plays the sounds). */
  events: CombatEvent[];
  /** The wave being fought (0 before the first). */
  wave: number;
  /** Enemies of this wave still to come in. */
  toSpawn: number;
  /** When the next wave comes in, once this one is cleared (0 = not cleared yet). */
  nextWaveAt: number;
  /** When the current wave was announced, for the banner. */
  waveAt: number;
  /** Enemies shot down this round (stars are the rest of `kills`). */
  enemyKills: number;
  /** Missiles fired, and the times one hit something: the accuracy. */
  shots: number;
  hits: number;
  maxCombo: number;
  /** When the ship blew up (0 = still flying). */
  shipDownAt: number;
  /** What the stars' colours have added up to (arcadeSpines). */
  tally: SpineTally;
  /** The longest chain of the round, for the end-of-round bonuses. */
  bestChain: number;
  /** This wave's boss has come in (reset when the next wave starts). */
  bossCame: boolean;
  /** When the boss came in, for its banner (0 = none this round). */
  bossAt: number;
  /** Bosses shot down this round. */
  bossKills: number;
  /** The modules flying with the ship, oldest first (arcadeAddons). */
  addons: AddonKind[];
  /** When the homing pods fire next. */
  homingAt: number;
  /** The kind this wave brought for the first time, and when (its banner); null = none. */
  newKind: RegularKind | null;
  newKindAt: number;
  /** The next arrival is this kind (the newcomer comes first); null = drawn. */
  forceKind: RegularKind | null;
  /** The difficulty this round is played at (arcadeDifficulty), chosen before the coin. */
  level: DifficultyId;
  /** The hull points this round started with: the life gauge's full length. */
  startLives: number;
  /** When the ship last lost hull, for the gauge's flash (0 = never this round). */
  hurtAt: number;
  /** When the weapon in hand last changed, for its banner (0 = never this round). */
  weaponSince: number;
}

/** Hits closer together than this grow the combo, up to MAX_COMBO. */
export const COMBO_MS = 1200;
export const MAX_COMBO = 8;
/** Hull points at the easiest level (each level sets its own, arcadeDifficulty). */
export const START_LIVES = DIFFICULTIES.easy.lives;
export const START_BOMBS = 1;
/** Invulnerable this long after a hit (and it blinks). */
export const HURT_GUARD_MS = 1500;
/** Between two enemies of the same wave coming in. */
export const SPAWN_GAP_MS = 450;
/** The pause after a wave is cleared, before the next one comes in. */
export const WAVE_BREAK_MS = 2200;
/** How long the first wave waits after the first shot. */
export const FIRST_WAVE_MS = 1200;
export const ENEMY_HP = 2;
export const ENEMY_POINTS = 250;
/** Clearing wave n pays n × this. */
export const WAVE_BONUS = 500;

/** Which kind comes in next: drawn by KIND_WEIGHT among the kinds wave `wave` has unlocked (KIND_FROM_WAVE). */
export function pickKind(c: CombatState, wave: number): RegularKind {
  const pool = (Object.keys(KIND_WEIGHT) as RegularKind[]).filter((k) => wave >= KIND_FROM_WAVE[k]);
  const total = pool.reduce((t, k) => t + KIND_WEIGHT[k], 0);
  let r = rand(c) * total;
  for (const k of pool) {
    r -= KIND_WEIGHT[k];
    if (r < 0) return k;
  }
  return pool[pool.length - 1] ?? 'chaser';
}

/** A new enemy of `kind`, of the current wave, at (x, y, z). */
export function makeEnemy(c: CombatState, kind: EnemyKind, x: number, y: number, z: number, now: number, pace = 1): Enemy {
  return {
    id: c.nextEnemyId++, kind, x, y, z, vx: 0, vy: 0, vz: 0, hp: levelHp(c, kind),
    nextShot: now + (900 + rand(c) * 1200) / pace, chargeAt: 0, burstLeft: 0, burstAt: 0,
    orbit: rand(c) < 0.5 ? -1 : 1, hitAt: -Infinity,
    ...(kind === 'boss' ? { pattern: 0, design: bossDesignFor(c.wave) } : {}),
  };
}

/** Screen px: an enemy is hit within this of a missile (the ship's own radius is SHIP_RADIUS). */
export const ENEMY_RADIUS = 16;
export const PICKUP_RADIUS = 26;
/** Screen px around the ship that a bomb clears. */
export const BOMB_RADIUS = 240;
export const CHAIN_MS = 1500;
export const CHAIN_STEP = 5;
export const STAR_DROP = 0.05;
export const ENEMY_DROP = 0.45;
/** Under the chase camera two things collide only this close in depth too (view units). */
export const DEPTH_TOLERANCE = 14;

/** The level's numbers for this round's fight. */
export function difficultyOf(c: CombatState): DifficultySpec {
  return DIFFICULTIES[c.level] ?? DIFFICULTIES.easy;
}

/** An enemy's hit points at this wave AND this level. */
export function levelHp(c: CombatState, kind: EnemyKind): number {
  const d = difficultyOf(c);
  const base = enemyHp(Math.max(1, c.wave), kind);
  if (kind === 'boss') return Math.round(base * d.bossHp);
  // A satellite is its boss's shield: it stays one shot, whatever the level.
  return kind === 'satellite' ? base : base + d.hpBonus;
}

/** The wave's pace times the level's. */
export function levelPace(c: CombatState): number {
  return wavePace(c.wave) * difficultyOf(c).pace;
}

/** A round's fight before its first shot, with the generator seeded by `seed`, at `level`. */
export function createCombat(seed = 1, level: DifficultyId = 'easy'): CombatState {
  const lives = (DIFFICULTIES[level] ?? DIFFICULTIES.easy).lives;
  return {
    lives, bombs: START_BOMBS, weapon: 'base', weaponUntil: 0, invulnerableUntil: 0,
    enemies: [], bullets: [], pickups: [], texts: [], rings: [], flash: null, chain: [],
    nextSpawnAt: 0, startedAt: 0, seed: seed >>> 0 || 1, nextEnemyId: 1, events: [],
    wave: 0, toSpawn: 0, nextWaveAt: 0, waveAt: 0, enemyKills: 0, shots: 0, hits: 0, maxCombo: 1, shipDownAt: 0,
    tally: createTally(), bestChain: 0, shieldUntil: 0, bossCame: false, bossAt: 0, bossKills: 0,
    addons: [], homingAt: 0, newKind: null, newKindAt: 0, forceKind: null,
    level, startLives: lives, hurtAt: 0, weaponSince: 0,
  };
}

/** A new round's fight: full lives, one bomb, the ship's own gun, nothing on screen. */
export function resetCombat(c: CombatState, level: DifficultyId = c.level): void {
  const seed = c.seed;
  Object.assign(c, createCombat(seed, level));
}

/**
 * Clears what flies (enemies, bullets, pick-ups): a change of view moves the
 * coordinates under them. The enemies that were on screen come back in the
 * same wave, so a change of view neither skips a wave nor clears one.
 */
export function clearFlying(c: CombatState): void {
  // The boss is not one of the wave's regular enemies: if it was on screen, it comes back as the boss.
  const boss = c.enemies.some((e) => e.kind === 'boss');
  if (boss) c.bossCame = false;
  // Satellites come back with their boss, not as the wave's.
  c.toSpawn += c.enemies.filter((e) => e.kind !== 'boss' && e.kind !== 'satellite').length;
  c.enemies.length = 0;
  c.bullets.length = 0;
  c.pickups.length = 0;
  c.texts.length = 0;
  c.rings.length = 0;
}

/** The weapon in the ship's hands at `now` (a pick-up runs out). */
export function weaponAt(c: CombatState, now: number): WeaponId {
  return c.weapon !== 'base' && now >= c.weaponUntil ? 'base' : c.weapon;
}

/** Chains: every CHAIN_STEP kills within CHAIN_MS of each other pays a bonus and says so. */
function countChain(s: ArcadeState, c: CombatState, x: number, y: number, z: number, now: number, labels: { chain: string }): void {
  c.chain = c.chain.filter((t) => now - t < CHAIN_MS);
  c.chain.push(now);
  c.bestChain = Math.max(c.bestChain, c.chain.length);
  if (c.chain.length >= CHAIN_STEP && c.chain.length % CHAIN_STEP === 0) {
    const bonus = 100 * c.chain.length;
    s.score += bonus;
    c.events.push('chain');
    popText(c, x, y, z, `${labels.chain} ×${c.chain.length} +${bonus}`, '#ffd54a', 18);
    ring(c, x, y, z, 160, '#ffd54a', 40);
  }
}

/**
 * Something was shot down: the combo, the points where it happened, the chain,
 * and maybe a pick-up. `points` is before the combo. Used for stars AND enemies.
 */
export function registerKill(
  s: ArcadeState, now: number, at: { x: number; y: number; z: number },
  points: number, dropChance: number, labels: { chain: string },
): number {
  const c = s.combat;
  s.combo = now - s.lastKillAt < COMBO_MS ? Math.min(s.combo + 1, MAX_COMBO) : 1;
  c.maxCombo = Math.max(c.maxCombo, s.combo);
  s.lastKillAt = now;
  s.kills++;
  const gained = points * s.combo;
  s.score += gained;
  popText(c, at.x, at.y, at.z, s.combo > 1 ? `+${gained} ×${s.combo}` : `+${gained}`, s.combo >= 4 ? '#ffd54a' : '#ffffff', s.combo >= 4 ? 15 : 12);
  countChain(s, c, at.x, at.y, at.z, now, labels);
  if (rand(c) < Math.min(1, dropChance * difficultyOf(c).drops)) {
    const kind = PICKUP_KINDS[Math.floor(rand(c) * PICKUP_KINDS.length)] ?? 'bomb';
    c.pickups.push({ ...at, kind, life: 600 });
  }
  return gained;
}

/** Where `p` and the ship are on screen, and whether they are close enough there (and in depth). */
function touches(
  project: Projector, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, radius: number,
): boolean {
  const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
  if (!pa || !pb) return false;
  if (Math.abs(pa.depth - pb.depth) > DEPTH_TOLERANCE) return false;
  const dx = pa.sx - pb.sx, dy = pa.sy - pb.sy;
  const r = radius * Math.max(1, Math.min(pa.k, 3));
  return dx * dx + dy * dy <= r * r;
}

/** The words the fight pops on screen (translated by the hook). */
export interface CombatWords {
  chain: string;
  pickup: Record<PickupKind, string>;
  /** « WAVE »: the clearing bonus says which wave it paid for. */
  wave?: string;
  /** What pops when a star's colour pays out (arcadeSpines). */
  spine?: SpineWords;
  /** « -1 MODULE »: a hit took a module instead of a life. */
  addonLost?: string;
  /** What a boss shouts at half its life. */
  enraged?: string;
}

/**
 * The ship is hit (a bullet, a chaser, a mine, a beam): the last module taken
 * goes if there is one, a life otherwise; a red flash, a short guard; the last
 * life blows it up.
 */
function hurt(s: ArcadeState, ship: PilotState, unit: number, now: number, words?: CombatWords): void {
  const c = s.combat;
  c.invulnerableUntil = now + HURT_GUARD_MS;
  c.flash = { color: '#ff3b3b', at: now };
  c.events.push('hurt');
  const lost = loseAddon(c.addons);
  if (lost) {
    popText(c, ship.x, ship.y, ship.z, words?.addonLost ?? '-1 MODULE', ADDON_COLOR[lost], 15);
    ring(c, ship.x, ship.y, ship.z, 50 * unit, ADDON_COLOR[lost], 20);
    return;
  }
  c.lives = Math.max(0, c.lives - 1);
  c.hurtAt = now;
  if (c.lives === 0) {
    shipExplodes(s, ship, unit, now);
    return;
  }
  popText(c, ship.x, ship.y, ship.z, '-1 ♥', '#ff6b6b', 16);
}

/** A bullet from `e` toward the ship, turned by `spread` radians. */
function shoot(c: CombatState, e: Enemy, ship: PilotState, base: number, spread: number): void {
  const speed = base * difficultyOf(c).bullet;
  const dx = ship.x - e.x, dy = ship.y - e.y, dz = ship.z - e.z;
  const flat = Math.hypot(dx, dy) || 1;
  const a = Math.atan2(dy, dx) + spread;
  const pitch = Math.atan2(dz, flat);
  c.bullets.push({
    x: e.x, y: e.y, z: e.z,
    vx: Math.cos(a) * Math.cos(pitch) * speed, vy: Math.sin(a) * Math.cos(pitch) * speed, vz: Math.sin(pitch) * speed,
    life: 150,
  });
}

/**
 * One frame of the fight while a round is playing: enemies arrive in WAVES
 * (each bigger, tougher and faster than the last; the next comes a short pause
 * after this one is cleared, and clearing one pays a bonus), close in, circle
 * and shoot; bullets that reach the ship cost
 * a life (then a short guard); missiles bring enemies down; the ship collects
 * the pick-ups it flies through; effects fade.
 */
export function stepCombat(
  s: ArcadeState, dt: number, now: number, project: Projector, ship: PilotState, unit: number, words: CombatWords,
): void {
  const c = s.combat;
  c.events.length = 0;
  c.texts = fade(c.texts, dt);
  c.rings = fade(c.rings, dt);
  if (c.weapon !== 'base' && now >= c.weaponUntil) c.weapon = 'base';
  if (s.phase !== 'playing') {
    c.enemies.length = 0;
    c.bullets.length = 0;
    return;
  }
  if (c.startedAt === 0) {
    c.startedAt = now;
    c.nextWaveAt = now + FIRST_WAVE_MS;
  }

  // Waves: once the last enemy of one is down, its BOSS comes in; once the
  // boss is down too, a bonus, a pause, then the next wave.
  bossComesIn(s, ship, unit, now);
  turnWave(s, ship, now, words);
  const pace = levelPace(c);

  // Arrivals: the wave comes in one enemy at a time, a few on screen at once.
  arriveOne(s, ship, unit, now, pace);

  // Enemies, each by its kind: a chaser dives and explodes on the ship; the
  // others keep a ring, circle, and charge (they glow) before each volley.
  const kit = combatKit(s, ship, project, unit, now, pace, dt, words);
  stepEnemies(kit, words);

  // The modules flying with the ship this frame (arcadeAddons).
  const modules = addonPositions(c.addons, ship, now, unit);
  const orbs = modules.filter((m) => m.kind === 'orb');

  // Bullets: a hit costs a module or a life, then a short guard.
  stepBullets(kit, orbs, words);

  // Homing pods: a missile at the nearest enemy every HOMING_MS; homing
  // missiles turn toward the nearest one while they fly.
  fireHoming(kit, modules);

  // The laser's beams that tick this frame (arcadeLaser), on screen.
  const tickSegs = tickingBeams(s, project, now);

  // Missiles against enemies (stars are arcadeGame's). A hit flashes the
  // enemy white and knocks it back along the missile's path.
  hitEnemies(kit, tickSegs, orbs, words);

  // Pick-ups: flown through = taken.
  takePickups(kit, words);
}

/** Effects age by `dt`; the ones whose life runs out go. */
function fade<T extends { life: number }>(list: T[], dt: number): T[] {
  return list.filter((e) => (e.life -= dt) > 0);
}

/** The wave's last enemy is down: its boss comes in, ahead of the ship under the chase camera. */
function bossComesIn(s: ArcadeState, ship: PilotState, unit: number, now: number): void {
  const c = s.combat;
  if (c.toSpawn === 0 && c.enemies.length === 0 && c.wave > 0 && !c.bossCame && c.nextWaveAt === 0) {
    const chase = s.camera === 'chase';
    const a = chase ? ship.heading + (rand(c) - 0.5) * 0.8 : rand(c) * Math.PI * 2;
    const d = 420 * unit;
    c.enemies.push(makeEnemy(c, 'boss', ship.x + Math.cos(a) * d, ship.y + Math.sin(a) * d, ship.z, now, levelPace(c)));
    c.bossCame = true;
    c.bossAt = now;
    c.events.push('boss');
  }
}

/** Nothing left of the wave: its bonus and the break, then, once the break is over, the next wave. */
function turnWave(s: ArcadeState, ship: PilotState, now: number, words: CombatWords): void {
  const c = s.combat;
  if (c.toSpawn === 0 && c.enemies.length === 0) {
    if (c.nextWaveAt === 0) {
      const bonus = WAVE_BONUS * c.wave;
      s.score += bonus;
      c.events.push('wave');
      popText(c, ship.x, ship.y, ship.z, `${words.wave ?? 'WAVE'} ${c.wave} +${bonus}`, '#7cf5c8', 18);
      c.nextWaveAt = now + WAVE_BREAK_MS;
    } else if (now >= c.nextWaveAt) {
      c.wave++;
      c.toSpawn = waveSize(c.wave) + difficultyOf(c).extraSize;
      c.bossCame = false;
      // A kind this wave brings for the first time: announced, and first in.
      c.newKind = newKindAt(c.wave);
      c.newKindAt = c.newKind ? now : 0;
      c.forceKind = c.newKind;
      c.nextWaveAt = 0;
      c.waveAt = now;
      c.nextSpawnAt = now;
    }
  }
}

/** The next enemy of the wave comes in, when it is due and there is room on screen. */
function arriveOne(s: ArcadeState, ship: PilotState, unit: number, now: number, pace: number): void {
  const c = s.combat;
  if (c.toSpawn > 0 && now >= c.nextSpawnAt && c.enemies.length < onScreenMax(c.wave) + difficultyOf(c).extraOnScreen) {
    // From every side on the flat map (field report: "the enemies all come from
    // one direction"); under the chase camera, within what it can see (nothing
    // behind), high and low.
    const chase = s.camera === 'chase';
    const a = chase ? ship.heading + (rand(c) - 0.5) * 2.6 : rand(c) * Math.PI * 2;
    const d = (380 + rand(c) * 120) * unit;
    const kind = c.forceKind ?? pickKind(c, c.wave);
    c.forceKind = null;
    c.enemies.push(makeEnemy(c, kind, ship.x + Math.cos(a) * d, ship.y + Math.sin(a) * d,
      ship.z + (chase ? (rand(c) - 0.5) * 140 : 0), now, pace));
    c.toSpawn--;
    c.nextSpawnAt = now + SPAWN_GAP_MS;
  }
}

/** What one frame of the fight shares with its steps (the boss's kit, which the bosses read too). */
function combatKit(
  s: ArcadeState, ship: PilotState, project: Projector, unit: number, now: number, pace: number, dt: number,
  words: CombatWords,
): BossKit {
  const c = s.combat;
  return {
    s, c, ship, project, unit, now, pace, dt,
    spawn: (kind, x, y, z) => makeEnemy(c, kind, x, y, z, now, pace),
    hit: () => { if (now >= c.invulnerableUntil) hurt(s, ship, unit, now, words); },
  };
}

/** Every enemy moves and fires; the ones gone this frame (a crashed chaser, an orphaned satellite) leave. */
function stepEnemies(k: BossKit, words: CombatWords): void {
  const c = k.c;
  const coming: Enemy[] = [];
  const before = c.enemies;
  c.enemies = [];
  for (const e of before) {
    if (stepEnemy(k, e, before, words)) coming.push(e);
  }
  // What the boss let loose this frame joins the fight (bossAttack pushed it onto c.enemies).
  c.enemies = coming.concat(c.enemies);
}

/** One enemy's frame: it moves, a chaser may crash into the ship, the others charge and fire. False = it is gone. */
function stepEnemy(k: BossKit, e: Enemy, before: Enemy[], words: CombatWords): boolean {
  const { s, c, ship, project, unit, now, pace } = k;
  const spec = ENEMIES[e.kind];
  const dx = ship.x - e.x, dy = ship.y - e.y, dz = ship.z - e.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const speed = spec.speed * unit * pace;
  let moved = false;
  if (e.kind === 'satellite') {
    if (!carrySatellite(k, e, before)) return false;
    moved = true;
  } else if (e.kind === 'boss') {
    moved = stepBoss(k, e, levelHp(c, 'boss'), words);
  }
  if (!moved) steerEnemy(k, e, spec, { dx, dy, dz, dist, speed });

  // A chaser that reaches the ship explodes on it (nothing during the guard, and gone either way).
  if (spec.ring === 0 && touches(project, e, ship, SHIP_RADIUS + 8)) {
    if (now >= c.invulnerableUntil) hurt(s, ship, unit, now, words);
    c.events.push('enemyDown');
    ring(c, e.x, e.y, e.z, 60, '#ff9f43');
    return false;
  }

  // Charge (it glows), then the volley: a fan at once, or a burst one by one.
  if (spec.volley > 0 && dist < 560 * unit) chargeAndFire(k, e, spec);
  return true;
}

/** A satellite flies where its boss carries it. False = its boss is gone, and so is it. */
function carrySatellite(k: BossKit, e: Enemy, before: Enemy[]): boolean {
  const { c, unit, now, dt } = k;
  // Carried by its boss; gone with it.
  const parent = before.find((p) => p.id === e.parent && p.hp > 0);
  if (!parent) {
    ring(c, e.x, e.y, e.z, 40 * unit, ENEMY_LOOK.satellite.color, 18);
    return false;
  }
  const at = satelliteAt(parent, e.pattern ?? 0, now, unit);
  e.vx = (at.x - e.x) / Math.max(dt, 1e-6);
  e.vy = (at.y - e.y) / Math.max(dt, 1e-6);
  e.x = at.x;
  e.y = at.y;
  e.z = at.z;
  return true;
}

/** Toward the ship (a chaser leading it), or round it once on its ring; a weaver zigzags across its path. */
function steerEnemy(
  k: BossKit, e: Enemy, spec: EnemySpec, g: { dx: number; dy: number; dz: number; dist: number; speed: number },
): void {
  const { c, ship, unit, now, dt } = k;
  const { dx, dy, dz, dist, speed } = g;
  let tx: number, ty: number;
  if (spec.ring === 0) {
    // A chaser leads its target a little: it dives where the ship is going.
    const lx = dx + ship.vx * 20, ly = dy + ship.vy * 20;
    const l = Math.hypot(lx, ly) || 1;
    tx = lx / l;
    ty = ly / l;
  } else if (dist > spec.ring * unit) {
    tx = dx / dist;
    ty = dy / dist;
  } else {
    // Circles the ship, now and then changing its mind.
    if (rand(c) < 0.004 * dt) e.orbit = -e.orbit;
    tx = (-dy / dist) * e.orbit;
    ty = (dx / dist) * e.orbit;
  }
  const steer = spec.ring === 0 ? 0.06 : 0.08;
  e.vx += (tx * speed - e.vx) * steer * dt;
  e.vy += (ty * speed - e.vy) * steer * dt;
  e.vz += ((dz / dist) * speed - e.vz) * steer * dt;
  e.x += e.vx * dt;
  e.y += e.vy * dt;
  e.z += e.vz * dt;
  // A weaver zigzags across its path.
  if (e.kind === 'weaver') {
    const w = Math.sin(now * 0.006 + e.id) * speed * 1.1;
    e.x += -ty * w * dt;
    e.y += tx * w * dt;
  }
}

/** The charge, then what it lets loose: the boss's attack, a mine, a fan, or a burst shot by shot. */
function chargeAndFire(k: BossKit, e: Enemy, spec: EnemySpec): void {
  const { c, ship, unit, now, pace } = k;
  if (e.chargeAt === 0 && e.burstLeft === 0 && now >= e.nextShot) e.chargeAt = now;
  if (e.chargeAt !== 0 && now - e.chargeAt >= spec.chargeMs / pace) {
    e.chargeAt = 0;
    if (e.kind === 'boss') {
      bossAttack(k, e);
    } else if (e.kind === 'layer') {
      // A mine where it is.
      c.bullets.push({ x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, life: MINE_LIFE, mine: true });
      e.nextShot = now + (spec.restMs + rand(c) * 600) / pace;
    } else if (spec.fan) {
      for (let i = 0; i < spec.volley; i++) shoot(c, e, ship, spec.bulletSpeed * unit, (i - (spec.volley - 1) / 2) * 0.22);
      c.events.push('enemyShot');
      e.nextShot = now + (spec.restMs + rand(c) * 800) / pace;
    } else {
      e.burstLeft = spec.volley;
      e.burstAt = now;
    }
  }
  if (e.burstLeft > 0 && now >= e.burstAt) {
    shoot(c, e, ship, spec.bulletSpeed * unit, 0);
    c.events.push('enemyShot');
    e.burstLeft--;
    e.burstAt = now + BURST_GAP_MS;
    if (e.burstLeft === 0) e.nextShot = now + (spec.restMs + (e.kind === 'boss' ? 0 : rand(c) * 1000)) / pace;
  }
}

/** Bullets fly; an orb eats the ones it touches, and one that reaches the ship hurts it (outside the guard). */
function stepBullets(k: BossKit, orbs: ReadonlyArray<{ x: number; y: number; z: number }>, words: CombatWords): void {
  const { s, c, ship, project, unit, now, dt } = k;
  const flying: Bullet[] = [];
  for (const b of c.bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.life -= dt;
    if (b.life <= 0) continue;
    // An orb eats the bullets (and the mines) it touches.
    if (orbs.some((o) => touches(project, b, o, ORB_RADIUS))) {
      sparkle(s.particles, b.x, b.y, b.z, ADDON_COLOR.orb, unit, 5);
      continue;
    }
    if (now >= c.invulnerableUntil && touches(project, b, ship, b.mine ? MINE_RADIUS : SHIP_RADIUS)) {
      if (b.mine) ring(c, b.x, b.y, b.z, 60 * unit, ENEMY_LOOK.layer.color, 22);
      hurt(s, ship, unit, now, words);
      continue;
    }
    flying.push(b);
  }
  c.bullets = flying;
}

/** The homing pods fire when they are due, and every homing missile turns toward the nearest enemy. */
function fireHoming(k: BossKit, modules: ReturnType<typeof addonPositions>): void {
  const { s, c, unit, now, dt } = k;
  const pods = modules.filter((m) => m.kind === 'homing');
  if (pods.length > 0 && c.enemies.length > 0 && now >= c.homingAt) {
    for (const p of pods) {
      const t = nearest(c.enemies, p);
      if (!t) break;
      const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) || 1;
      const v = HOMING_SPEED * unit;
      s.missiles.push({
        x: p.x, y: p.y, z: p.z, vx: ((t.x - p.x) / d) * v, vy: ((t.y - p.y) / d) * v, vz: ((t.z - p.z) / d) * v,
        life: HOMING_LIFE, pierce: 0, damage: 1, color: ADDON_COLOR.homing, homing: true,
      });
      c.shots++;
    }
    c.homingAt = now + HOMING_MS;
  }
  for (const m of s.missiles) {
    if (!m.homing) continue;
    const t = nearest(c.enemies, m);
    if (t) steerHoming(m, t, dt);
  }
}

/** A beam on screen: its two ends. */
type BeamSegment = NonNullable<ReturnType<typeof beamOnScreen>>;

/** The beams that tick this frame, on screen (a beam behind the camera has none). */
function tickingBeams(s: ArcadeState, project: Projector, now: number): BeamSegment[] {
  return s.beams
    .filter((b) => b.tick && b.until > now)
    .map((b) => beamOnScreen(project, b))
    .filter((seg): seg is NonNullable<typeof seg> => seg !== null);
}

/**
 * Missiles, beams and orbs against every enemy; the ones brought down are
 * killed (a splitter's pieces join), spent missiles and beams go.
 */
function hitEnemies(
  k: BossKit, tickSegs: BeamSegment[], orbs: ReadonlyArray<{ x: number; y: number; z: number }>, words: CombatWords,
): void {
  const { s, c, unit, now } = k;
  const alive: Enemy[] = [];
  const spawned: Enemy[] = [];
  for (const e of c.enemies) {
    const radius = ENEMY_RADIUS * (e.kind === 'boss' ? BOSS_SCALE : e.kind === 'tank' ? 1.5 : ENEMY_LOOK[e.kind].size);
    // The warden cannot be hurt while a satellite lives: a shot just rings off it.
    const shielded = bossShielded(c, e);
    missileHits(k, e, radius, shielded);
    if (!shielded && e.hp > 0) beamAndOrbHits(k, e, radius, tickSegs, orbs);
    if (e.hp > 0) { alive.push(e); continue; }
    spawned.push(...killEnemy(s, e, now, unit, words));
  }
  c.enemies = alive.concat(spawned);
  s.missiles = s.missiles.filter((m) => m.life > 0);
  // A beam hits once per reload: the next tick is fire()'s to give.
  for (const b of s.beams) b.tick = false;
  s.beams = s.beams.filter((b) => b.until > now);
}

/** Every live missile that touches `e`: a ring off the shield, or a hit that knocks it back. */
function missileHits(k: BossKit, e: Enemy, radius: number, shielded: boolean): void {
  const { s, c, project, unit, now } = k;
  for (const m of s.missiles) {
    if (m.life <= 0 || e.hp <= 0) continue;
    if (!touches(project, m, e, radius)) continue;
    if (shielded) {
      m.life = 0;
      ring(c, e.x, e.y, e.z, 26 * unit, BOSS_LOOK.warden.color, 12);
      continue;
    }
    e.hp -= m.damage;
    e.hitAt = now;
    e.vx += m.vx * 0.25;
    e.vy += m.vy * 0.25;
    e.vz += m.vz * 0.25;
    c.hits++;
    if (m.pierce > 0) m.pierce--;
    else m.life = 0;
  }
}

/** The ticking beams over `e`, then an orb's touch. */
function beamAndOrbHits(
  k: BossKit, e: Enemy, radius: number, tickSegs: BeamSegment[], orbs: ReadonlyArray<{ x: number; y: number; z: number }>,
): void {
  const { c, project, now } = k;
  // Under a beam that ticks: it loses LASER_TICK_DAMAGE per beam.
  const pe = tickSegs.length > 0 ? project(e.x, e.y, e.z) : null;
  if (pe) {
    for (const seg of tickSegs) {
      if (!underBeam(seg, pe.sx, pe.sy, radius * 0.6)) continue;
      e.hp -= LASER_TICK_DAMAGE;
      e.hitAt = now;
      c.hits++;
    }
  }
  // Touched by an orb: one point, at most every ORB_TICK_MS.
  if (e.hp > 0 && now - (e.orbAt ?? -Infinity) >= ORB_TICK_MS && orbs.some((o) => touches(project, o, e, ORB_RADIUS + radius * 0.5))) {
    e.hp -= 1;
    e.orbAt = now;
    e.hitAt = now;
  }
}

/** The pick-ups age and are pulled in close to the ship; the ones it flies through are taken. */
function takePickups(k: BossKit, words: CombatWords): void {
  const { s, c, ship, project, unit, now, dt } = k;
  const lying: Pickup[] = [];
  const shipAt = project(ship.x, ship.y, ship.z);
  for (const p of c.pickups) {
    p.life -= dt;
    if (p.life <= 0) continue;
    // Close to the ship, it is pulled in (arcadePowerFx).
    magnetize(p, ship, project(p.x, p.y, p.z), shipAt, dt);
    if (!touches(project, p, ship, PICKUP_RADIUS)) { lying.push(p); continue; }
    const took = applyPickup(s, p.kind, now);
    c.events.push('pickup');
    if (!took) popText(c, p.x, p.y + 6, p.z, `+${ADDON_FULL_POINTS}`, '#ffd54a', 13);
    popText(c, p.x, p.y, p.z, words.pickup[p.kind], '#7cf5c8', 15);
    sparkle(s.particles, p.x, p.y, p.z, PICKUP_COLOR[p.kind], unit);
  }
  c.pickups = lying;
}

/** Speed (screen px per frame) and life (frames) of a homing pod's missile. */
export const HOMING_SPEED = 13;
export const HOMING_LIFE = 110;

/**
 * An enemy is down: its points (the combo, the chain, maybe a pick-up), a ring
 * of its colour, and what it leaves: a boss its drops, a splitter SPLIT_INTO
 * chasers. Returns the enemies it let loose (the caller decides whether they come in).
 */
function killEnemy(s: ArcadeState, e: Enemy, now: number, unit: number, words: CombatWords): Enemy[] {
  const c = s.combat;
  e.hp = 0;
  c.events.push('enemyDown');
  c.enemyKills++;
  registerKill(s, now, e, enemyPoints(c.wave, e.kind), ENEMIES[e.kind].drop, words);
  if (e.kind === 'boss') {
    bossDown(s, e, unit, now);
    return [];
  }
  ring(c, e.x, e.y, e.z, e.kind === 'tank' ? 130 : 70, ENEMY_LOOK[e.kind].color);
  if (e.kind !== 'splitter') return [];
  const out: Enemy[] = [];
  for (let i = 0; i < SPLIT_INTO; i++) {
    const a = (i / SPLIT_INTO) * Math.PI * 2 + rand(c);
    out.push(makeEnemy(c, 'chaser', e.x + Math.cos(a) * 24 * unit, e.y + Math.sin(a) * 24 * unit, e.z, now, levelPace(c)));
  }
  return out;
}

/** A boss is down: three rings, a white flash, and BOSS_DROPS pick-ups around it (the first a module). */
function bossDown(s: ArcadeState, e: Enemy, unit: number, now: number): void {
  const c = s.combat;
  c.bossKills++;
  c.events.push('bossDown');
  c.flash = { color: '#ffffff', at: now };
  ring(c, e.x, e.y, e.z, 120 * unit, '#ffffff', 30);
  ring(c, e.x, e.y, e.z, 220 * unit, '#ff2d6f', 44);
  ring(c, e.x, e.y, e.z, 320 * unit, '#ffd54a', 58);
  for (let i = 0; i < BOSS_DROPS; i++) {
    const a = (i / BOSS_DROPS) * Math.PI * 2;
    const kind = i === 0
      ? (ADDON_KINDS[Math.floor(rand(c) * ADDON_KINDS.length)] ?? 'drone')
      : (PICKUP_KINDS[Math.floor(rand(c) * PICKUP_KINDS.length)] ?? 'bomb');
    c.pickups.push({ x: e.x + Math.cos(a) * 40 * unit, y: e.y + Math.sin(a) * 40 * unit, z: e.z, kind, life: 900 });
  }
}

/** Sparks thrown by the ship blowing up. */
export const SHIP_DEBRIS = 64;
const DEBRIS_COLORS = ['#ffffff', '#ffd54a', '#ff9f43', '#ff4b4b'];

/**
 * The last life is gone: the ship blows up where it was. A white flash, three
 * shock rings one after the other, and debris in four fire colours thrown in
 * every direction (tilted, so it reads as a blast in the third person too).
 * The frame stops drawing the ship from here (`shipDown`).
 */
export function shipExplodes(s: ArcadeState, ship: PilotState, unit: number, now: number): void {
  const c = s.combat;
  c.shipDownAt = now;
  c.events.push('shipDown');
  c.flash = { color: '#ffffff', at: now };
  ring(c, ship.x, ship.y, ship.z, 90 * unit, '#ffffff', 26);
  ring(c, ship.x, ship.y, ship.z, 170 * unit, '#ffd54a', 40);
  ring(c, ship.x, ship.y, ship.z, 260 * unit, '#ff4b4b', 56);
  for (let i = 0; i < SHIP_DEBRIS; i++) {
    const a = rand(c) * Math.PI * 2;
    const v = (1.5 + rand(c) * 6) * unit;
    const max = 40 + Math.floor(rand(c) * 50);
    s.particles.push({
      x: ship.x, y: ship.y, z: ship.z,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: (rand(c) - 0.5) * v,
      life: max, max, color: DEBRIS_COLORS[i % DEBRIS_COLORS.length] ?? '#ffffff',
    });
  }
}

/** The ship was blown up this round, and is not to be drawn. */
export function shipDown(s: ArcadeState): boolean {
  return s.combat.shipDownAt > 0 && s.combat.lives <= 0;
}

/**
 * What a pick-up does. Returns false only for a module taken with the ship
 * already full: it pays ADDON_FULL_POINTS instead.
 */
export function applyPickup(s: ArcadeState, kind: PickupKind, now: number): boolean {
  const c = s.combat;
  if (kind === 'spread' || kind === 'rapid' || kind === 'laser') {
    c.weapon = kind;
    c.weaponUntil = now + WEAPON_MS;
    c.weaponSince = now;
  } else if (kind === 'bomb') c.bombs = Math.min(MAX_BOMBS, c.bombs + 1);
  else if (kind === 'shield') c.lives = Math.min(MAX_LIVES, c.lives + 1);
  else if (!addAddon(c.addons, kind)) {
    s.score += ADDON_FULL_POINTS;
    return false;
  }
  return true;
}

/**
 * B: the bomb. Every star and every enemy within BOMB_RADIUS of the ship on
 * screen goes down at once (each scored, the combo climbing), with a white
 * flash and a shock ring. Returns the stars it cleared (none when there is no
 * bomb left, or no round being played).
 */
export function dropBomb(
  s: ArcadeState, now: number, project: Projector, ship: PilotState, unit: number,
  targets: ReadonlyMap<number, { sx: number; sy: number }>,
  info: (id: number) => { degree: number; world: { x: number; y: number; z: number }; color?: string },
  pointsFor: (degree: number) => number, words: CombatWords,
): number[] {
  const c = s.combat;
  if (c.bombs <= 0 || s.phase !== 'playing') return [];
  const at = project(ship.x, ship.y, ship.z);
  if (!at) return [];
  c.bombs--;
  c.events.push('bomb');
  c.flash = { color: '#ffffff', at: now };
  ring(c, ship.x, ship.y, ship.z, BOMB_RADIUS * unit, '#ffffff', 36);
  const r2 = BOMB_RADIUS * BOMB_RADIUS;
  const cleared: number[] = [];
  for (const [id, t] of targets) {
    if (s.destroyed.has(id)) continue;
    const dx = t.sx - at.sx, dy = t.sy - at.sy;
    if (dx * dx + dy * dy > r2) continue;
    const i = info(id);
    s.destroyed.add(id);
    cleared.push(id);
    const gained = registerKill(s, now, i.world, pointsFor(i.degree), 0, words);
    // A bombed star pays its colour like a shot one (arcadeSpines).
    if (words.spine && i.color) applySpineBonus(s, bonusOfColor(i.color), gained, now, i.world, words.spine, unit);
  }
  const alive: Enemy[] = [];
  for (const e of c.enemies) {
    const pe = project(e.x, e.y, e.z);
    const hit = pe !== null && (pe.sx - at.sx) ** 2 + (pe.sy - at.sy) ** 2 <= r2;
    if (!hit) { alive.push(e); continue; }
    // A boss takes a heavy blow, not its end (none while the warden is shielded).
    if (e.kind === 'boss') {
      if (!bossShielded(c, e)) e.hp -= BOMB_BOSS_DAMAGE;
      e.hitAt = now;
      if (e.hp > 0) { alive.push(e); continue; }
    }
    // A bombed splitter does not split: the blast takes it whole, pieces included.
    killEnemy(s, e, now, unit, words);
  }
  c.enemies = alive;
  // The bullets in the air go with the blast.
  c.bullets.length = 0;
  return cleared;
}
