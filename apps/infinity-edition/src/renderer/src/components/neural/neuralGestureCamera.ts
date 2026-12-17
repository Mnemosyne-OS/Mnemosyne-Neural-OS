// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralGestureCamera — the neural map's camera, moved by the gesture channel
 * while the map is the fullscreen window (doc 106 §29.5).
 *
 * The same moves the mouse makes, as pure functions so they are tested
 * without a canvas: a drag adds to the 2D/atlas translation, a wheel scales
 * around a point with the SAME clamp as useGraphInteraction's wheel (0.1..8),
 * so a hand can never take the map where the mouse could not.
 *
 * The 3D view's orbit math is here too, written against plain vectors so it
 * does not need three.js to be tested.
 *
 * @module components/neural/neuralGestureCamera
 */

export interface View2d {
  x: number;
  y: number;
  scale: number;
}

/** The wheel's own bounds (useGraphInteraction.ts). */
export const VIEW_SCALE_MIN = 0.1;
export const VIEW_SCALE_MAX = 8;

/** A drag by (dx, dy) screen px. A non-finite delta moves nothing. */
export function panView(t: View2d, dx: number, dy: number): View2d {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return t;
  return { ...t, x: t.x + dx, y: t.y + dy };
}

/**
 * Scale by `factor` around the screen point (cx, cy), which stays put.
 * Clamped like the wheel; the point stays put for the scale actually applied.
 */
export function zoomView(t: View2d, factor: number, cx: number, cy: number): View2d {
  if (!Number.isFinite(factor) || factor <= 0) return t;
  const scale = Math.max(VIEW_SCALE_MIN, Math.min(VIEW_SCALE_MAX, t.scale * factor));
  const applied = scale / t.scale;
  return { scale, x: cx - (cx - t.x) * applied, y: cy - (cy - t.y) * applied };
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * A hand's drag turns the 3D view less than a mouse's: the hand crosses the
 * whole frame for about one screen width, which at the mouse's rate is two
 * full turns.
 */
export const ORBIT_GESTURE_SPEED = 0.5;
/** The orbit never reaches the poles, like OrbitControls. */
const POLE_EPS = 1e-3;

/**
 * The 3D rotation (Tony, 2026-10-01: « là il pivote pas »): the camera's
 * offset from its target after a drag of (dx, dy) screen px, turned around
 * the target the way OrbitControls turns it for the mouse (world up = y).
 *
 * @param offset - camera position minus target
 * @param viewportH - the view's height in px
 */
export function orbitRotateOffset(offset: Vec3, viewportH: number, dx: number, dy: number): Vec3 | null {
  if (![offset.x, offset.y, offset.z, viewportH, dx, dy].every(Number.isFinite) || viewportH <= 0) return null;
  const r = Math.hypot(offset.x, offset.y, offset.z);
  if (r <= 0) return null;
  const k = (2 * Math.PI * ORBIT_GESTURE_SPEED) / viewportH;
  const theta = Math.atan2(offset.x, offset.z) - dx * k;
  const phi = Math.max(POLE_EPS, Math.min(Math.PI - POLE_EPS, Math.acos(Math.max(-1, Math.min(1, offset.y / r))) - dy * k));
  return {
    x: r * Math.sin(phi) * Math.sin(theta),
    y: r * Math.cos(phi),
    z: r * Math.sin(phi) * Math.cos(theta),
  };
}

/**
 * The 3D zoom: the new camera-to-target distance for a factor (> 1 = closer),
 * clamped to the orbit controls' own limits.
 */
export function orbitZoomDistance(distance: number, factor: number, min: number, max: number): number | null {
  if (!Number.isFinite(distance) || !Number.isFinite(factor) || factor <= 0 || distance <= 0) return null;
  return Math.max(min, Math.min(max, distance / factor));
}
