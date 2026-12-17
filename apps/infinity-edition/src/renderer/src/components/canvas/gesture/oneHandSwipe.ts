// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * oneHandSwipe — the one-handed alternative to `twoHandSwipe.ts` (doc 106
 * §18's remapping): a single OPEN hand moved decisively switches the canvas
 * desktop, for anyone who finds committing both hands to a swipe awkward.
 *
 * Same travel math as `twoHandSwipe.ts` (`swipeTracking.ts`, shared) — the
 * only difference between the two files is WHICH x is fed in: a two-hand
 * midpoint there, one hand's own x here.
 *
 * @module components/canvas/gesture/oneHandSwipe
 */
import type { HandObservation, GestureConfig } from './gestureIntent';
import { stepSwipeTracking, initialSwipeTrackingState, type SwipeTrackingState, type SwipeTrackingIntent } from './swipeTracking';
import { chooseOneOpenHand } from './twoHandSwipe';

export type OneHandSwipeIntent = SwipeTrackingIntent;
export type OneHandSwipeState = SwipeTrackingState;

export const initialOneHandSwipeState = initialSwipeTrackingState;

export function stepOneHandSwipe(
  state: OneHandSwipeState,
  obs: HandObservation,
  cfg: GestureConfig,
  distanceThreshold = 0.18,
  maxMs = 600,
): { state: OneHandSwipeState; intent: OneHandSwipeIntent } {
  const hand = chooseOneOpenHand(obs.hands, cfg);
  return stepSwipeTracking(state, hand?.x ?? null, obs.t, distanceThreshold, maxMs, cfg.staleMs);
}
