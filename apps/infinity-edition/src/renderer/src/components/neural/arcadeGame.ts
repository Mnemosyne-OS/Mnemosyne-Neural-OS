// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeGame — the constellation's arcade mode: shoot the stars, for fun.
 *
 * 🚨 The destruction is FICTIONAL. A star that is hit only stops being drawn,
 * for the length of the arcade session: nothing is deleted, nothing is written,
 * and leaving the mode brings every star back. The mode says so on screen.
 *
 * A round starts with the first shot and has NO clock: enemies come in waves
 * (arcadeCombat) and the round lasts until the last life goes, or nothing is
 * left to shoot. Each hit scores `pointsFor(degree)` — a hub is worth more —
 * times the combo, which grows while hits come less than COMBO_MS apart, and
 * the star's colour adds its bonus or malus (arcadeSpines). The best score is
 * kept PER SHIP (the choice changes the game, so one record for all three
 * would favour one).
 *
 * Everything here is pure and lives in VIEW coordinates, like the pilot
 * (starPilot): screen = camera offset + view × scale.
 */
import { WEAPON_COLOR } from './arcadePowerFx';
import type { PilotState, Projector, ViewMode } from './starPilot';
import { DIFFICULTIES, DEFAULT_DIFFICULTY, type DifficultyId } from './arcadeDifficulty';
import {
  computeTally, levelTallyLine, qualifies, createEntry, tallyDoneAt, drawEndScreen,
  type EndState, type EndLabels, type ScoreEntry,
} from './arcadeScores';
import {
  createCombat, resetCombat, registerKill, weaponAt, STAR_DROP, COMBO_MS, ENEMY_LOOK, MAX_LIVES, WEAPON_MS,
  type CombatState, type WeaponId, type PickupKind, type RegularKind,
} from './arcadeCombat';
import { createPalette, type ArcadePalette } from './arcadeColours';
import { addonPositions, ADDON_COLOR } from './arcadeAddons';
import { BEAM_HOLD_MS, BEAM_PX, beamOnScreen, drawBeam, underBeam, type Beam } from './arcadeLaser';
import type { BossDesign } from './arcadeBosses';
import {
  applySpineBonus, bonusOfColor, progressOf, BONUS_COLOR, SPINE_BONUSES, LIFE_EVERY, BOMB_EVERY, WEAPON_POINTS,
  type SpineBonus, type SpineWords,
} from './arcadeSpines';

export { COMBO_MS, MAX_COMBO } from './arcadeCombat';

/** The three ships the arcade offers (SHIPS says how each plays). */
export type ShipId = 'dart' | 'saucer' | 'hornet';
export const SHIP_IDS: ReadonlyArray<ShipId> = ['dart', 'saucer', 'hornet'];

/** How a ship plays: speed, rate of fire, spread and missile speed. */
export interface ShipSpec {
  /** Multiplies the pilot's top speed. */
  speed: number;
  /** Time between two shots while Space is held. */
  fireMs: number;
  /** Missiles per shot, fanned out around the heading. */
  spread: number;
  /** Missile speed, in screen px per 60 Hz frame. */
  missileSpeed: number;
}

export const SHIPS: Readonly<Record<ShipId, ShipSpec>> = {
  dart: { speed: 1, fireMs: 170, spread: 1, missileSpeed: 18 },
  saucer: { speed: 0.8, fireMs: 320, spread: 3, missileSpeed: 14 },
  hornet: { speed: 1.4, fireMs: 110, spread: 1, missileSpeed: 22 },
};

/** A missile hits a star within this many screen px. */
export const HIT_RADIUS = 10;
/** Frames a missile flies before it fades. */
export const MISSILE_LIFE = 50;
/** Angle between two missiles of a spread shot. */
export const SPREAD_ANGLE = 0.2;
/** After a round ends, a shot restarts only once this has passed (a held key must not skip the result). */
export const RESTART_GUARD_MS = 1500;

/** A shot in flight, in the pilot's view coordinates. */
export interface Missile {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number;
  /** Targets it can still go through after this one (the laser). */
  pierce: number;
  /** Hit points it takes off an enemy. */
  damage: number;
  /** Its colour: the weapon's that fired it (arcadePowerFx); absent = the ship's own gun. */
  color?: string;
  /** Fired by a homing pod: it turns toward the nearest enemy (arcadeAddons). */
  homing?: boolean;
}

/** What the weapon in hand changes about a shot (arcadeCombat pick-ups). */
export const WEAPONS: Readonly<Record<Exclude<WeaponId, 'base'>, {
  fireFactor: number; spread: number | null; speedFactor: number; pierce: number; damage: number;
}>> = {
  spread: { fireFactor: 1, spread: 5, speedFactor: 1, pierce: 0, damage: 1 },
  rapid: { fireFactor: 0.35, spread: null, speedFactor: 1.1, pierce: 0, damage: 1 },
  // The laser is a beam (arcadeLaser): only its reload counts, it fires no missile.
  laser: { fireFactor: 0.8, spread: null, speedFactor: 1, pierce: 0, damage: 1 },
};
/** The fan of the spread weapon is tighter than the saucer's. */
export const WIDE_SPREAD_ANGLE = 0.16;
export interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; color: string }

/**
 * lobby = the insert-coin screen, where the ship, the sound and the level are
 * chosen (nothing fires there); ready = the coin is in, the first shot starts
 * the round; playing; over = the tally, then back to the lobby.
 */
export type ArcadePhase = 'lobby' | 'ready' | 'playing' | 'over';

/** The arcade: on or off, its choices, the round in play and its score, what flies, the records. */
export interface ArcadeState {
  on: boolean;
  ship: ShipId;
  /** How the arcade looks at the map (starPilot.ViewMode). */
  camera: ViewMode;
  /** The difficulty, chosen on the insert-coin screen (arcadeDifficulty). */
  level: DifficultyId;
  phase: ArcadePhase;
  score: number;
  combo: number;
  kills: number;
  lastKillAt: number;
  /** When the round started (the first shot), for the time survived. */
  startedAt: number;
  overAt: number;
  lastShotAt: number;
  /** Stars shot down this session. Only a drawing filter: nothing is deleted. */
  destroyed: Set<number>;
  missiles: Missile[];
  /** The laser's beams while the trigger is held (the ship's and each drone's, arcadeLaser). */
  beams: Beam[];
  particles: Particle[];
  /** Best score per ship, as read from and written to storage by the hook. */
  best: Record<ShipId, number>;
  /** The round that just ended beat the ship's best. */
  newBest: boolean;
  /** Enemies, lives, bomb, pick-ups and effects (arcadeCombat). */
  combat: CombatState;
  /** The ten best scores on this machine, as last read or written (arcadeScores). */
  table: ScoreEntry[];
  /** The colours the arcade gave its grey spines (arcadeColours). */
  palette: ArcadePalette;
  /** The end of the round: the tally, then the initials or the table. Null while playing. */
  end: EndState | null;
  /** When the memory last came back out of the vortex (a new round, the arcade switched on); 0 = never. */
  vortexAt: number;
  /** An embedding is still in flight: no round starts until it ends (useEmbedPause). */
  embedWait: boolean;
}

/** The arcade switched off, dart, from above, normal level, no record yet. */
export function createArcade(): ArcadeState {
  return {
    on: false, ship: 'dart', camera: 'top', level: DEFAULT_DIFFICULTY, phase: 'lobby',
    score: 0, combo: 1, kills: 0, lastKillAt: -Infinity, startedAt: 0, overAt: 0, lastShotAt: -Infinity,
    destroyed: new Set(), missiles: [], beams: [], particles: [],
    best: { dart: 0, saucer: 0, hornet: 0 }, newBest: false,
    combat: createCombat(1, DEFAULT_DIFFICULTY),
    table: [], end: null, vortexAt: 0, palette: createPalette(), embedWait: false,
  };
}

/** Back to the insert-coin screen, every star drawn again. */
export function resetRound(s: ArcadeState): void {
  Object.assign(s, {
    phase: 'lobby', score: 0, combo: 1, kills: 0, lastKillAt: -Infinity, startedAt: 0, overAt: 0,
    lastShotAt: -Infinity, newBest: false,
  });
  s.destroyed.clear();
  s.missiles.length = 0;
  s.beams.length = 0;
  s.particles.length = 0;
  resetCombat(s.combat, s.level);
  s.end = null;
}

/**
 * The coin: from the insert-coin screen to a round waiting for its first shot,
 * at the level chosen there. Returns false anywhere else (nothing changes).
 */
export function insertCoin(s: ArcadeState): boolean {
  if (s.phase !== 'lobby') return false;
  resetCombat(s.combat, s.level);
  s.phase = 'ready';
  return true;
}

/** Points for a star: 10, and a hub is worth its links. */
export function pointsFor(degree: number): number {
  return 10 + 2 * Math.max(0, Math.min(degree, 50));
}

/**
 * Space pressed or held at `now`. Starts a round on the first shot, restarts one
 * that is over (after RESTART_GUARD_MS). Returns the missiles fired (0 when the
 * gun is still reloading).
 */
export function fire(s: ArcadeState, ship: PilotState, scale: number, now: number): number {
  if (s.phase === 'over') {
    // Not while the tally drops in, nor while the initials are asked.
    if (now - s.overAt < RESTART_GUARD_MS || !canRestart(s, now)) return 0;
    // Back to the insert-coin screen: the next round is chosen before it is played.
    resetRound(s);
    // The memory comes back out of the vortex (arcadeVortex).
    s.vortexAt = now;
    return 0;
  }
  // No coin, no shot.
  if (s.phase === 'lobby') return 0;
  const spec = SHIPS[s.ship];
  const weapon = weaponAt(s.combat, now);
  const w = weapon === 'base' ? null : WEAPONS[weapon];
  const reloaded = now - s.lastShotAt >= spec.fireMs * (w?.fireFactor ?? 1);
  const sc = scale > 0 ? scale : 1;
  // Along the nose: its heading, and its pitch in the third person (0 elsewhere).
  const cp = Math.cos(ship.pitch), sp = Math.sin(ship.pitch);
  // Where shots leave from: the ship, then each drone (arcadeAddons).
  const drones = addonPositions(s.combat.addons, ship, now, 1 / sc).filter((a) => a.kind === 'drone');
  const guns = [{ x: ship.x, y: ship.y, z: ship.z }, ...drones];
  if (weapon === 'laser') {
    // The laser is a beam (arcadeLaser): it shines while the trigger is held,
    // and hits every time the gun would have reloaded.
    const dir = { dx: Math.cos(ship.heading) * cp, dy: Math.sin(ship.heading) * cp, dz: sp };
    s.beams = guns.map((g) => ({ x: g.x, y: g.y, z: g.z, ...dir, len: BEAM_PX / sc, until: now + BEAM_HOLD_MS, tick: reloaded }));
    if (!reloaded) return 0;
    if (s.phase === 'ready') {
      s.phase = 'playing';
      s.startedAt = now;
    }
    s.lastShotAt = now;
    s.combat.shots += guns.length;
    return guns.length;
  }
  if (!reloaded) return 0;
  if (s.phase === 'ready') {
    s.phase = 'playing';
    s.startedAt = now;
  }
  s.lastShotAt = now;
  const speed = (spec.missileSpeed * (w?.speedFactor ?? 1)) / sc;
  const count = w?.spread ?? spec.spread;
  const angle = w?.spread ? WIDE_SPREAD_ANGLE : SPREAD_ANGLE;
  for (const g of guns) {
    for (let i = 0; i < count; i++) {
      const a = ship.heading + (i - (count - 1) / 2) * angle;
      s.missiles.push({
        x: g.x, y: g.y, z: g.z,
        vx: Math.cos(a) * cp * speed, vy: Math.sin(a) * cp * speed, vz: sp * speed, life: MISSILE_LIFE,
        pierce: w?.pierce ?? 0, damage: w?.damage ?? 1,
        ...(WEAPON_COLOR[weapon] ? { color: WEAPON_COLOR[weapon] ?? undefined } : {}),
      });
    }
  }
  s.combat.shots += count * guns.length;
  return count * guns.length;
}

/** The round is over, its tally shown, and no name is being asked. */
export function canRestart(s: ArcadeState, now: number): boolean {
  if (s.phase !== 'over') return false;
  if (s.end?.entry) return false;
  return now >= tallyDoneAt(s.overAt, s.end?.tally.length ?? 0);
}

/** What a hit star is worth, and its colour: the explosion's, and its bonus (arcadeSpines). */
export interface TargetInfo { degree: number; color: string }

/** The words a frame pops: the chain, the wave, and the colours' rewards. */
export interface ArcadeWords { chain: string; wave?: string; spine?: SpineWords }

/**
 * One frame: missiles fly and hit, particles fade, the round ends when the
 * last life is gone or when nothing is left to shoot (there is no clock).
 * `targets` are the stars DRAWN last frame, on screen (the destroyed ones are already out of it); `project` puts a missile
 * on the same screen (null = behind the camera, it cannot hit); `info` is asked
 * only for a star that is hit. Returns the stars hit this frame.
 */
export function stepArcade(
  s: ArcadeState, dt: number, now: number, project: Projector,
  targets: ReadonlyMap<number, { sx: number; sy: number }>, info: (id: number) => TargetInfo,
  words: ArcadeWords = { chain: 'CHAIN' },
  remaining?: number,
): number[] {
  const hits: number[] = [];
  // Over when nothing is left to shoot, or when the last life is gone.
  // 🚨 "Nothing left" is every star DRAWN (`remaining`, from the frame's full
  // list), not the ones on screen: under the chase camera `targets` is only
  // what is in front of it, and turning away ended the round, lives intact
  // (verification pass, 2026-09-29). Without `remaining`, the targets count.
  if (s.phase === 'playing' && ((remaining ?? targets.size) === 0 || s.combat.lives <= 0)) endRound(s, now);
  const r2 = HIT_RADIUS * HIT_RADIUS;
  const kept: Missile[] = [];
  for (const m of s.missiles) {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.z += m.vz * dt;
    m.life -= dt;
    if (m.life <= 0) continue;
    if (s.phase !== 'playing') { kept.push(m); continue; }
    const at = project(m.x, m.y, m.z);
    if (!at) { kept.push(m); continue; }
    const mx = at.sx, my = at.sy;
    let hit: number | null = null;
    for (const [id, t] of targets) {
      if (s.destroyed.has(id)) continue;
      const dx = t.sx - mx, dy = t.sy - my;
      if (dx * dx + dy * dy <= r2) { hit = id; break; }
    }
    if (hit === null) { kept.push(m); continue; }
    const t = info(hit);
    s.destroyed.add(hit);
    hits.push(hit);
    s.combat.hits++;
    const gained = registerKill(s, now, m, pointsFor(t.degree), STAR_DROP, words);
    // Sparks at the missile's own scale: its speed says the zoom it was fired at.
    if (words.spine) applySpineBonus(s, bonusOfColor(t.color), gained, now, m, words.spine, Math.hypot(m.vx, m.vy, m.vz) / 18);
    // Spark speed follows the missile's (it carries the zoom it was fired at).
    burst(s, m.x, m.y, m.z, t.color, Math.hypot(m.vx, m.vy, m.vz));
    // The laser goes through: it keeps flying while it has pierce left.
    if (m.pierce > 0) {
      m.pierce--;
      kept.push(m);
    }
  }
  s.missiles = kept;
  // The laser's beams: every tick, every star under one goes down (arcadeLaser).
  if (s.phase === 'playing') {
    for (const b of s.beams) {
      if (!b.tick || b.until <= now) continue;
      const seg = beamOnScreen(project, b);
      if (!seg) continue;
      for (const [id, t] of targets) {
        if (s.destroyed.has(id) || !underBeam(seg, t.sx, t.sy)) continue;
        const info_ = info(id);
        s.destroyed.add(id);
        hits.push(id);
        s.combat.hits++;
        // Where it went down, in view units: along the beam, at the star's share of it.
        const along = Math.hypot(t.sx - seg.ax, t.sy - seg.ay) / (Math.hypot(seg.bx - seg.ax, seg.by - seg.ay) || 1);
        const at = { x: b.x + b.dx * b.len * along, y: b.y + b.dy * b.len * along, z: b.z + b.dz * b.len * along };
        const gained = registerKill(s, now, at, pointsFor(info_.degree), STAR_DROP, words);
        if (words.spine) applySpineBonus(s, bonusOfColor(info_.color), gained, now, at, words.spine, b.len / BEAM_PX);
        burst(s, at.x, at.y, at.z, info_.color, (b.len / BEAM_PX) * 18);
      }
    }
  }
  const f = Math.pow(0.92, dt);
  s.particles = s.particles.filter((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vx *= f;
    p.vy *= f;
    p.vz *= f;
    p.life -= dt;
    return p.life > 0;
  });
  return hits;
}

function endRound(s: ArcadeState, now: number): void {
  s.phase = 'over';
  s.overAt = now;
  s.missiles.length = 0;
  // The end-of-round bonuses drop in on the end screen, and are part of the
  // final score (and of the record).
  const c = s.combat;
  const tally = computeTally({ lives: c.lives, shots: c.shots, hits: c.hits, bestChain: c.bestChain });
  for (const t of tally) s.score += t.points;
  // The level pays last, on everything else (arcadeDifficulty).
  const levelLine = levelTallyLine(s.score, (DIFFICULTIES[c.level] ?? DIFFICULTIES.easy).scoreFactor);
  if (levelLine) {
    tally.push(levelLine);
    s.score += levelLine.points;
  }
  s.newBest = s.score > s.best[s.ship];
  if (s.newBest) s.best = { ...s.best, [s.ship]: s.score };
  s.end = { tally, entry: qualifies(s.table, s.score) ? createEntry() : null, rank: null };
}

/** An explosion: sparks thrown around the hit, at a fraction of the missile's speed. */
function burst(s: ArcadeState, x: number, y: number, z: number, color: string, missileSpeed: number): void {
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 3) * 0.3;
    const v = missileSpeed * (0.11 + 0.055 * (i % 4));
    const max = 24 + (i % 5) * 4;
    // A ring, tilted a little so it reads as a burst in the third person too.
    const vz = Math.sin(a * 2) * v * 0.6;
    s.particles.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz, life: max, max, color });
  }
}

/** Time the round has lasted, whole seconds (0 before the first shot, frozen once over). */
export function secondsPlayed(s: ArcadeState, now: number): number {
  if (s.phase === 'ready' || s.startedAt === 0) return 0;
  const end = s.phase === 'over' ? s.overAt : now;
  return Math.max(0, Math.floor((end - s.startedAt) / 1000));
}

/** Share of shots that hit something, in percent; null before the first shot (no ratio to give). */
export function accuracy(s: ArcadeState): number | null {
  const c = s.combat;
  if (c.shots <= 0) return null;
  return Math.min(100, Math.round((c.hits / c.shots) * 100));
}

/** 83 → "1:23". */
function clockOf(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// ── Drawing ───────────────────────────────────────────────────────────────────

/** Missiles and explosions, on the canvas above the stars. */
export function drawArcadeFx(ctx: CanvasRenderingContext2D, s: ArcadeState, project: Projector, accent: string): void {
  ctx.save();
  // The laser's beams (arcadeLaser).
  const nowFx = performance.now();
  for (const b of s.beams) {
    if (b.until <= nowFx) continue;
    const seg = beamOnScreen(project, b);
    if (seg) drawBeam(ctx, seg, WEAPON_COLOR.laser ?? '#6bd6ff', nowFx);
  }
  ctx.fillStyle = accent;
  for (const m of s.missiles) {
    const at = project(m.x, m.y, m.z);
    if (!at) continue;
    ctx.globalAlpha = Math.min(1, m.life / 10);
    // A laser bolt is a streak, a missile a dot.
    if (m.damage > 1) {
      const tail = project(m.x - m.vx * 3, m.y - m.vy * 3, m.z - m.vz * 3);
      if (tail) {
        ctx.strokeStyle = '#6bd6ff';
        ctx.lineWidth = 3 * Math.min(2, at.k);
        ctx.beginPath();
        ctx.moveTo(tail.sx, tail.sy);
        ctx.lineTo(at.sx, at.sy);
        ctx.stroke();
        continue;
      }
    }
    ctx.fillStyle = m.color ?? accent;
    ctx.beginPath();
    ctx.arc(at.sx, at.sy, 2.2 * Math.min(2, at.k), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of s.particles) {
    const at = project(p.x, p.y, p.z);
    if (!at) continue;
    const size = 3 * Math.min(2.5, at.k);
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.fillRect(at.sx - size / 2, at.sy - size / 2, size, size);
  }
  ctx.restore();
}

/** Words the canvas HUD prints, translated by the hook (the frame has no `t`). */
export interface ArcadeLabels {
  score: string;
  best: string;
  over: string;
  newBest: string;
  again: string;
  ready: string;
  /** « Vectorisation en cours… »: the round waits for the embedding in flight. */
  embedWait?: string;
  /** The round ended because the last life went. */
  down: string;
  chain: string;
  weapon: Record<WeaponId, string>;
  pickup: Record<PickupKind, string>;
  /** Optional: the older callers and tests draw the readout without them. */
  wave?: string;
  enemies?: string;
  stars?: string;
  accuracy?: string;
  time?: string;
  maxCombo?: string;
  legend?: string;
  /** The colour table: one line per bonus. */
  spine?: Record<SpineBonus, string>;
  /** What pops when a colour pays out. */
  spineWords?: SpineWords;
  /** The end screen: tally, initials, table (arcadeScores). Optional for older callers. */
  end?: EndLabels;
  /** « BOSS »: its banner and its life bar. */
  boss?: string;
  /** Each boss's name (arcadeBosses), on its banner and its life bar. */
  bossNames?: Partial<Record<BossDesign, string>>;
  /** « NEW »: a wave that brings a kind for the first time says so. */
  newEnemy?: string;
  /** Each kind's name, for that banner. */
  enemyNames?: Partial<Record<RegularKind, string>>;
  /** « -1 MODULE »: a hit took a module instead of a life. */
  addonLost?: string;
  /** What a boss shouts at half its life. */
  enraged?: string;
  /** « VIE »: the life gauge's label. */
  hull?: string;
}

/** How long the wave banner stays up. */
export const WAVE_BANNER_MS = 1800;

/**
 * The game's readout. Left: score, best, combo. Right: wave, enemies and stars
 * shot down, accuracy and time. Middle: lives, bombs, weapon, and the wave
 * banner. Bottom-left, above the minimap: the colour table with how far each
 * counting colour is from its next reward. Once over: the round's report.
 */
export function drawArcadeHud(
  ctx: CanvasRenderingContext2D, s: ArcadeState, labels: ArcadeLabels,
  width: number, height: number, now: number, color: string, rim: string,
): void {
  const c = s.combat;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = rim;
  ctx.fillStyle = color;
  const text = hudText(ctx, color);
  const L = 16, R = width - 16;

  // Left: the score.
  text(`${labels.score} ${s.score}`, L, 30, 20, 'left');
  text(`${labels.best} ${s.best[s.ship]}`, L, 50, 13, 'left');
  if (s.combo > 1 && now - s.lastKillAt < COMBO_MS) text(`×${s.combo}`, L, 72, 18, 'left', '#ffd54a');

  // Right: what was shot down, and how.
  const enemyKills = c.enemyKills;
  const stars = Math.max(0, s.kills - enemyKills);
  const acc = accuracy(s);
  drawHudTally(text, s, labels, R, now, { enemyKills, stars, acc });

  // Middle: the life gauge, the weapon in hand (a badge in its colour, with
  // the time it has left), then the bombs.
  const weapon = weaponAt(c, now);
  drawLifeGauge(ctx, c, width / 2, 14, now, labels.hull);
  drawWeaponBadge(ctx, c, weapon, labels.weapon[weapon], width / 2, 36, now);
  if (c.bombs > 0) text(`B ${'●'.repeat(c.bombs)}`, width / 2, 88, 13, 'center');

  drawHudBanners(ctx, text, s, labels, width, height, now, weapon, color);

  if (labels.spine) drawSpineTable(ctx, s, labels, height, text);

  if (s.embedWait && s.phase !== 'playing') {
    // The round waits for the embedding in flight (useEmbedPause).
    text(labels.embedWait ?? 'EMBEDDING…', width / 2, height / 2 - 60, 15, 'center', '#ffd54a');
  } else if (s.phase === 'ready') text(labels.ready, width / 2, height / 2 - 60, 15, 'center');
  if (s.phase === 'over' && labels.end && s.end) {
    drawHudEnd(ctx, s, labels, labels.end, s.end, { width, height, now, color, rim }, { enemyKills, stars, acc });
    return;
  }
  if (s.phase === 'over') drawHudOver(text, s, labels, width, height, now, { enemyKills, stars, acc });
  ctx.restore();
}

/** How the readout writes a line: rimmed, bold, in `fill` (the readout's colour by default). */
type HudText = (t: string, x: number, y: number, size: number, align: CanvasTextAlign, fill?: string) => void;

/** The round's numbers the readout prints in more than one place. */
interface HudStats { enemyKills: number; stars: number; acc: number | null }

/** The readout's way of writing a line, in its colour. */
function hudText(ctx: CanvasRenderingContext2D, color: string): HudText {
  return (t, x, y, size, align, fill = color) => {
    ctx.textAlign = align;
    ctx.font = `700 ${size}px monospace`;
    ctx.fillStyle = fill;
    ctx.strokeText(t, x, y);
    ctx.fillText(t, x, y);
  };
}

/** Top right: the wave, what was shot down, the accuracy and the time. */
function drawHudTally(text: HudText, s: ArcadeState, labels: ArcadeLabels, R: number, now: number, st: HudStats): void {
  const c = s.combat;
  const { enemyKills, stars, acc } = st;
  if (labels.wave) text(`${labels.wave} ${Math.max(1, c.wave)}`, R, 30, 20, 'right');
  text(`${labels.enemies ?? 'ENEMIES'} ${enemyKills} · ${labels.stars ?? 'STARS'} ${stars}`, R, 50, 13, 'right');
  text(`${labels.accuracy ?? 'ACC'} ${acc === null ? '—' : `${acc}%`} · ${labels.time ?? 'TIME'} ${clockOf(secondsPlayed(s, now))}`, R, 68, 13, 'right');
}

/** The banners of a round in play: a new weapon, a wave coming in, a newcomer, the boss. */
function drawHudBanners(
  ctx: CanvasRenderingContext2D, text: HudText, s: ArcadeState, labels: ArcadeLabels,
  width: number, height: number, now: number, weapon: WeaponId, color: string,
): void {
  const c = s.combat;
  // A new weapon says so, big, in its colour, under the middle of the screen.
  if (s.phase === 'playing' && weapon !== 'base' && c.weaponSince > 0 && now - c.weaponSince < WEAPON_BANNER_MS) {
    const k = (now - c.weaponSince) / WEAPON_BANNER_MS;
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    text(`${labels.weapon[weapon]} !`, width / 2, height / 2 + 70, Math.round(34 + 10 * (1 - k)), 'center', WEAPON_COLOR[weapon] ?? color);
    ctx.globalAlpha = 1;
  }

  // A wave coming in says so, in the middle, for a moment.
  if (s.phase === 'playing' && labels.wave && c.wave > 0 && now - c.waveAt < WAVE_BANNER_MS) {
    ctx.globalAlpha = Math.max(0, 1 - (now - c.waveAt) / WAVE_BANNER_MS);
    text(`${labels.wave} ${c.wave}`, width / 2, height / 2 - 70, 30, 'center', '#7cf5c8');
    ctx.globalAlpha = 1;
  }

  drawNewcomerBanner(ctx, text, s, labels, width, height, now);
  drawBossBanner(ctx, text, s, labels, width, height, now);
}

/** A kind coming in for the first time is named, under the wave, a little longer. */
function drawNewcomerBanner(
  ctx: CanvasRenderingContext2D, text: HudText, s: ArcadeState, labels: ArcadeLabels,
  width: number, height: number, now: number,
): void {
  const c = s.combat;
  if (s.phase === 'playing' && c.newKind && labels.newEnemy && now - c.newKindAt < WAVE_BANNER_MS * 1.6) {
    ctx.globalAlpha = Math.max(0, 1 - (now - c.newKindAt) / (WAVE_BANNER_MS * 1.6));
    const name = labels.enemyNames?.[c.newKind] ?? c.newKind.toUpperCase();
    text(`${labels.newEnemy} : ${name}`, width / 2, height / 2 - 38, 18, 'center', ENEMY_LOOK[c.newKind].color);
    ctx.globalAlpha = 1;
  }
}

/** The boss coming in says so, bigger, for a moment. */
function drawBossBanner(
  ctx: CanvasRenderingContext2D, text: HudText, s: ArcadeState, labels: ArcadeLabels,
  width: number, height: number, now: number,
): void {
  const c = s.combat;
  if (s.phase === 'playing' && c.bossAt > 0 && now - c.bossAt < WAVE_BANNER_MS) {
    ctx.globalAlpha = Math.max(0, 1 - (now - c.bossAt) / WAVE_BANNER_MS);
    const boss = c.enemies.find((e) => e.kind === 'boss');
    const name = boss?.design ? labels.bossNames?.[boss.design] : undefined;
    text(`${labels.boss ?? 'BOSS'}${name ? ` · ${name}` : ''} !`, width / 2, height / 2 - 70, 40, 'center', '#ff2d6f');
    ctx.globalAlpha = 1;
  }
}

/** Once over, with the end screen's labels: the round's report handed to the tally screen (arcadeScores). */
function drawHudEnd(
  ctx: CanvasRenderingContext2D, s: ArcadeState, labels: ArcadeLabels, endLabels: EndLabels, end: EndState,
  at: { width: number; height: number; now: number; color: string; rim: string }, st: HudStats,
): void {
  const c = s.combat;
  const { width, height, now, color, rim } = at;
  const { enemyKills, stars, acc } = st;
  const report = [
    `${labels.wave ?? 'WAVE'} ${Math.max(1, c.wave)}`,
    `${labels.enemies ?? 'ENEMIES'} ${enemyKills}`,
    `${labels.stars ?? 'STARS'} ${stars}`,
    `${labels.accuracy ?? 'ACC'} ${acc === null ? '—' : `${acc}%`}`,
    `${labels.maxCombo ?? 'COMBO'} ×${c.maxCombo}`,
    `${labels.time ?? 'TIME'} ${clockOf(secondsPlayed(s, now))}`,
  ].join('   ');
  ctx.restore();
  drawEndScreen(ctx, end, s.table, endLabels, {
    score: s.score, down: c.lives <= 0, newBest: s.newBest, overAt: s.overAt,
    canRestart: now - s.overAt >= RESTART_GUARD_MS && canRestart(s, now), report,
  }, width, height, now, color, rim);
}

/** Once over, without the end screen: the result, the report, the record, and how to play again. */
function drawHudOver(
  text: HudText, s: ArcadeState, labels: ArcadeLabels, width: number, height: number, now: number, st: HudStats,
): void {
  const c = s.combat;
  const { enemyKills, stars, acc } = st;
  text(`${c.lives <= 0 ? labels.down : labels.over} · ${s.score}`, width / 2, height / 2 - 40, 28, 'center');
  if (labels.wave) {
    const report = [
      `${labels.wave} ${Math.max(1, c.wave)}`,
      `${labels.enemies ?? 'ENEMIES'} ${enemyKills}`,
      `${labels.stars ?? 'STARS'} ${stars}`,
      `${labels.accuracy ?? 'ACC'} ${acc === null ? '—' : `${acc}%`}`,
      `${labels.maxCombo ?? 'COMBO'} ×${c.maxCombo}`,
      `${labels.time ?? 'TIME'} ${clockOf(secondsPlayed(s, now))}`,
    ].join('   ');
    text(report, width / 2, height / 2 - 8, 13, 'center');
  }
  if (s.newBest) text(labels.newBest, width / 2, height / 2 + 20, 16, 'center', '#ffd54a');
  if (now - s.overAt >= RESTART_GUARD_MS) text(labels.again, width / 2, height / 2 + 46, 13, 'center');
}

/** How long a new weapon's banner stays up. */
export const WEAPON_BANNER_MS = 1400;
/** The weapon badge's size (px). */
const BADGE_W = 200, BADGE_H = 32;

/** What the badge prints: the weapon's name, and its seconds left (none for the ship's own gun). */
export function weaponBadgeText(c: CombatState, weapon: WeaponId, name: string, now: number): string {
  if (weapon === 'base') return name;
  return `${name}  ${Math.max(0, Math.ceil((c.weaponUntil - now) / 1000))}s`;
}

/**
 * The weapon in hand, under the life gauge: a box in the weapon's colour with
 * its name and the seconds it has left, and a bar under them that empties as
 * it runs out (it blinks for the last three seconds). The ship's own gun is
 * a plain grey box: nothing to watch.
 */
function drawWeaponBadge(
  ctx: CanvasRenderingContext2D, c: CombatState, weapon: WeaponId, name: string, cx: number, top: number, now: number,
): void {
  const col = WEAPON_COLOR[weapon] ?? '#9aa4b2';
  const x0 = cx - BADGE_W / 2;
  const left = weapon === 'base' ? 0 : Math.max(0, c.weaponUntil - now);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(x0, top, BADGE_W, BADGE_H);
  ctx.strokeStyle = col;
  ctx.lineWidth = weapon === 'base' ? 1 : 2;
  if (weapon !== 'base') {
    ctx.shadowColor = col;
    ctx.shadowBlur = 10 + 4 * Math.sin(now / 150);
  }
  ctx.strokeRect(x0, top, BADGE_W, BADGE_H);
  ctx.shadowBlur = 0;
  ctx.font = `700 ${weapon === 'base' ? 13 : 17}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillStyle = col;
  ctx.fillText(weaponBadgeText(c, weapon, name, now), cx, top + 21);
  if (weapon !== 'base') {
    const blink = left < 3000 && Math.floor(now / 200) % 2 === 1;
    ctx.globalAlpha = blink ? 0.3 : 1;
    ctx.fillRect(x0 + 4, top + BADGE_H - 5, (BADGE_W - 8) * Math.min(1, left / WEAPON_MS), 3);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** One segment of the life gauge, and the gap between two (px). */
const GAUGE_SEG = 26, GAUGE_GAP = 4, GAUGE_H = 12;
/** How long the gauge flashes after a hit. */
export const GAUGE_FLASH_MS = 350;

/** The gauge's colour for what is left: green, then orange, then a red that blinks. */
export function gaugeColor(lives: number, now: number): string {
  if (lives >= 3) return '#4ade80';
  if (lives === 2) return '#ffb84a';
  return Math.floor(now / 250) % 2 === 0 ? '#ff4b4b' : '#a32020';
}

/**
 * The life gauge, top centre: MAX_LIVES segments, the hull points left filled.
 * A hit flashes it white, the violet shield draws a glow around it, and the
 * modules (which take a hit before the hull) sit after it as small squares.
 */
function drawLifeGauge(ctx: CanvasRenderingContext2D, c: CombatState, cx: number, top: number, now: number, label?: string): void {
  const segs = Math.max(MAX_LIVES, c.lives);
  const w = segs * GAUGE_SEG + (segs - 1) * GAUGE_GAP;
  const x0 = cx - w / 2;
  const flash = c.hurtAt > 0 && now - c.hurtAt < GAUGE_FLASH_MS;
  const fill = flash ? '#ffffff' : gaugeColor(c.lives, now);
  ctx.save();
  if (now < c.shieldUntil) {
    ctx.shadowColor = '#b48cff';
    ctx.shadowBlur = 14;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x0 - 4, top - 4, w + 8, GAUGE_H + 8);
  ctx.shadowBlur = 0;
  for (let i = 0; i < segs; i++) {
    const x = x0 + i * (GAUGE_SEG + GAUGE_GAP);
    const on = i < c.lives;
    ctx.globalAlpha = on ? 1 : 0.22;
    ctx.fillStyle = on ? fill : '#ffffff';
    ctx.fillRect(x, top, GAUGE_SEG, GAUGE_H);
  }
  ctx.globalAlpha = 1;
  // The modules: one square each, after the gauge.
  c.addons.forEach((a, i) => {
    ctx.fillStyle = ADDON_COLOR[a];
    ctx.fillRect(x0 + w + 10 + i * 12, top + 2, 8, GAUGE_H - 4);
  });
  if (label) {
    ctx.font = '700 11px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x0 - 10, top + GAUGE_H - 1);
  }
  ctx.restore();
}

/** Legend rows, above the minimap (starPilot MINIMAP: 112 tall, 34 from the bottom). */
const TABLE_BOTTOM = 34 + 112 + 16;
const TABLE_ROW = 17;

/** The colour table: a dot of each colour, what it does, and its progress when it counts. */
function drawSpineTable(
  ctx: CanvasRenderingContext2D, s: ArcadeState, labels: ArcadeLabels, height: number,
  text: (t: string, x: number, y: number, size: number, align: CanvasTextAlign, fill?: string) => void,
): void {
  const spine = labels.spine;
  if (!spine) return;
  const t = s.combat.tally;
  const top = height - TABLE_BOTTOM - SPINE_BONUSES.length * TABLE_ROW;
  if (top < 110) return; // too short a map: the table would sit on the score
  if (labels.legend) text(labels.legend, 16, top - 4, 11, 'left');
  SPINE_BONUSES.forEach((b, i) => {
    const y = top + (i + 1) * TABLE_ROW;
    ctx.fillStyle = BONUS_COLOR[b];
    ctx.beginPath();
    ctx.arc(22, y - 4, 5, 0, Math.PI * 2);
    ctx.fill();
    const p = progressOf(t, b);
    const count = b === 'life' ? ` ${t.life % LIFE_EVERY}/${LIFE_EVERY}`
      : b === 'bomb' ? ` ${t.bomb % BOMB_EVERY}/${BOMB_EVERY}`
        : b === 'weapon' ? ` ${t.redPoints}/${WEAPON_POINTS}` : '';
    text(`${spine[b]}${count}`, 34, y, 11, 'left');
    if (p !== null) {
      // The bar under the line fills towards the next reward.
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = BONUS_COLOR[b];
      ctx.fillRect(34, y + 3, 90, 2);
      ctx.globalAlpha = 1;
      ctx.fillRect(34, y + 3, 90 * p, 2);
    }
  });
}
