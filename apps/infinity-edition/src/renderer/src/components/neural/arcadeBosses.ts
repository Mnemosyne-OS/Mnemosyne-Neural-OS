// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeBosses — five bosses, one per wave in turn (field report: "que les boss
 * soient créatifs"). Each has its own look, its own attacks, and a SECOND PHASE
 * once it is down to half its life (faster, meaner, and it says so):
 *
 *   hydra   → a wide fan, an aimed burst, then chasers let loose
 *             (phase 2: a wider fan, three chasers);
 *   spiral  → spins out a spiral of bullets, then dashes at the ship
 *             (phase 2: three arms instead of two);
 *   warden  → hides behind four satellites that circle it and shoot: while one
 *             is alive the core cannot be hurt (a bubble says so); a ring of
 *             bullets, an aimed burst (phase 2: the satellites come back);
 *   hive    → lets weavers out, throws a nova of bullets, and after each attack
 *             BLINKS to the other side of the ship (phase 2: splitters, a
 *             thicker nova);
 *   lancer  → aims a beam (a thin line shows where, and follows the ship),
 *             then fires it, sweeping (phase 2: two beams, in a V).
 *
 * After the fifth, the cycle starts again, each one tougher (enemyHp).
 *
 * The regular flow (arrival, charge before each attack, the life bar, the
 * drops) stays arcadeCombat's; this file decides WHAT an attack is, what a
 * boss does between two of them, and how it looks.
 */
import type { ShipId } from './arcadeGame';
import type { PilotState, Projector } from './starPilot';
import type { ArcadeState } from './arcadeGame';
import type { CombatState, Enemy } from './arcadeCombat';
import { ENEMIES } from './arcadeEnemyKinds';
import { SHIP_RADIUS, rand, ring, popText } from './arcadeCombatCore';
import { beamOnScreen, drawBeam, underBeam, type Beam } from './arcadeLaser';

/** The five bosses, in the order the waves bring them. */
export type BossDesign = 'hydra' | 'spiral' | 'warden' | 'hive' | 'lancer';
export const BOSS_DESIGNS: ReadonlyArray<BossDesign> = ['hydra', 'spiral', 'warden', 'hive', 'lancer'];

/** Each boss's attacks, in turn. */
export const BOSS_CYCLE: Readonly<Record<BossDesign, ReadonlyArray<string>>> = {
  hydra: ['fan', 'burst', 'minions'],
  spiral: ['spin', 'dash'],
  warden: ['ring', 'burst'],
  hive: ['brood', 'nova'],
  lancer: ['beam', 'burst'],
};

/** How each boss looks: its hull and its colour. */
export const BOSS_LOOK: Readonly<Record<BossDesign, { shape: ShipId; color: string }>> = {
  hydra: { shape: 'saucer', color: '#ff2d6f' },
  spiral: { shape: 'hornet', color: '#ffd600' },
  warden: { shape: 'saucer', color: '#4fc3f7' },
  hive: { shape: 'hornet', color: '#b36bff' },
  lancer: { shape: 'dart', color: '#ff5252' },
};

export const BOSS_FAN = 9;
export const BOSS_FAN_ENRAGED = 13;
export const BOSS_BURST = 6;
export const BOSS_MINIONS = 2;
export const BOSS_MINIONS_ENRAGED = 3;
/** Spiral: how long it spins, how often an arm fires, how far the spiral turns between two. */
export const SPIN_MS = 2200;
export const SPIN_GAP_MS = 90;
export const SPIN_STEP = 0.33;
/** Spiral: how long a dash lasts, and how much faster than it flies. */
export const DASH_MS = 700;
export const DASH_SPEED = 8;
/** Warden: its satellites, how far they turn around it (screen px), and its ring of bullets. */
export const WARDEN_SATELLITES = 4;
export const SATELLITE_PX = 82;
export const WARDEN_RING = 12;
export const WARDEN_RING_ENRAGED = 18;
/** Hive: what it lets out, and its nova. */
export const HIVE_BROOD = 3;
export const HIVE_NOVA = 16;
export const HIVE_NOVA_ENRAGED = 24;
/** Lancer: the aim (a line), the beam, its reach (screen px) and how far it sweeps (radians). */
export const LANCER_AIM_MS = 950;
export const LANCER_FIRE_MS = 900;
export const LANCER_BEAM_PX = 720;
export const LANCER_SWEEP = 0.7;
export const LANCER_V = 0.28;

/** Which boss wave `n` brings. */
export function bossDesignFor(wave: number): BossDesign {
  return BOSS_DESIGNS[(Math.max(1, wave) - 1) % BOSS_DESIGNS.length] ?? 'hydra';
}

/** What a boss needs from the fight to act this frame. */
export interface BossKit {
  s: ArcadeState;
  c: CombatState;
  ship: PilotState;
  project: Projector;
  unit: number;
  now: number;
  pace: number;
  /** Frames since the last step (60 fps = 1). */
  dt: number;
  /** A new enemy of this wave at (x, y, z) (arcadeCombat's makeEnemy, handed in so this file does not import it). */
  spawn: (kind: Enemy['kind'], x: number, y: number, z: number) => Enemy;
  /** The ship is hit (the caller skips it during the guard). */
  hit: () => void;
}

/** A bullet from `e` at `angle` (radians, on the map), aimed at the ship's height. */
function shootAt(c: CombatState, e: Enemy, ship: PilotState, angle: number, speed: number): void {
  const flat = Math.hypot(ship.x - e.x, ship.y - e.y) || 1;
  const pitch = Math.atan2(ship.z - e.z, flat);
  c.bullets.push({
    x: e.x, y: e.y, z: e.z,
    vx: Math.cos(angle) * Math.cos(pitch) * speed, vy: Math.sin(angle) * Math.cos(pitch) * speed,
    vz: Math.sin(pitch) * speed, life: 150,
  });
}

const aim = (e: Enemy, ship: PilotState) => Math.atan2(ship.y - e.y, ship.x - e.x);

/** `n` bullets all around `e`, the first one at the ship. */
function radial(k: BossKit, e: Enemy, n: number, speed: number): void {
  const a0 = aim(e, k.ship);
  for (let i = 0; i < n; i++) shootAt(k.c, e, k.ship, a0 + (i / n) * Math.PI * 2, speed);
  k.c.events.push('enemyShot');
}

/** `n` enemies of `kind` let loose around `e`. */
function letLoose(k: BossKit, e: Enemy, kind: Enemy['kind'], n: number): void {
  for (let i = 0; i < n; i++) {
    const a = rand(k.c) * Math.PI * 2;
    k.c.enemies.push(k.spawn(kind, e.x + Math.cos(a) * 36 * k.unit, e.y + Math.sin(a) * 36 * k.unit, e.z));
  }
}

/** The warden's satellites, turning around it; they must all go before it can be hurt. */
export function summonSatellites(k: BossKit, e: Enemy): void {
  for (let i = 0; i < WARDEN_SATELLITES; i++) {
    const sat = k.spawn('satellite', e.x, e.y, e.z);
    sat.parent = e.id;
    sat.pattern = i;
    k.c.enemies.push(sat);
  }
  ring(k.c, e.x, e.y, e.z, 90 * k.unit, BOSS_LOOK.warden.color, 30);
}

/** A boss that cannot be hurt right now: the warden while one of its satellites is alive. */
export function bossShielded(c: CombatState, e: Enemy): boolean {
  return e.kind === 'boss' && e.design === 'warden' && c.enemies.some((x) => x.kind === 'satellite' && x.parent === e.id && x.hp > 0);
}

/** Where a satellite of `parent` flies this frame. */
export function satelliteAt(parent: Enemy, slot: number, now: number, unit: number): { x: number; y: number; z: number } {
  const a = now * 0.0013 + (slot / WARDEN_SATELLITES) * Math.PI * 2;
  return { x: parent.x + Math.cos(a) * SATELLITE_PX * unit, y: parent.y + Math.sin(a) * SATELLITE_PX * unit, z: parent.z };
}

/**
 * The boss's charge is over: its next attack, by its design's cycle. Returns
 * nothing; what it fires goes into the fight (bullets, enemies, its own state).
 */
export function bossAttack(k: BossKit, e: Enemy): void {
  const design = e.design ?? 'hydra';
  const cycle = BOSS_CYCLE[design];
  const attack = cycle[(e.pattern ?? 0) % cycle.length];
  e.pattern = (e.pattern ?? 0) + 1;
  const spec = ENEMIES.boss;
  const speed = spec.bulletSpeed * k.unit;
  const rest = spec.restMs / k.pace;
  const enraged = e.enraged === true;
  const { c, ship, now } = k;
  switch (attack) {
    case 'fan': {
      const n = enraged ? BOSS_FAN_ENRAGED : BOSS_FAN;
      const a0 = aim(e, ship);
      for (let i = 0; i < n; i++) shootAt(c, e, ship, a0 + (i - (n - 1) / 2) * 0.18, speed);
      c.events.push('enemyShot');
      e.nextShot = now + rest;
      break;
    }
    case 'burst':
      e.burstLeft = BOSS_BURST;
      e.burstAt = now;
      break;
    case 'minions':
      letLoose(k, e, 'chaser', enraged ? BOSS_MINIONS_ENRAGED : BOSS_MINIONS);
      e.nextShot = now + rest;
      break;
    case 'spin':
      e.spinUntil = now + SPIN_MS;
      e.spinAngle = aim(e, ship);
      e.burstAt = now;
      e.nextShot = now + SPIN_MS + rest;
      break;
    case 'dash': {
      const d = Math.hypot(ship.x - e.x, ship.y - e.y, ship.z - e.z) || 1;
      const v = spec.speed * DASH_SPEED * k.unit * k.pace;
      e.vx = ((ship.x - e.x) / d) * v;
      e.vy = ((ship.y - e.y) / d) * v;
      e.vz = ((ship.z - e.z) / d) * v;
      e.dashUntil = now + DASH_MS;
      e.nextShot = now + DASH_MS + rest;
      ring(c, e.x, e.y, e.z, 70 * k.unit, BOSS_LOOK.spiral.color, 20);
      break;
    }
    case 'ring':
      radial(k, e, enraged ? WARDEN_RING_ENRAGED : WARDEN_RING, speed);
      e.nextShot = now + rest;
      break;
    case 'brood':
      letLoose(k, e, enraged ? 'splitter' : 'weaver', HIVE_BROOD);
      e.nextShot = now + rest;
      blink(k, e);
      break;
    case 'nova':
      radial(k, e, enraged ? HIVE_NOVA_ENRAGED : HIVE_NOVA, speed);
      e.nextShot = now + rest;
      blink(k, e);
      break;
    case 'beam': {
      e.beamAt = now;
      e.beamAngle = aim(e, ship);
      e.beamSweep = rand(c) < 0.5 ? -1 : 1;
      e.nextShot = now + (LANCER_AIM_MS + LANCER_FIRE_MS) / k.pace + rest;
      break;
    }
    default:
      e.nextShot = now + rest;
  }
}

/** The hive jumps to the other side of the ship (a ring where it left, one where it lands). */
function blink(k: BossKit, e: Enemy): void {
  ring(k.c, e.x, e.y, e.z, 60 * k.unit, BOSS_LOOK.hive.color, 22);
  e.x = k.ship.x - (e.x - k.ship.x);
  e.y = k.ship.y - (e.y - k.ship.y);
  e.vx = 0;
  e.vy = 0;
  ring(k.c, e.x, e.y, e.z, 60 * k.unit, BOSS_LOOK.hive.color, 22);
}

/** The lancer's beams at `now`: while it aims (`firing` false) and while it fires. */
export function lancerBeams(e: Enemy, now: number, pace: number, unit: number): { beams: Beam[]; firing: boolean; aimT: number } | null {
  if (e.design !== 'lancer' || e.beamAt === undefined || e.beamAngle === undefined) return null;
  const aimMs = LANCER_AIM_MS / pace, fireMs = LANCER_FIRE_MS / pace;
  const t = now - e.beamAt;
  if (t < 0 || t >= aimMs + fireMs) return null;
  const firing = t >= aimMs;
  const sweep = firing ? ((t - aimMs) / fireMs - 0.5) * LANCER_SWEEP * (e.beamSweep ?? 1) : 0;
  const base = e.beamAngle;
  const angles = e.enraged ? [-LANCER_V, LANCER_V] : [0];
  const beams = angles.map((off) => {
    const a = base + sweep + off;
    return { x: e.x, y: e.y, z: e.z, dx: Math.cos(a), dy: Math.sin(a), dz: 0, len: LANCER_BEAM_PX * unit, until: now + 1, tick: firing };
  });
  return { beams, firing, aimT: firing ? 1 : t / aimMs };
}

/**
 * What a boss does between two attacks, every frame: spin out its spiral, keep
 * its dash, aim or fire its beam, turn enraged at half life. Returns true when
 * it moved itself this frame (the regular steering is skipped).
 */
export function stepBoss(k: BossKit, e: Enemy, full: number, words: { enraged?: string }): boolean {
  const { c, ship, now, unit } = k;
  // First frame: the warden calls its satellites.
  if (e.design === 'warden' && !e.summoned) {
    e.summoned = true;
    summonSatellites(k, e);
  }
  // Half its life gone: the second phase, once.
  if (!e.enraged && e.hp <= full / 2) {
    e.enraged = true;
    c.flash = { color: BOSS_LOOK[e.design ?? 'hydra'].color, at: now };
    ring(c, e.x, e.y, e.z, 150 * unit, '#ffffff', 34);
    popText(c, e.x, e.y, e.z, words.enraged ?? '!!', '#ffffff', 20);
    if (e.design === 'warden') summonSatellites(k, e);
  }
  // Spiral: arms of bullets, the spiral turning between two.
  if (e.spinUntil !== undefined && now < e.spinUntil && now >= e.burstAt) {
    const arms = e.enraged ? 3 : 2;
    const a0 = e.spinAngle ?? 0;
    for (let i = 0; i < arms; i++) shootAt(c, e, ship, a0 + (i / arms) * Math.PI * 2, ENEMIES.boss.bulletSpeed * 0.9 * unit);
    e.spinAngle = a0 + SPIN_STEP;
    e.burstAt = now + SPIN_GAP_MS;
    c.events.push('enemyShot');
  }
  // The lancer's beam hits the ship while it fires.
  const lb = lancerBeams(e, now, k.pace, unit);
  if (lb?.firing) {
    const at = k.project(ship.x, ship.y, ship.z);
    for (const b of lb.beams) {
      const seg = beamOnScreen(k.project, b);
      if (seg && at && underBeam(seg, at.sx, at.sy, SHIP_RADIUS)) { k.hit(); break; }
    }
  }
  // While aiming, the lancer's line follows the ship, slowly.
  if (lb && !lb.firing && e.beamAngle !== undefined) {
    const want = aim(e, ship);
    let d = want - e.beamAngle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    e.beamAngle += d * 0.05;
  }
  // A dash keeps its speed, and the lancer stands still while it aims and fires.
  if (e.dashUntil !== undefined && now < e.dashUntil) {
    e.x += e.vx * k.dt;
    e.y += e.vy * k.dt;
    e.z += e.vz * k.dt;
    return true;
  }
  if (lb) {
    e.vx *= 0.8;
    e.vy *= 0.8;
    e.vz *= 0.8;
    return true;
  }
  return false;
}

/**
 * What a boss shows beyond its hull: the warden's bubble while it cannot be
 * hurt, the lancer's aim line and beam, the spiral's halo while it spins.
 */
export function drawBossExtras(
  ctx: CanvasRenderingContext2D, c: CombatState, e: Enemy, project: Projector, now: number, pace: number, unit: number,
): void {
  const at = project(e.x, e.y, e.z);
  if (!at) return;
  const k = Math.min(2.5, Math.max(0.6, at.k));
  ctx.save();
  if (bossShielded(c, e)) {
    ctx.globalAlpha = 0.35 + 0.15 * Math.sin(now * 0.01);
    ctx.strokeStyle = BOSS_LOOK.warden.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(at.sx, at.sy, 52 * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (e.spinUntil !== undefined && now < e.spinUntil) {
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = BOSS_LOOK.spiral.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const a = e.spinAngle ?? 0;
    ctx.arc(at.sx, at.sy, 44 * k, a, a + Math.PI * 1.2);
    ctx.stroke();
  }
  const lb = lancerBeams(e, now, pace, unit);
  if (lb) {
    for (const b of lb.beams) {
      const seg = beamOnScreen(project, b);
      if (!seg) continue;
      if (lb.firing) {
        drawBeam(ctx, seg, BOSS_LOOK.lancer.color, now);
      } else {
        // The aim: a thin line that brightens as the shot comes.
        ctx.globalAlpha = 0.25 + 0.6 * lb.aimT;
        ctx.strokeStyle = BOSS_LOOK.lancer.color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(seg.ax, seg.ay);
        ctx.lineTo(seg.bx, seg.by);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  ctx.restore();
}
