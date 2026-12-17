// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * stillnessHold — "is this point holding still", decoupled from HOW the
 * point was obtained. `gestureEngine.ts`'s original recenter detector
 * computed a two-open-hands midpoint and checked its frame-to-frame velocity
 * inline; pulled out here so the ONE-hand variant (doc 106 §18) needs no
 * second copy of the same three lines of arithmetic — only a different
 * choice of which point to feed in.
 *
 * @module components/canvas/gesture/stillnessHold
 */

export interface StillnessState {
  last: { x: number; y: number } | null;
}

export function initialStillnessState(): StillnessState {
  return { last: null };
}

/**
 * @param point - This frame's reference point, or null when there is
 *   nothing to track (fewer hands than the pose needs, wrong pose). A null
 *   resets tracking — same "an absence cancels progress" rule every hold in
 *   this channel follows.
 * @param floor - Frame-to-frame travel below this (normalised units) counts
 *   as stillness.
 */
export function stepStillness(
  state: StillnessState,
  point: { x: number; y: number } | null,
  floor: number,
): { state: StillnessState; still: boolean } {
  if (!point) return { state: initialStillnessState(), still: false };
  const still = state.last !== null && Math.hypot(point.x - state.last.x, point.y - state.last.y) < floor;
  return { state: { last: point }, still };
}
