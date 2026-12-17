// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * contextMenuPlacement — where a right-click menu may sit, and how tall it may
 * be. Pure arithmetic, no DOM: the shell measures, this decides.
 *
 * Two rules, and the second is the one that was missing. Clamping the POSITION
 * keeps a menu on screen only while it is shorter than the screen; a menu that
 * is taller has no position that fits, and the clamp silently gives up (the
 * bottom rows fall off with nothing to scroll). So the height is capped too,
 * and the shell scrolls past the cap.
 *
 * 🎭 A cap is not a promise that everything is visible AT ONCE — it is the
 * promise that everything is REACHABLE. Those are different claims, and only
 * the second one can be kept on a short window.
 */

/** Breathing room between the menu and every edge of the viewport. */
export const VIEWPORT_MARGIN = 8;

export interface MenuBox {
  left: number;
  top: number;
  /** The tallest the menu may render; beyond it, the shell scrolls. */
  maxHeight: number;
}

/**
 * The tallest a menu may ever be on this viewport, cap included.
 * `viewportTop` is where the usable area starts: the title bar's bottom edge.
 */
export function menuMaxHeight(viewportH: number, margin = VIEWPORT_MARGIN, viewportTop = 0): number {
  return Math.max(0, viewportH - viewportTop - 2 * margin);
}

export function placeContextMenu({
  x, y, width, height, viewportW, viewportH, margin = VIEWPORT_MARGIN, viewportTop = 0,
}: {
  x: number;
  y: number;
  width: number;
  /** Measured height, or an estimate before the first paint. */
  height: number;
  viewportW: number;
  viewportH: number;
  margin?: number;
  /**
   * 🚨 The title bar's bottom edge (`titleBarBottom()`). The title bar is the
   * window's native drag region: Windows takes every click in it before the
   * page sees one, whatever is painted on top. A tall menu clamped to the top
   * margin put its first rows there, and they could not be clicked.
   */
  viewportTop?: number;
}): MenuBox {
  // Both axes: sit where asked, but never past the far margin and never before
  // the near one. The lower bound also settles the too-tall case on its own —
  // a menu taller than the cap can only start at the top margin, so no extra
  // clamp against the CAPPED height is needed (measured: it is unobservable).
  const clamp = (v: number, far: number, near: number) => Math.max(near, Math.min(v, Math.max(near, far)));
  return {
    left: clamp(x, viewportW - width - margin, margin),
    top: clamp(y, viewportH - height - margin, viewportTop + margin),
    maxHeight: menuMaxHeight(viewportH, margin, viewportTop),
  };
}
