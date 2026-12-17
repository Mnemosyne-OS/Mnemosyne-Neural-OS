// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * swipeTracking — "decisive travel within a short window", decoupled from
 * WHOSE position is travelling. `twoHandSwipe.ts` tracks a two-hand
 * midpoint; the one-hand desktop-switch alternative (doc 106 §18) tracks a
 * single open hand. Both are the same three rules over a single x
 * coordinate, pulled out here so the second pose does not re-derive them.
 *
 * @module components/canvas/gesture/swipeTracking
 */

export interface SwipeTrackingState {
  tracking: boolean;
  originX: number | null;
  since: number | null;
  lastT: number | null;
}

export function initialSwipeTrackingState(): SwipeTrackingState {
  return { tracking: false, originX: null, since: null, lastT: null };
}

export type SwipeTrackingIntent =
  | { kind: 'idle' }
  | { kind: 'swipe'; direction: 1 | -1 };

/**
 * @param x - This frame's reference x, or null when the pose is not
 *   currently satisfied (fewer hands than needed, wrong pose) — resets
 *   tracking, same as every other gesture's "an absence cancels" rule.
 * @param distanceThreshold - Travel (normalised units) that counts as decisive.
 * @param maxMs - `distanceThreshold` must be covered within this long of
 *   first being tracked, or it reads as a slow drift and tracking restarts
 *   from the current position rather than staying silent forever.
 * @param staleMs - No observation at all for this long also restarts tracking.
 */
export function stepSwipeTracking(
  state: SwipeTrackingState,
  x: number | null,
  t: number,
  distanceThreshold: number,
  maxMs: number,
  staleMs: number,
): { state: SwipeTrackingState; intent: SwipeTrackingIntent } {
  if (x === null) {
    return { state: initialSwipeTrackingState(), intent: { kind: 'idle' } };
  }

  if (state.tracking && state.lastT !== null && t - state.lastT > staleMs) {
    return { state: { tracking: true, originX: x, since: t, lastT: t }, intent: { kind: 'idle' } };
  }

  if (!state.tracking) {
    return { state: { tracking: true, originX: x, since: t, lastT: t }, intent: { kind: 'idle' } };
  }

  const since = state.since ?? t;
  if (t - since > maxMs) {
    return { state: { tracking: true, originX: x, since: t, lastT: t }, intent: { kind: 'idle' } };
  }

  const travel = x - (state.originX ?? x);
  if (Math.abs(travel) >= distanceThreshold) {
    return { state: initialSwipeTrackingState(), intent: { kind: 'swipe', direction: travel > 0 ? 1 : -1 } };
  }

  return { state: { ...state, lastT: t }, intent: { kind: 'idle' } };
}
