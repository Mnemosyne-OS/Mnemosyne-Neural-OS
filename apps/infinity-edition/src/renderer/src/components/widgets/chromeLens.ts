// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chromeLens — how much the window buttons grow under the pointer when the
 * board is zoomed out.
 *
 * A title bar is drawn in WORLD pixels, so at 30% zoom the bug / minimize /
 * fullscreen / close buttons are 4-5 px glyphs on screen (field 2026-10-09:
 * "en vue far très loin, c'est difficile de voir les boutons"). Hovering the
 * title bar magnifies the button group back toward its real size, like a dock.
 *
 * Pure, no import: the factor is the only decision, the header only renders it.
 */

/** At or above this zoom the buttons are readable as drawn: no lens. */
export const LENS_ZOOM_THRESHOLD = 0.85;

/**
 * Ceiling of the magnification. Past it the group would cover most of a small
 * window's content, and at 10% zoom the plain inverse would ask for 10×.
 */
export const LENS_MAX = 3.5;

/**
 * The scale applied to the button group while the title bar is hovered.
 *
 * Inverse of the zoom (so the buttons come back to roughly their on-screen size
 * at 100%), clamped to [1, LENS_MAX]. A zoom that is unreadable (0, negative,
 * NaN) gets no lens: magnifying by a number nobody measured is worse than not
 * magnifying.
 */
export function chromeLensScale(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return 1;
  if (zoom >= LENS_ZOOM_THRESHOLD) return 1;
  return Math.min(LENS_MAX, Math.max(1, 1 / zoom));
}
