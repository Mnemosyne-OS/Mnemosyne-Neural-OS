// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeVortex — how a new round brings the memory back: every star is pulled
 * out of a vortex at the centre of the screen and spirals out to its place,
 * under a swirl of light. A screen-space warp, applied once in the frame to
 * what is already projected (flat, isometric or third person alike), so the
 * GPU layer, the names, the hover and the shots all see the same places.
 *
 * 🚨 Still only drawing: the map's positions are not touched.
 */

/** How long the stars take to come out of the vortex. */
export const VORTEX_MS = 1300;
/** Turns a star at the edge of the screen makes on its way out. */
export const VORTEX_TURNS = 1.5;

/** Where the vortex is at `now` (0 → 1), or null when there is none running. */
export function vortexProgress(startedAt: number, now: number): number | null {
  if (!(startedAt > 0)) return null;
  const t = (now - startedAt) / VORTEX_MS;
  if (t < 0 || t >= 1) return null;
  return t;
}

/** Eased out: fast at first, settling into place. */
export function vortexEase(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}

/**
 * A point's place during the vortex: pulled towards the centre by (1 − e)
 * and turned around it, the far ones turning more (a spiral, not a wheel).
 * At t = 1 it is exactly where it was.
 */
export function vortexWarp(
  sx: number, sy: number, cx: number, cy: number, t: number, reach: number,
): { sx: number; sy: number; k: number } {
  const e = vortexEase(t);
  const dx = sx - cx, dy = sy - cy;
  const r = Math.hypot(dx, dy);
  const angle = (1 - e) * VORTEX_TURNS * Math.PI * 2 * (0.4 + 0.6 * Math.min(1, r / Math.max(1, reach)));
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return { sx: cx + (dx * cos - dy * sin) * e, sy: cy + (dx * sin + dy * cos) * e, k: 0.3 + 0.7 * e };
}

/** The swirl: five arms of light turning around the centre, fading as the stars settle. */
export function drawVortex(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number, reach: number, color: string,
): void {
  const fade = 1 - t;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  const spin = t * Math.PI * 6;
  for (let arm = 0; arm < 5; arm++) {
    const base = spin + (arm / 5) * Math.PI * 2;
    ctx.globalAlpha = 0.55 * fade;
    ctx.lineWidth = 2 + 3 * fade;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const r = f * reach * (0.3 + 0.7 * vortexEase(t));
      const a = base + f * Math.PI * 2.2;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // The eye of the vortex.
  ctx.globalAlpha = 0.8 * fade;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 6 + 30 * fade, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
