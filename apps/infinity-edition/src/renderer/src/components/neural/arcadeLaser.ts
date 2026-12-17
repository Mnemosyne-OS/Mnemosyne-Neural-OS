// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeLaser — the laser is a BEAM, not a bolt.
 *
 * Field report: "le laser t'as oublié". The laser pick-up fired a slightly
 * faster streak that went through three stars, which reads as one more gun.
 * Now, while it is in hand and the trigger is held, a ray leaves the nose (and
 * each drone, arcadeAddons) and runs BEAM_PX across the screen. Every time the
 * gun would have reloaded, the beam "ticks": every star under it goes down and
 * every enemy under it loses LASER_TICK_DAMAGE.
 *
 * Bosses fire their own beam (arcadeBosses, the lancer): the same geometry, the
 * same hit test, the other way round.
 *
 * Geometry is in VIEW coordinates (x, y, z); the hit test is on SCREEN, where
 * the human sees the ray, like every other collision of the arcade.
 */
import type { Projector } from './starPilot';

/** How far the beam reaches, in screen px (turned into view units at the zoom it is fired at). */
export const BEAM_PX = 620;
/** Screen px either side of the ray that it still hits. */
export const BEAM_HALF_WIDTH = 10;
/** A beam not refreshed by the held trigger for this long goes out. */
export const BEAM_HOLD_MS = 90;
/** Hit points a tick takes off an enemy. */
export const LASER_TICK_DAMAGE = 1;

/** A ray: where it starts, its direction (unit vector), its length, and until when it shines. */
export interface Beam {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  len: number;
  until: number;
  /** This frame it hits (the gun reloaded); otherwise it only shines. */
  tick: boolean;
}

/** The two ends of a beam on screen, or null when either is behind the camera. */
export function beamOnScreen(
  project: Projector, b: Beam,
): { ax: number; ay: number; bx: number; by: number; k: number } | null {
  const a = project(b.x, b.y, b.z);
  const e = project(b.x + b.dx * b.len, b.y + b.dy * b.len, b.z + b.dz * b.len);
  if (!a || !e) return null;
  return { ax: a.sx, ay: a.sy, bx: e.sx, by: e.sy, k: a.k };
}

/** Squared distance from (px, py) to the segment (ax, ay)–(bx, by). */
export function segmentDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
  const cx = ax + t * vx - px, cy = ay + t * vy - py;
  return cx * cx + cy * cy;
}

/** Whether a point on screen is under the beam (`extra` widens it, for a big target). */
export function underBeam(
  seg: { ax: number; ay: number; bx: number; by: number }, sx: number, sy: number, extra = 0,
): boolean {
  const r = BEAM_HALF_WIDTH + extra;
  return segmentDist2(sx, sy, seg.ax, seg.ay, seg.bx, seg.by) <= r * r;
}

/**
 * Draws a beam: a wide soft glow, a coloured body, a white core, a flicker, and
 * a flare where it ends. `strength` 0..1 fades a beam that is warming up.
 */
export function drawBeam(
  ctx: CanvasRenderingContext2D, seg: { ax: number; ay: number; bx: number; by: number; k: number },
  color: string, now: number, strength = 1,
): void {
  const flicker = 0.85 + 0.15 * Math.sin(now * 0.07);
  const k = Math.min(2, Math.max(0.6, seg.k));
  ctx.save();
  ctx.lineCap = 'round';
  const line = (width: number, stroke: string, alpha: number) => {
    ctx.globalAlpha = alpha * strength;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width * k;
    ctx.beginPath();
    ctx.moveTo(seg.ax, seg.ay);
    ctx.lineTo(seg.bx, seg.by);
    ctx.stroke();
  };
  line(18 * flicker, color, 0.18);
  line(8, color, 0.7);
  line(2.5, '#ffffff', 0.95);
  ctx.globalAlpha = 0.8 * strength;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(seg.bx, seg.by, 6 * k * flicker, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
