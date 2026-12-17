// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadePowerFx — what a power-up LOOKS like: pick-ups that glow, pulse, bob,
 * turn and get pulled in when the ship comes close; a burst of their colour
 * when taken; and on the ship, an aura of the weapon in hand with a ring that
 * empties as it runs out, a bubble while the violet shield holds, and a gold
 * burst when a yellow star pays double.
 *
 * Only drawing and feel: no rule of the game changes here (what a pick-up
 * does is arcadeCombat's, what a colour pays is arcadeSpines').
 */
import type { PickupKind, WeaponId } from './arcadeCombat';
import type { Particle } from './arcadeGame';
import { ADDON_COLOR, PICKUP_ADDON_GLYPH } from './arcadeAddons';

/** Each pick-up's colour (the weapons' match their shots). */
export const PICKUP_COLOR: Readonly<Record<PickupKind, string>> = {
  spread: '#ffb347', rapid: '#ff6bd6', laser: '#6bd6ff', bomb: '#ffffff', shield: '#ff6b6b', ...ADDON_COLOR,
};
export const PICKUP_GLYPH: Readonly<Record<PickupKind, string>> = {
  spread: 'S', rapid: 'R', laser: 'L', bomb: 'B', shield: '♥', ...PICKUP_ADDON_GLYPH,
};
/** The colour of a weapon's shots and of the ship's aura while it is in hand (none for the ship's own gun). */
export const WEAPON_COLOR: Readonly<Record<WeaponId, string | null>> = {
  base: null, spread: PICKUP_COLOR.spread, rapid: PICKUP_COLOR.rapid, laser: PICKUP_COLOR.laser,
};
export const SHIELD_COLOR = '#b36bff';
export const GOLD = '#ffd54a';

/** Screen px: a pick-up closer than this to the ship is pulled in. */
export const MAGNET_PX = 110;
/** Fraction of the gap a pulled pick-up closes per frame. */
export const MAGNET_PULL = 0.12;

/**
 * A pick-up close to the ship on screen drifts toward it (in view units, so
 * the pull works at every zoom and in every view). Returns true when pulled.
 */
export function magnetize(
  p: { x: number; y: number; z: number }, ship: { x: number; y: number; z: number },
  pickupAt: { sx: number; sy: number } | null, shipAt: { sx: number; sy: number } | null, dt: number,
): boolean {
  if (!pickupAt || !shipAt) return false;
  if (Math.hypot(pickupAt.sx - shipAt.sx, pickupAt.sy - shipAt.sy) > MAGNET_PX) return false;
  const k = 1 - Math.pow(1 - MAGNET_PULL, dt);
  p.x += (ship.x - p.x) * k;
  p.y += (ship.y - p.y) * k;
  p.z += (ship.z - p.z) * k;
  return true;
}

/** A ring of sparks of `color` thrown from (x, y, z): a pick-up taken, a double paid. */
export function sparkle(
  particles: Particle[], x: number, y: number, z: number, color: string, unit: number, n = 18,
): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const v = (2.5 + (i % 3)) * unit;
    const max = 22 + (i % 4) * 5;
    particles.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: Math.sin(a * 3) * v * 0.4, life: max, max, color });
  }
}

/** The pulse of a pick-up at `now`: its size factor (1 ± 0.15) and how high it bobs (px). */
export function orbPulse(now: number, seed: number): { scale: number; bob: number } {
  return { scale: 1 + 0.15 * Math.sin(now / 170 + seed), bob: 3 * Math.sin(now / 320 + seed * 1.7) };
}

/**
 * A pick-up: a soft halo, the orb, three arcs turning around it, and its
 * letter. Blinks in its last two seconds (it is about to go).
 */
export function drawPickupOrb(
  ctx: CanvasRenderingContext2D, sx: number, sy: number, k: number, kind: PickupKind, life: number, now: number, seed: number,
): void {
  const { scale, bob } = orbPulse(now, seed);
  const r = 9 * Math.min(2, Math.max(0.7, k)) * scale;
  const y = sy + bob;
  const color = PICKUP_COLOR[kind];
  const fading = life < 120 && Math.floor(life / 8) % 2 === 0;
  ctx.save();
  // Halo: three widening, fading discs.
  for (let i = 3; i >= 1; i--) {
    ctx.globalAlpha = (fading ? 0.08 : 0.16) / i;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, y, r * (1 + i * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = fading ? 0.3 : 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(sx, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Three arcs turning around it.
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  const spin = now / 260 + seed;
  for (let i = 0; i < 3; i++) {
    const a = spin + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(sx, y, r * 1.55, a, a + 0.9);
    ctx.stroke();
  }
  ctx.fillStyle = '#101014';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(r * 1.2)}px monospace`;
  ctx.fillText(PICKUP_GLYPH[kind], sx, y + 1);
  ctx.restore();
}

/**
 * The ship's power-ups, around it on screen: the weapon's aura (a glow of its
 * colour, and a ring that empties as its time runs out, `left` in 0..1), and
 * the violet shield's bubble while it holds (it flickers in its last half
 * second).
 */
export function drawShipAura(
  ctx: CanvasRenderingContext2D, sx: number, sy: number, now: number,
  weapon: WeaponId, left: number, shieldLeftMs: number, k = 1,
): void {
  const size = 18 * Math.min(2.5, Math.max(0.8, k));
  const color = WEAPON_COLOR[weapon];
  ctx.save();
  if (color) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 140);
    ctx.globalAlpha = 0.12 + 0.1 * pulse;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, sy, size * 1.2, 0, Math.PI * 2);
    ctx.fill();
    // The time left, as a ring that empties clockwise from the top.
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, size * 1.45, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, left)));
    ctx.stroke();
  }
  if (shieldLeftMs > 0 && (shieldLeftMs > 500 || Math.floor(now / 70) % 2 === 0)) {
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = SHIELD_COLOR;
    ctx.beginPath();
    ctx.arc(sx, sy, size * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = SHIELD_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, size * 1.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
