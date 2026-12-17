// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeEnemyKinds — what each enemy IS: its kind, its spec at wave 1, how it
 * looks, the wave it first comes in, and how each wave makes it tougher.
 * Pure data and arithmetic (no state, no drawing): arcadeCombat moves and
 * fights them, arcadeCombatDraw paints them, arcadeBosses gives the boss its
 * designs.
 */
import type { ShipId } from './arcadeGame';
import type { BossDesign } from './arcadeBosses';

/**
 * The kinds, each with its own behaviour (each wave makes them tougher and
 * faster, and some waves bring a NEW one, KIND_FROM_WAVE, announced on screen):
 * - `chaser` dives at the ship and explodes on it (a hit, and it is gone);
 * - `gunner` circles the ship and fires bursts, lighting up just before;
 * - `weaver` (wave 2) zigzags in and fires single aimed shots;
 * - `tank` (wave 3) is slow and tough, fires a fan, and always drops a pick-up;
 * - `splitter` (wave 4) fires a small fan and, shot down, breaks into chasers;
 * - `sniper` (wave 5) keeps its distance, aims (a line shows where), then one fast shot;
 * - `layer` (wave 6) circles and leaves mines behind it;
 * - `satellite` only comes with the warden boss (arcadeBosses), and shields it;
 * - `boss` closes each wave (arcadeBosses: five of them, in turn).
 */
export type EnemyKind = 'chaser' | 'gunner' | 'weaver' | 'tank' | 'splitter' | 'sniper' | 'layer' | 'satellite' | 'boss';
/** The kinds a wave draws from (the satellite and the boss come otherwise). */
export type RegularKind = Exclude<EnemyKind, 'satellite' | 'boss'>;

/** An enemy on screen (see EnemyKind for the three kinds and the boss). */
export interface Enemy {
  id: number; kind: EnemyKind;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  hp: number;
  /** When it may start charging its next volley. */
  nextShot: number;
  /** When it started charging (0 = not charging): it glows, then fires. */
  chargeAt: number;
  /** Shots left in the current burst, and when the next one leaves. */
  burstLeft: number;
  burstAt: number;
  /** Which way it circles the ship (+1 / −1). */
  orbit: number;
  /** When a missile last hit it: it flashes white. */
  hitAt: number;
  /** The boss's next attack in its cycle (bossAttack), or a satellite's slot; absent for the others. */
  pattern?: number;
  /** Which boss (arcadeBosses); absent for the others. */
  design?: BossDesign;
  /** The boss is past half its life: its second phase. */
  enraged?: boolean;
  /** The warden has called its satellites. */
  summoned?: boolean;
  /** The boss a satellite turns around. */
  parent?: number;
  /** The spiral: until when it spins, and where its arms point. */
  spinUntil?: number;
  spinAngle?: number;
  /** The spiral: until when it dashes. */
  dashUntil?: number;
  /** The lancer: when it started aiming, where, and which way it sweeps. */
  beamAt?: number;
  beamAngle?: number;
  beamSweep?: number;
  /** When an orb last hurt it (arcadeAddons). */
  orbAt?: number;
}

/** What a kind of enemy is at wave 1: its toughness, worth, movement and volleys. */
export interface EnemySpec {
  /** Hit points and points at wave 1 (enemyHp / enemyPoints add to them each wave). */
  hp: number; points: number; drop: number;
  /** Screen px per frame at wave 1. */
  speed: number;
  /** The ring (screen px) it keeps around the ship; 0 = it rams. */
  ring: number;
  /** Charge time before a volley, and the pause after it (both shortened by the wave's pace). */
  chargeMs: number; restMs: number;
  /** Bullets per volley, and whether they leave together (a fan) or one after another (a burst). */
  volley: number; fan: boolean;
  bulletSpeed: number;
}

/** Each kind's spec (the boss attacks by its own cycle, bossAttack). */
export const ENEMIES: Readonly<Record<EnemyKind, EnemySpec>> = {
  chaser: { hp: 1, points: 150, drop: 0.25, speed: 3.8, ring: 0, chargeMs: 0, restMs: 0, volley: 0, fan: false, bulletSpeed: 0 },
  gunner: { hp: 2, points: 250, drop: 0.4, speed: 2.4, ring: 150, chargeMs: 450, restMs: 2200, volley: 3, fan: false, bulletSpeed: 5 },
  tank: { hp: 6, points: 600, drop: 1, speed: 1.3, ring: 230, chargeMs: 700, restMs: 3000, volley: 5, fan: true, bulletSpeed: 4 },
  weaver: { hp: 1, points: 200, drop: 0.3, speed: 3, ring: 190, chargeMs: 300, restMs: 1700, volley: 1, fan: false, bulletSpeed: 6 },
  splitter: { hp: 3, points: 400, drop: 0.5, speed: 1.8, ring: 210, chargeMs: 600, restMs: 2600, volley: 3, fan: true, bulletSpeed: 4.5 },
  sniper: { hp: 2, points: 450, drop: 0.5, speed: 2, ring: 380, chargeMs: 1200, restMs: 2400, volley: 1, fan: false, bulletSpeed: 11 },
  // A layer's volley is a mine left where it is, not a shot.
  layer: { hp: 3, points: 400, drop: 0.5, speed: 2.2, ring: 240, chargeMs: 200, restMs: 1400, volley: 1, fan: false, bulletSpeed: 0 },
  // A satellite is carried by its boss (satelliteAt): speed and ring play no part.
  satellite: { hp: 3, points: 300, drop: 0.3, speed: 0, ring: 80, chargeMs: 500, restMs: 1900, volley: 1, fan: false, bulletSpeed: 5 },
  // The boss attacks by its own cycle (bossAttack); volley / fan are its opening fan.
  // Its drop is 0 here: it leaves exactly BOSS_DROPS pick-ups (bossDown), not one more.
  boss: { hp: 24, points: 2500, drop: 0, speed: 1.1, ring: 260, chargeMs: 900, restMs: 1900, volley: 9, fan: true, bulletSpeed: 4 },
};
/** Each wave's boss has this many more hit points than the one before. */
export const BOSS_HP_PER_WAVE = 12;
/** Each wave's boss is worth this much more. */
export const BOSS_POINTS_PER_WAVE = 750;
/** Pick-ups a boss leaves behind. */
export const BOSS_DROPS = 3;
/** Hit points a bomb takes off a boss (it does not clear it in one go). */
export const BOMB_BOSS_DAMAGE = 6;
/** The first boss's attacks (the hydra; the others are arcadeBosses'). */
export const BOSS_ATTACKS = ['fan', 'burst', 'minions'] as const;
/** The boss is this many times the size of the others. */
export const BOSS_SCALE = 2.6;
/** Tanks join from this wave on. */
export const TANK_FROM_WAVE = 3;
/** The wave each kind first comes in (announced, and the first of that wave). */
export const KIND_FROM_WAVE: Readonly<Record<RegularKind, number>> = {
  chaser: 1, gunner: 1, weaver: 2, tank: TANK_FROM_WAVE, splitter: 4, sniper: 5, layer: 6,
};
/** How often each kind comes, once it has joined. */
export const KIND_WEIGHT: Readonly<Record<RegularKind, number>> = {
  chaser: 4, gunner: 3, weaver: 2, tank: 1.2, splitter: 1.2, sniper: 1, layer: 1,
};
/** Chasers a splitter breaks into. */
export const SPLIT_INTO = 3;
/** A mine lies this long (frames), and goes off within this of the ship (screen px). */
export const MINE_LIFE = 700;
export const MINE_RADIUS = 17;
/** How each kind looks: its hull and its colour (the boss's is its design's, BOSS_LOOK). */
export const ENEMY_LOOK: Readonly<Record<EnemyKind, { shape: ShipId; color: string; size: number }>> = {
  chaser: { shape: 'dart', color: '#ff9f43', size: 1 },
  gunner: { shape: 'hornet', color: '#ff4b4b', size: 1 },
  weaver: { shape: 'hornet', color: '#ffd54a', size: 0.85 },
  tank: { shape: 'saucer', color: '#b36bff', size: 1 },
  splitter: { shape: 'saucer', color: '#4fd1c5', size: 1.25 },
  sniper: { shape: 'dart', color: '#7cf5ff', size: 1.1 },
  layer: { shape: 'saucer', color: '#ff6bd6', size: 1 },
  satellite: { shape: 'dart', color: '#ffb347', size: 0.7 },
  boss: { shape: 'saucer', color: '#ff2d6f', size: 2.6 },
};
/** Time between two shots of a burst. */
export const BURST_GAP_MS = 110;
/** A white flash this long when an enemy is hit. */
export const HIT_FLASH_MS = 90;

/** Enemies in wave n: three, then two more each wave, up to 24. */
export function waveSize(n: number): number {
  return Math.min(24, 3 + 2 * Math.max(0, n - 1));
}
/** How many of them may be on screen at once in wave n. */
export function onScreenMax(n: number): number {
  return Math.min(10, 3 + n);
}
/** Hit points of an enemy of wave n: its kind's, plus one more every three waves. */
export function enemyHp(n: number, kind: EnemyKind = 'gunner'): number {
  if (kind === 'boss') return ENEMIES.boss.hp + BOSS_HP_PER_WAVE * Math.max(0, n - 1);
  return ENEMIES[kind].hp + Math.floor(Math.max(0, n - 1) / 3);
}
/** Speed and fire-rate factor of wave n: faster each wave, up to 1.6×. */
export function wavePace(n: number): number {
  return Math.min(1.6, 1 + 0.06 * Math.max(0, n - 1));
}
/** What an enemy of wave n is worth (before the combo): its kind's, plus 50 a wave. */
export function enemyPoints(n: number, kind: EnemyKind = 'gunner'): number {
  if (kind === 'boss') return ENEMIES.boss.points + BOSS_POINTS_PER_WAVE * Math.max(0, n - 1);
  return ENEMIES[kind].points + 50 * Math.max(0, n - 1);
}

/** The kind wave `wave` brings for the first time, or null. */
export function newKindAt(wave: number): RegularKind | null {
  if (wave <= 1) return null;
  return (Object.keys(KIND_FROM_WAVE) as RegularKind[]).find((k) => KIND_FROM_WAVE[k] === wave) ?? null;
}
