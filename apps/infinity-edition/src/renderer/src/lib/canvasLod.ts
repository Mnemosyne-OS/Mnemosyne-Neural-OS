// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasLod — how far away a widget is, as a decision rather than a number.
 *
 * The canvas is a map: past a certain distance a panel built for reading (12px
 * labels, per-core bars, a process list) stops being information and becomes
 * texture — at 22% zoom a 12px label paints as under 3px. The widget therefore
 * needs a second layout for the distance, and something has to decide which one
 * is on screen.
 *
 * The rule lives here, away from React, for one reason: it has HYSTERESIS. A
 * single threshold at 0.70 flips the whole panel back and forth while the wheel
 * hovers on the boundary, which reads as a bug. Entering the far view and
 * leaving it are two different thresholds, so a zoom that hesitates around 70%
 * stays put.
 *
 * @module lib/canvasLod
 */

/** Below this zoom a widget may switch to its distant layout. */
export const LOD_FAR_ENTER = 0.7;

/**
 * And only at or above THIS one does it come back. The gap is the hysteresis:
 * wide enough to swallow a wheel tick, narrow enough that "zoom in a bit" still
 * returns the detailed panel.
 */
export const LOD_FAR_EXIT = 0.78;

/**
 * Whether the far (simplified) layout should be showing, on the zoom alone.
 *
 * The rule for a window with no place on the board — a panel rendered outside
 * the canvas (the Dev Console), or one whose position nobody has registered.
 * Everything ON the board goes through {@link decideFarView}, which also asks
 * whether the window is the one being looked at.
 *
 * @param zoom - The committed canvas zoom (1 = 100%)
 * @param wasFar - Whether the far layout is showing right now
 * @returns The layout to show, given where we already are
 */
export function isFarView(zoom: number, wasFar: boolean): boolean {
  // A zoom we cannot read is not a reason to hide the panel's content.
  if (!Number.isFinite(zoom) || zoom <= 0) return false;
  return wasFar ? zoom < LOD_FAR_EXIT : zoom < LOD_FAR_ENTER;
}

/**
 * How much of the viewport counts as "what the user is looking at": the middle
 * half, on both axes.
 *
 * Zooming in is aimed at ONE window. Everything else on the plane is scenery
 * that happens to be passing by, and the wheel is not a statement about it.
 */
export const LOD_CENTRE_FRACTION = 0.5;

export interface ScreenRect { x: number; y: number; w: number; h: number }

/**
 * Whether a window's on-screen rectangle reaches the middle of the viewport.
 *
 * Reaches, not sits in: a window being zoomed into grows past the edges of the
 * screen, and asking for its CENTRE to be central would drop it out of the test
 * exactly when it fills the view.
 */
export function centreBandHit(rect: ScreenRect, view: { w: number; h: number }): boolean {
  if (view.w <= 0 || view.h <= 0) return false;
  const marginX = (view.w * (1 - LOD_CENTRE_FRACTION)) / 2;
  const marginY = (view.h * (1 - LOD_CENTRE_FRACTION)) / 2;
  return rect.x < view.w - marginX && rect.x + rect.w > marginX
      && rect.y < view.h - marginY && rect.y + rect.h > marginY;
}

/**
 * Whether this window is the one the zoom is about.
 *
 * `unknown` is not `aside`: a window whose place nobody registered must never
 * be trapped in its distant layout because we failed to measure it.
 */
export type WidgetAttention = 'attended' | 'aside' | 'unknown';

/**
 * The far/near decision for a window that HAS a place on the board.
 *
 * 🚨 Asymmetric on purpose, and that asymmetry is the whole feature.
 *
 * Pulling away puts everything into the distant layout: at 30% every panel is
 * texture, wherever it sits. But coming BACK is aimed — you zoom in on one
 * window, and the field call (2026-08-29) is that the others must not all wake
 * up around it. So leaving the far view asks where you are looking; entering it
 * does not.
 *
 * The gate is one-way: position alone never pushes a window back into its
 * distant layout. Panning a woken window off to the side leaves it awake, which
 * is what "don't touch it" has to mean in both directions — only zooming out
 * puts the board back to sleep.
 */
export function decideFarView(zoom: number, wasFar: boolean, attention: WidgetAttention): boolean {
  if (!Number.isFinite(zoom) || zoom <= 0) return false;
  // Pulling away: the whole board goes, wherever each window sits.
  if (!wasFar) return zoom < LOD_FAR_ENTER;
  // Coming back, but not yet past the hysteresis gap.
  if (zoom < LOD_FAR_EXIT) return true;
  // Past it: only what is being looked at wakes. An unmeasured window wakes
  // too — an unknown is not a refusal.
  return attention === 'aside';
}

/**
 * The zoom at which a far-view icon is already the right size. Field call
 * (2026-08-26): the launcher's tiles read fine at 50% and stop being
 * identifiable below it.
 */
export const LOD_ICON_FULL = 0.5;

/**
 * The zoom at which the compensation STOPS following the wheel.
 *
 * A growing tile is not just a bigger tile: the launcher's grid is auto-filled,
 * so every size change can drop a column and rearrange every icon under the
 * cursor. Compensating all the way down meant the icons moved for the whole
 * length of a zoom-out, which is worse to use than an icon slightly too small
 * (field call 2026-08-28, Tony: "faut les figer"). Below this zoom the size is
 * held at the value it reached here and the grid stops moving for good.
 *
 * The cap that follows from it is LOD_ICON_FULL / this = 1.25. Anyone who wants
 * more has the launcher's own +/-, which is where a taste question belongs.
 */
export const LOD_ICON_FREEZE = 0.4;

/**
 * How much bigger a far-view icon must be drawn at this zoom to stay readable.
 *
 * In WORLD units, like the activity ring: the canvas paints the widget at
 * `zoom`, so an icon that should keep its apparent size has to grow as the
 * board pulls away. 1 at and above LOD_ICON_FULL — nothing to fix there — and
 * frozen at and below LOD_ICON_FREEZE, so the grid settles instead of
 * rearranging all the way down.
 */
export function farIconScale(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return 1;
  if (zoom >= LOD_ICON_FULL) return 1;
  return LOD_ICON_FULL / Math.max(zoom, LOD_ICON_FREEZE);
}
