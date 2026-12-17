// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbSizing — how big her orb is drawn in the room it was given.
 *
 * Its own module, and not an export from ChatFar.tsx: a .tsx that exports both
 * a component and a plain value breaks Fast Refresh for the whole screen, which
 * type-checks and tests green and only shows up as the dev server reloading
 * everything on every save.
 *
 * @module widgets/chat/orbSizing
 */

/** Below this she stops being recognisable at any distance. */
const ORB_MIN = 64;
/** Used until the box has been measured — one frame at most. */
const ORB_UNMEASURED = 140;
/**
 * Share of the box she may take. Width is the looser of the two because the
 * line under her needs height, not width.
 */
const ORB_W_SHARE = 0.55;
const ORB_H_SHARE = 0.5;
/**
 * @param box - The room available, in px. Zeroes mean "not measured yet".
 * @returns Her diameter in px.
 */
export function farOrbSize(box: { w: number; h: number }): number {
  const fromBox = Math.min(box.w * ORB_W_SHARE, box.h * ORB_H_SHARE);
  // `|| ORB_UNMEASURED` and not a zero test: a NaN box (a detached node) must
  // land on the fallback too, and a zero orb would be a widget that vanished.
  return Math.max(ORB_MIN, fromBox || ORB_UNMEASURED);
}


/**
 * Below this diameter the far view's icons (doc 59 §6.11) stop shrinking with
 * her: half the orb's rest size keeps a 26 px icon at 13 world px.
 */
const FAR_TOOLS_MIN_ORB = 84;

/**
 * How much the orb's ring row is scaled to sit under her in the far view.
 *
 * The row is drawn for an orb of `restSize` (the summoned orb, at screen
 * scale) and the far view's orb is whatever the window's handles made her, on
 * a plane painted at the board's zoom. Scaling the whole row by her size keeps
 * the proportions of the ring — icons, gap, arc — so it reads as the same row
 * on a bigger or smaller orb (doc 59 §6.7: what is drawn on the plane scales
 * with the box).
 *
 * @param orbPx - Her diameter in the far view (farOrbSize)
 * @param restSize - The diameter the row is drawn for (ORB_REST_SIZE)
 */
export function farToolsScale(orbPx: number, restSize: number): number {
  const d = Number.isFinite(orbPx) ? Math.max(orbPx, FAR_TOOLS_MIN_ORB) : FAR_TOOLS_MIN_ORB;
  return d / restSize;
}

/**
 * The room the far view's orb is sized in, once the top is kept for the shell's
 * title bar (doc 59 §6.11).
 *
 * The ring's row stands OVER the orb (doc 31 §14.10), and in a far view the
 * title bar fades in over the top of the window exactly when the row does (both
 * on hover). Sizing her in the box minus the bar, and laying her out under it,
 * keeps the row clear of the bar: with her height share at most one half, the
 * row's top edge sits at least a sixth of that room under the bar.
 *
 * An unmeasured box (zero) stays unmeasured, so farOrbSize still falls back;
 * a measured box shorter than the bar keeps one pixel, so it lands on the
 * smallest orb rather than on the unmeasured one.
 *
 * @param box - The far view's measured box
 * @param reserveTop - The height kept at the top (the title bar)
 */
export function farOrbRoom(box: { w: number; h: number }, reserveTop: number): { w: number; h: number } {
  return { w: box.w, h: box.h > 0 ? Math.max(1, box.h - reserveTop) : box.h };
}
