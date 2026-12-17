// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Context-menu geometry for the image gallery.
 *
 * Lives outside ImageGalleryWidget.tsx on purpose: a .tsx that exports both a
 * component and a plain value is refused by React Fast Refresh, and the whole
 * import tree above it then reloads on every save.
 */

/**
 * Pulls a context menu back inside the box that clips it.
 *
 * Exported and pure because jsdom reports every offset/client size as 0: a DOM
 * test would assert the clamp against a zero-sized world and prove nothing. The
 * arithmetic is the feature, so the arithmetic is what is tested.
 *
 * @param point - Where the user right-clicked, in box-local coordinates
 * @param menu - The menu's measured size
 * @param box - The clipping box's inner size
 * @param pad - Breathing room kept on every edge
 * @returns The corrected top-left, never negative
 */
export function clampMenuIntoBox(
  point: { x: number; y: number },
  menu: { w: number; h: number },
  box: { w: number; h: number },
  pad = 4,
): { x: number; y: number } {
  // Math.max LAST: in a box too small to hold the menu, the min() term goes
  // negative, and a menu pinned off the top-left corner is worse than one
  // cropped at the bottom.
  return {
    x: Math.max(pad, Math.min(point.x, box.w - menu.w - pad)),
    y: Math.max(pad, Math.min(point.y, box.h - menu.h - pad)),
  };
}
