// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeAddons — modules that fly WITH the ship (field report: "que le vaisseau
 * puisse avoir des addons").
 *
 * Three kinds, each a pick-up (arcadeCombat), up to MAX_ADDONS at once, kept
 * for the round:
 *   - drone  → flies at the ship's side and fires every shot the ship fires
 *              (a beam of its own under the laser);
 *   - orb    → turns around the ship, eats enemy bullets and hurts what it
 *              touches;
 *   - homing → a pod on the ship's back that launches a missile at the nearest
 *              enemy every HOMING_MS.
 *
 * 🚨 A hit costs the last module taken BEFORE a life: the modules are armour
 * too, and losing one is said where it happened.
 *
 * Positions are in VIEW coordinates, around the ship, at `unit` view units per
 * screen px (the same at every zoom).
 */
import type { PilotState, Projector } from './starPilot';

/** What a module is. */
export type AddonKind = 'drone' | 'orb' | 'homing';
export const ADDON_KINDS: ReadonlyArray<AddonKind> = ['drone', 'orb', 'homing'];
/** Modules the ship can carry at once. */
export const MAX_ADDONS = 4;
/** Points for a module picked up with the ship already full. */
export const ADDON_FULL_POINTS = 500;
/** Screen px: drones and pods sit this far from the ship, orbs turn this far. */
export const DRONE_PX = 30;
export const ORB_PX = 46;
/** Screen px: an orb eats a bullet, or touches an enemy, within this. */
export const ORB_RADIUS = 13;
/** An orb hurts an enemy at most once per this. */
export const ORB_TICK_MS = 280;
/** A homing pod fires this often (while an enemy is there to chase). */
export const HOMING_MS = 900;
/** How hard a homing missile turns toward its target, per frame. */
export const HOMING_TURN = 0.18;
/** The modules' colours (their pick-ups wear the same). */
export const ADDON_COLOR: Readonly<Record<AddonKind, string>> = {
  drone: '#7cf5c8', orb: '#ffe14a', homing: '#ff9f43',
};

/** Each module's letter: on its pick-up and in the readout. */
export const PICKUP_ADDON_GLYPH: Readonly<Record<AddonKind, string>> = { drone: 'D', orb: 'O', homing: 'H' };

/** A module where it flies this frame. */
export interface AddonAt { kind: AddonKind; x: number; y: number; z: number; index: number }

/**
 * Where each module flies: drones and pods in formation behind the ship's
 * wings (alternating sides), orbs turning around it, evenly spaced.
 */
export function addonPositions(addons: ReadonlyArray<AddonKind>, ship: PilotState, now: number, unit: number): AddonAt[] {
  const out: AddonAt[] = [];
  const orbs = addons.filter((a) => a === 'orb').length;
  let orbIndex = 0;
  let wing = 0;
  addons.forEach((kind, index) => {
    if (kind === 'orb') {
      const a = now * 0.004 + (orbIndex++ / Math.max(1, orbs)) * Math.PI * 2;
      out.push({ kind, index, x: ship.x + Math.cos(a) * ORB_PX * unit, y: ship.y + Math.sin(a) * ORB_PX * unit, z: ship.z });
      return;
    }
    // Wing slots: left, right, then a little further back, left, right.
    const side = wing % 2 === 0 ? 1 : -1;
    const row = Math.floor(wing / 2);
    wing++;
    const back = (0.6 + row * 0.7) * DRONE_PX * unit;
    const across = (1 + row * 0.4) * DRONE_PX * unit * side;
    const h = ship.heading;
    out.push({
      kind, index,
      x: ship.x - Math.cos(h) * back - Math.sin(h) * across,
      y: ship.y - Math.sin(h) * back + Math.cos(h) * across,
      z: ship.z,
    });
  });
  return out;
}

/**
 * A module was picked up: added (true), or the ship is already full (false:
 * the caller pays ADDON_FULL_POINTS instead).
 */
export function addAddon(addons: AddonKind[], kind: AddonKind): boolean {
  if (addons.length >= MAX_ADDONS) return false;
  addons.push(kind);
  return true;
}

/** The ship was hit: the last module taken goes (returns it), or null when there was none. */
export function loseAddon(addons: AddonKind[]): AddonKind | null {
  return addons.pop() ?? null;
}

/** Turns a homing missile's velocity toward `target`, keeping its speed. */
export function steerHoming(
  m: { x: number; y: number; z: number; vx: number; vy: number; vz: number },
  target: { x: number; y: number; z: number }, dt: number,
): void {
  const speed = Math.hypot(m.vx, m.vy, m.vz) || 1;
  const dx = target.x - m.x, dy = target.y - m.y, dz = target.z - m.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  const t = Math.min(1, HOMING_TURN * dt);
  const vx = m.vx + ((dx / d) * speed - m.vx) * t;
  const vy = m.vy + ((dy / d) * speed - m.vy) * t;
  const vz = m.vz + ((dz / d) * speed - m.vz) * t;
  const n = Math.hypot(vx, vy, vz) || 1;
  m.vx = (vx / n) * speed;
  m.vy = (vy / n) * speed;
  m.vz = (vz / n) * speed;
}

/** The nearest of `list` to `from` (in view units), or null when the list is empty. */
export function nearest<T extends { x: number; y: number; z: number }>(list: ReadonlyArray<T>, from: { x: number; y: number; z: number }): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const e of list) {
    const d = (e.x - from.x) ** 2 + (e.y - from.y) ** 2 + (e.z - from.z) ** 2;
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

/** Draws the modules: a little ship for a drone, a glowing ball for an orb, a pod for homing. */
export function drawAddons(
  ctx: CanvasRenderingContext2D, at: ReadonlyArray<AddonAt>, project: Projector, heading: number, now: number,
): void {
  ctx.save();
  for (const a of at) {
    const p = project(a.x, a.y, a.z);
    if (!p) continue;
    const k = Math.min(2.2, Math.max(0.6, p.k));
    const color = ADDON_COLOR[a.kind];
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (a.kind === 'orb') {
      const pulse = 1 + 0.15 * Math.sin(now * 0.012 + a.index);
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 11 * k * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 5 * k, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.globalAlpha = 0.95;
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(heading);
    ctx.beginPath();
    if (a.kind === 'drone') {
      ctx.moveTo(8 * k, 0);
      ctx.lineTo(-5 * k, 5 * k);
      ctx.lineTo(-2 * k, 0);
      ctx.lineTo(-5 * k, -5 * k);
    } else {
      ctx.rect(-5 * k, -3.5 * k, 10 * k, 7 * k);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
