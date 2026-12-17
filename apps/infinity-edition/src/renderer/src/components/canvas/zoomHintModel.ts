// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * When to offer the "Ctrl + wheel to zoom out" hint.
 *
 * A person who clicks the same spot again and again is usually stuck: zoomed
 * in on a window that fills the screen, with no plane left to grab. The one
 * gesture that gets them out is Ctrl + wheel, and nothing on screen says so.
 * A burst of presses in one place is the signal; a single double-click is not.
 *
 * Pure, so the rule is testable without a DOM.
 */

/** Presses needed inside the window to count as "stuck". */
export const BURST_PRESSES = 5;
/** How far back a press still counts, in ms. */
export const BURST_WINDOW_MS = 2500;
/** How far from the latest press an earlier one may land and still count, in px. */
export const BURST_RADIUS_PX = 90;
/** After the hint shows, presses during this time do not dismiss it (the burst is still landing). */
export const DISMISS_GRACE_MS = 1200;
/** The hint leaves on its own after this long. */
export const HINT_TTL_MS = 9000;

/** localStorage key: set once the person said "don't show again" or used Ctrl + wheel. */
export const ZOOM_HINT_OFF_KEY = 'mnemo:zoom-hint-off';

export interface Press { t: number; x: number; y: number }

/**
 * Record one press and say whether it completes a burst.
 * Returns the trimmed history to keep (only presses still inside the window).
 */
export function notePress(history: readonly Press[], press: Press): { history: Press[]; burst: boolean } {
  const recent = history.filter(p => press.t - p.t <= BURST_WINDOW_MS && press.t >= p.t);
  recent.push(press);
  const near = recent.filter(p => Math.hypot(p.x - press.x, p.y - press.y) <= BURST_RADIUS_PX);
  const burst = near.length >= BURST_PRESSES;
  // A burst consumes its presses, so the hint is not re-armed by the very next click.
  return { history: burst ? [] : recent, burst };
}

/** True when the press landed in a surface that legitimately takes rapid clicks (the arcade game). */
export function isRapidClickSurface(target: EventTarget | null): boolean {
  const el = target as Element | null;
  return !!el && typeof el.closest === 'function' && !!el.closest('[data-arcade-active]');
}

export interface Box { left: number; top: number; right: number; bottom: number }

/** How far a window may spill past the visible canvas before it counts as cut off, in px. */
export const CUT_OFF_MARGIN_PX = 24;

/**
 * True when a window spills past the visible canvas on any side: part of it is
 * out of sight, and zooming out is how to see it whole.
 */
export function isCutOff(win: Box, view: Box, margin = CUT_OFF_MARGIN_PX): boolean {
  return win.left < view.left - margin
    || win.top < view.top - margin
    || win.right > view.right + margin
    || win.bottom > view.bottom + margin;
}
