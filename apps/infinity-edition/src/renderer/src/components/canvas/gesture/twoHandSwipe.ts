// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * twoHandSwipe — two OPEN hands moving together, decisively, switches the
 * canvas desktop (doc 95). The third gesture, and the one most likely to be
 * confused with the other two if it shared their trigger: pan is one hand
 * PINCHED, zoom is two hands PINCHED, so this one is deliberately two hands
 * OPEN — a human cannot be doing this and panning/zooming at the same
 * instant, by construction, not by a priority rule this module has to get
 * right.
 *
 * Distinguished from `twoHandZoom`'s "two open hands held still" (recenter,
 * driven through `holdToConfirm`) by MOTION rather than a different pose:
 * this one needs decisive travel within a short window, recenter needs the
 * opposite — near-zero travel sustained. A slow drift satisfies neither
 * (never confirms) rather than confirming a swipe by accident days after it
 * should have timed out.
 *
 * The travel-tracking itself is `swipeTracking.ts` (a plain x coordinate in,
 * a swipe intent out) — this module's own job is choosing WHICH x: the
 * midpoint of two open hands. `oneHandSwipe.ts` is the sibling that chooses
 * a single hand's x instead, for the doc 106 §18 remap.
 *
 * @module components/canvas/gesture/twoHandSwipe
 */
import type { HandObservation, HandSample, GestureConfig } from './gestureIntent';
import { stepSwipeTracking, initialSwipeTrackingState, type SwipeTrackingState, type SwipeTrackingIntent } from './swipeTracking';

export type TwoHandSwipeIntent = SwipeTrackingIntent;
export type TwoHandSwipeState = SwipeTrackingState;

export const initialTwoHandSwipeState = initialSwipeTrackingState;

/**
 * Both hands eligible AND known-open — an unmeasurable pinch is not "open",
 * it is unknown, and an unknown must not seed a swipe reference point.
 *
 * Exported: `gestureEngine.ts`'s recenter detector (two open hands held
 * STILL, rather than moved decisively) needs the exact same pair, so it
 * reuses this rather than re-deriving the same filter a second time.
 */
export function chooseTwoOpenHands(hands: HandSample[], cfg: GestureConfig): [HandSample, HandSample] | null {
  const eligible = hands.filter(
    h => Number.isFinite(h.x) && Number.isFinite(h.y) && h.confidence >= cfg.minConfidence
      && h.pinch !== null && Number.isFinite(h.pinch) && h.pinch >= cfg.pinchOpen,
  );
  if (eligible.length < 2) return null;
  eligible.sort((a, b) => b.confidence - a.confidence);
  const a = eligible[0];
  const b = eligible[1];
  if (!a || !b) return null;
  return [a, b];
}

/**
 * The single most confident OPEN hand — `oneHandSwipe.ts`'s and the one-hand
 * recenter's pair-of-one, same eligibility rule as `chooseTwoOpenHands`
 * (known-open, not merely "not currently pinched").
 */
export function chooseOneOpenHand(hands: HandSample[], cfg: GestureConfig): HandSample | null {
  const eligible = hands.filter(
    h => Number.isFinite(h.x) && Number.isFinite(h.y) && h.confidence >= cfg.minConfidence
      && h.pinch !== null && Number.isFinite(h.pinch) && h.pinch >= cfg.pinchOpen,
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => b.confidence - a.confidence);
  return eligible[0] ?? null;
}

/**
 * @param distanceThreshold - Midpoint travel (normalised frame units) that
 *   counts as a decisive swipe.
 * @param maxMs - The travel must cover `distanceThreshold` within this long
 *   of first being tracked, or it is read as a slow drift, not a swipe, and
 *   tracking resets (a fresh reference point, not a cancelled gesture — two
 *   hands held open and stationary is exactly `twoHandZoom`'s recenter pose,
 *   which this module has no opinion about).
 */
export function stepTwoHandSwipe(
  state: TwoHandSwipeState,
  obs: HandObservation,
  cfg: GestureConfig,
  distanceThreshold = 0.18,
  maxMs = 600,
): { state: TwoHandSwipeState; intent: TwoHandSwipeIntent } {
  const hands = chooseTwoOpenHands(obs.hands, cfg);
  const midX = hands ? (hands[0].x + hands[1].x) / 2 : null;
  return stepSwipeTracking(state, midX, obs.t, distanceThreshold, maxMs, cfg.staleMs);
}
