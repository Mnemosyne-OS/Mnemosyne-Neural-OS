// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * twoHandZoom — the second gesture: both hands pinched, spread apart or
 * brought together, scales the view. Same discipline as gestureIntent.ts
 * (which this module deliberately does not touch): a camera signal is a
 * MEASUREMENT, never an intention, and the gesture that engages it is a
 * DISCRETE, committed act — both hands pinch, not "two hands happened to be
 * in frame".
 *
 * Reuses gestureIntent's HandSample/HandObservation shapes and its
 * pinch/confidence thresholds (DEFAULT_GESTURE_CONFIG) rather than inventing
 * a second set of magic numbers nobody tuned — the same pinch that means
 * "grab" on one hand means "engage" on two.
 *
 * 🚨 The span is a Euclidean distance between two wrists, which is symmetric:
 * unlike gestureIntent's `chooseHand` (index 0 is not stable between frames,
 * so it MUST pick by confidence), swapping which hand is "first" changes
 * nothing about a distance between them. No hand-identity tracking is needed
 * here — that trap simply does not apply to this metric.
 *
 * @module components/canvas/gesture/twoHandZoom
 */
import type { HandObservation, HandSample, GestureConfig } from './gestureIntent';

export type TwoHandZoomIntent =
  | { kind: 'idle' }
  | { kind: 'zoom-start' }
  /** Multiplicative factor for THIS frame — ratio of the new span to the last
   *  one, raised to `cfg.gain` (see stepTwoHandZoom). 1 = unchanged. */
  | { kind: 'zoom-move'; factor: number }
  | { kind: 'zoom-end'; reason: 'released' | 'lost' | 'stale' };

export interface TwoHandZoomState {
  engaged: boolean;
  lastSpan: number | null;
  lastT: number | null;
  unknownSinceT: number | null;
  /** Since when a hand reads open during a live zoom, or null. */
  openSinceT: number | null;
}

/**
 * How long a hand must read open before a live zoom ends. Field report
 * 2026-10-01, « zoom saccadé, saute »: spreading the hands loosens a pinch
 * for a frame, the zoom ended at once, the one-hand pan took the frame, and
 * the zoom restarted on the next: a jump at each blink.
 */
export const ZOOM_RELEASE_GRACE_MS = 120;

export function initialTwoHandZoomState(): TwoHandZoomState {
  return { engaged: false, lastSpan: null, lastT: null, unknownSinceT: null, openSinceT: null };
}

/**
 * The two most confident hands, sorted by confidence — never "the first two
 * in the array" (gestureIntent's `chooseHand` comment applies here too, even
 * though the span itself does not care about their order).
 */
function chooseTwoHands(hands: HandSample[], minConfidence: number): [HandSample, HandSample] | null {
  const eligible = hands.filter(
    h => Number.isFinite(h.x) && Number.isFinite(h.y) && h.confidence >= minConfidence,
  );
  if (eligible.length < 2) return null;
  eligible.sort((a, b) => b.confidence - a.confidence);
  const a = eligible[0];
  const b = eligible[1];
  if (!a || !b) return null;
  return [a, b];
}

function span(a: HandSample, b: HandSample): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** End the gesture, resetting to a clean slate for the next one. */
function endZoom(reason: 'released' | 'lost' | 'stale'): { state: TwoHandZoomState; intent: TwoHandZoomIntent } {
  return { state: initialTwoHandZoomState(), intent: { kind: 'zoom-end', reason } };
}

/**
 * Advance the machine by one observation. Pure, like `stepGesture` — same
 * state in plus same observation gives the same result out, exercisable with
 * no camera and no wall clock.
 *
 * Reuses `GestureConfig` wholesale (pinch thresholds, confidence floor, the
 * unknown-pinch grace period, the stale timeout, `gain`) — a SPAN jitter
 * floor is the one thing this gesture needs that pan does not have a field
 * for, passed separately rather than growing gestureIntent's config with a
 * field pan never reads.
 *
 * @param spanJitterFloor - Below this fractional span CHANGE (e.g. 0.01 =
 *   1% of the normalised frame), a frame is tracker noise, not a spread —
 *   mirrors `jitterFloorPx`, in span-ratio terms since there are no screen
 *   pixels to measure against here.
 */
export function stepTwoHandZoom(
  state: TwoHandZoomState,
  obs: HandObservation,
  cfg: GestureConfig,
  spanJitterFloor = 0.01,
): { state: TwoHandZoomState; intent: TwoHandZoomIntent } {
  const hands = chooseTwoHands(obs.hands, cfg.minConfidence);

  // ── Fewer than two hands measurable this frame ───────────────────────────
  if (!hands) {
    if (state.engaged) return endZoom('lost');
    return { state: initialTwoHandZoomState(), intent: { kind: 'idle' } };
  }
  const [a, b] = hands;

  // ── A live zoom that has heard nothing usable for too long lets go ──────
  if (state.engaged && state.lastT !== null && obs.t - state.lastT > cfg.staleMs) {
    return endZoom('stale');
  }

  const pinchA = a.pinch;
  const pinchB = b.pinch;
  const bothMeasured = pinchA !== null && Number.isFinite(pinchA) && pinchB !== null && Number.isFinite(pinchB);

  // ── At least one pinch is unmeasurable ───────────────────────────────────
  if (!bothMeasured) {
    if (!state.engaged) {
      // 🚨 An unknown never STARTS a zoom, same rule as a single-hand grab.
      return { state: initialTwoHandZoomState(), intent: { kind: 'idle' } };
    }
    const since = state.unknownSinceT ?? obs.t;
    if (obs.t - since > cfg.unknownPinchGraceMs) return endZoom('stale');
    return { state: { ...state, lastT: obs.t, unknownSinceT: since, openSinceT: null }, intent: { kind: 'idle' } };
  }

  const currentSpan = span(a, b);

  // ── Not engaged: does BOTH pinch close this frame? ───────────────────────
  if (!state.engaged) {
    if (pinchA <= cfg.pinchClose && pinchB <= cfg.pinchClose) {
      // 🚨 zoom-start carries no factor — same reasoning as grab-start: the
      // first frame is the reference span, not a measurement of change.
      return {
        state: { engaged: true, lastSpan: currentSpan, lastT: obs.t, unknownSinceT: null, openSinceT: null },
        intent: { kind: 'zoom-start' },
      };
    }
    return { state: initialTwoHandZoomState(), intent: { kind: 'idle' } };
  }

  // ── Engaged: does EITHER hand's pinch open, for longer than a blink? ──
  if (pinchA >= cfg.pinchOpen || pinchB >= cfg.pinchOpen) {
    const openSince = state.openSinceT ?? obs.t;
    if (obs.t - openSince > ZOOM_RELEASE_GRACE_MS) return endZoom('released');
    // Held: the span is not read while a hand is open, the anchor stays.
    return { state: { ...state, lastT: obs.t, unknownSinceT: null, openSinceT: openSince }, intent: { kind: 'idle' } };
  }

  // ── Engaged, both still closed: measure the spread ───────────────────────
  if (state.lastSpan === null) {
    return { state: { ...state, lastSpan: currentSpan, lastT: obs.t, unknownSinceT: null, openSinceT: null }, intent: { kind: 'idle' } };
  }
  const ratio = currentSpan / state.lastSpan;
  if (Math.abs(ratio - 1) < spanJitterFloor) {
    // Below the floor this is the tracker breathing, not the hands moving.
    // Hold the anchor (lastSpan unchanged) so a slow spread accumulates
    // instead of being lost frame after frame — same trick as pan's
    // jitterFloorPx.
    return { state: { ...state, lastT: obs.t, unknownSinceT: null, openSinceT: null }, intent: { kind: 'idle' } };
  }
  const factor = Math.pow(ratio, cfg.gain);
  return {
    state: { ...state, lastSpan: currentSpan, lastT: obs.t, unknownSinceT: null, openSinceT: null },
    intent: { kind: 'zoom-move', factor },
  };
}
