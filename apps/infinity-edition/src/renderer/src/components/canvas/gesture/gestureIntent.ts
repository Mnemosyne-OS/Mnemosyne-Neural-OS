// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureIntent — turns raw hand observations into COMMITTED canvas intents.
 *
 * This module is the whole design. The tracker (MediaPipe, or anything else)
 * is a detail behind {@link HandObservation}: it reports what it saw, it never
 * decides what it means. Keeping the decision here is what makes it provable
 * without a camera, and it is where every honesty rule lives.
 *
 * The rule that governs all the others: a camera signal is a MEASUREMENT, never
 * an intention. A hand that leaves the frame means "I can no longer see", not
 * "stop". A confidence below the floor means "I do not know where the hand is",
 * and the only correct answer to that is NOTHING — never the last known
 * position held one more frame, which is a coordinate nobody measured.
 *
 * The second rule comes from the canvas itself (doc 59 §6): movement the human
 * just caused is welcome, movement that arrives on its own is a nuisance. A
 * tracker jitters, so a continuous coupling of hand position to camera would
 * manufacture unsolicited movement forever. Hence a DISCRETE, committed act:
 * pinch closed = grab, release = drop, and nothing at all in between.
 *
 * ⚠️ NOTHING CALLS THIS YET, AND THAT IS ON PURPOSE. The hand tracker is not
 * in this build (Settings → Gestures says so on screen). This module and
 * canvasPan's `nudgeCanvasBy` are the two halves of the seam it will plug into;
 * the missing piece is one file turning landmarks into {@link HandObservation}.
 * A grep that finds only the test is therefore the expected result, not dead
 * code to delete.
 */

/** One hand as the tracker saw it. */
export interface HandSample {
  /**
   * Position in frame space, 0..1, top-left origin.
   *
   * 🚨 x is expected ALREADY MIRRORED by the source, so that moving the hand
   * right moves the intent right. The source knows whether its camera is a
   * selfie view; this module must not guess, and a guess that is wrong here
   * inverts every gesture in the app.
   */
  x: number;
  y: number;
  /** Tracker confidence, 0..1. */
  confidence: number;
  /**
   * Thumb-to-index distance, DEPTH-INVARIANT: divided by the hand's own palm
   * span and rescaled to a reference hand size, so the same gesture reads the
   * same whether you sit close to the camera or lean back. See
   * `handObservation.ts`'s REFERENCE_HAND_SCALE for the failure that forced
   * it — an open hand further from the camera used to read as PINCHED.
   *
   * 🎭 `null` means the tracker could not measure it (occluded fingers, hand
   * edge-on, or a palm too small to divide by). That is an UNKNOWN. It is not
   * "open" and it is not "pinched" — reading it as either is how a grab drops
   * itself or starts itself.
   */
  pinch: number | null;
  /**
   * The raw, un-normalised thumb-to-index distance, and the palm span it was
   * divided by.
   *
   * ⚠️ DIAGNOSTIC ONLY. No state machine in this channel may read these — the
   * decision is `pinch`, in one set of units, or nothing. They exist so the
   * test screen can print the measurement that would correct
   * REFERENCE_HAND_SCALE, instead of asking anyone to trust a constant nobody
   * has held in front of a camera.
   */
  rawPinch?: number | null;
  handScale?: number | null;
  /**
   * Index and middle extended, ring and pinky folded: the « two fingers »
   * pose that opens the pad held still and scrolls when it moves (doc 106
   * §29). Read from finger extension ratios, so it does not depend on the
   * distance to the camera nor on how the hand is turned.
   *
   * 🎭 `null` = could not tell (a finger occluded or half bent). Absent =
   * not computed. Neither is « not two fingers ».
   */
  twoFingers?: boolean | null;
  /**
   * Index, middle and ring extended, pinky folded: the pose that opens and
   * closes the app pad when held still (handObservation.threeFingersOf).
   * 🎭 Same three states as `twoFingers`.
   */
  threeFingers?: boolean | null;
  /**
   * All four fingers folded: the closed fist that closes the window in front
   * when held still (handObservation.fistOf). 🎭 Same three states.
   */
  fist?: boolean | null;
  /**
   * The index fingertip, mirrored like `x`/`y`. Always measured (one point,
   * no skeleton needed): the board's window grip aims with it, where the
   * drawn hand shows it (2026-10-01: aimed at the wrist, the grip never
   * appeared, the wrist being far below the finger on the corner).
   * 🎭 null = not measured.
   */
  tip?: { x: number; y: number } | null;
  /**
   * Thumb to MIDDLE fingertip, in the same palm-normalised units as `pinch`.
   * Printed by the test screen. 🎭 null = could not measure.
   */
  middlePinch?: number | null;
  /**
   * The twelve-number shape of the hand (shapeVector.ts, doc 106 §31.3).
   * Measured for the shape meter (lot 0); nothing acts on it yet.
   * 🎭 null = a point was missing.
   */
  shape?: number[] | null;
  /**
   * The full 21-point skeleton, mirrored like `x`. Present only while a
   * surface that DRAWS hands is mounted — absent is the normal state, and a
   * reader must treat it as "not being collected", never as "no hand".
   */
  landmarks?: HandPoint[];
}

/** One mirrored landmark, frame space. Non-finite coordinates are passed
 *  through as NaN rather than dropped, so an index into this array still
 *  means the same joint — a renderer skips them, it never re-numbers them. */
export interface HandPoint {
  x: number;
  y: number;
}

/** One analysed frame. A frame that was never analysed is not reported at all. */
export interface HandObservation {
  /** Monotonic milliseconds. */
  t: number;
  /** Every hand seen this frame. Empty = the tracker ran and saw none. */
  hands: HandSample[];
  /**
   * Hands the tracker returned and the face filter threw away this frame.
   * ABSENT when no face detector ran (nothing was filtered, nothing was
   * counted) — never 0 for "not measured".
   */
  droppedByFace?: number;
}

export type GestureIntent =
  /** Nothing to act on. Also what an unknown produces. */
  | { kind: 'idle' }
  /** A hand is tracked but not engaged — for the on-screen indicator only. */
  | { kind: 'tracking'; x: number; y: number }
  /** The pinch closed. Carries NO delta, on purpose. */
  | { kind: 'grab-start'; x: number; y: number }
  /** Move the camera by this many SCREEN pixels. */
  | { kind: 'grab-move'; dx: number; dy: number }
  /**
   * The grab is over, and WHY matters: only `released` is a deliberate act by
   * the human. A future "pinch to confirm" must never fire on `lost`/`stale`,
   * or a hand leaving the frame would commit whatever was under it.
   */
  | { kind: 'grab-end'; reason: 'released' | 'lost' | 'stale' };

export interface GestureConfig {
  /** Viewport, in screen px — deltas are expressed against it. */
  viewportW: number;
  viewportH: number;
  /**
   * Hand travel across the full frame, expressed in viewports. 1 = moving the
   * hand across the whole camera frame pans the plane by one screen width.
   */
  gain: number;
  /**
   * Below this, a hand is ignored. 🚨 It is read against the HANDEDNESS
   * score (handObservation.ts): how sure the model is the hand is a left or
   * a right one, never whether it sees a hand. MediaPipe has already dropped
   * hands it does not see before handing any back. That score is a two-way
   * choice, so it never falls under 0.5; at 0.6 a hand tracked perfectly but
   * classified with hesitation vanished (field report 2026-10-01: the right
   * hand would not validate).
   */
  minConfidence: number;
  /** Pinch closes at or below this. */
  pinchClose: number;
  /**
   * Pinch opens at or above this.
   *
   * ⚖️ Two thresholds, not one. With a single value the grab flickers on and
   * off while the fingers sit at the boundary, and on a canvas a flickering
   * grab is a plane that stutters under a hand that is holding still.
   */
  pinchOpen: number;
  /** Screen px below which a move is jitter, not a move. */
  jitterFloorPx: number;
  /** How long a live grab survives an unmeasurable pinch before giving up. */
  unknownPinchGraceMs: number;
  /** How long a live grab survives with no observation at all. */
  staleMs: number;
  /**
   * How long the pinch must read open before a live grab lets go, and how
   * long a live grab survives the hand missing from a frame (field report
   * 2026-10-01: the window and the board « décrochent » when the hand
   * turns). A turning hand misreads for a frame or two; a real release
   * stays open. While pending, nothing moves.
   */
  releaseHoldMs: number;
  /**
   * Largest believable per-frame travel, as a fraction of the frame.
   *
   * A bigger jump is not a fast hand, it is the tracker having re-acquired a
   * DIFFERENT hand under the same slot. Following it would throw the plane
   * across the world in one frame.
   */
  maxJumpPerStep: number;
}

export const DEFAULT_GESTURE_CONFIG: Omit<GestureConfig, 'viewportW' | 'viewportH'> = {
  gain: 1,
  minConfidence: 0.4,
  pinchClose: 0.045,
  pinchOpen: 0.075,
  jitterFloorPx: 2,
  unknownPinchGraceMs: 200,
  staleMs: 250,
  releaseHoldMs: 120,
  maxJumpPerStep: 0.25,
};

export interface GestureState {
  /** Whether a grab is live. */
  grabbing: boolean;
  /** Last accepted position, frame space. `null` when nothing is tracked. */
  lastX: number | null;
  lastY: number | null;
  /** Timestamp of the last observation we accepted. */
  lastT: number | null;
  /** When the pinch first became unmeasurable during a live grab. */
  unknownSinceT: number | null;
  /** When a live grab first read the pinch open, or lost its hand. */
  openSinceT?: number | null;
}

export function initialGestureState(): GestureState {
  return { grabbing: false, lastX: null, lastY: null, lastT: null, unknownSinceT: null };
}

/**
 * Pick the hand to follow.
 *
 * 🪤 Highest confidence, ties broken by position, never "the first in the
 * array": the tracker's ordering is not stable between frames, so taking
 * index 0 makes the followed hand swap silently when two are in view.
 *
 * 🚨 UNLESS A GRAB IS ALREADY LIVE, in which case the nearest hand to where
 * that grab last was wins instead. Confidence here is MediaPipe's handedness
 * score, which sits near 1.0 for every hand it sees at all and can order two
 * of them differently from one frame to the next. That was harmless while a
 * frame with two hands never reached this function; now that a live pan keeps
 * its frames whatever the other hand is doing (frameOwner.ts), following
 * "whichever is most confident this frame" would hand the grab to the OTHER
 * hand mid-pan — and `maxJumpPerStep`, doing exactly its job, would then end
 * the grab as `lost`. A pan that drops itself because a second hand was in
 * the room is the same class of bug as the one frameOwner exists to fix.
 *
 * ⚖️ Continuity applies only to a LIVE grab. With nothing held, the most
 * confident hand is the right answer and switching to it is not a loss.
 *
 * @param anchor - Where the live grab last was, or null when nothing is held.
 */
function chooseHand(
  hands: HandSample[],
  minConfidence: number,
  anchor: { x: number; y: number } | null,
): HandSample | null {
  let best: HandSample | null = null;
  let bestDistance = Infinity;
  for (const h of hands) {
    if (!Number.isFinite(h.x) || !Number.isFinite(h.y)) continue;
    if (!(h.confidence >= minConfidence)) continue;
    if (anchor) {
      const d = Math.hypot(h.x - anchor.x, h.y - anchor.y);
      // Ties broken by confidence, so two hands at the same distance still
      // resolve deterministically rather than by array order.
      if (d < bestDistance || (d === bestDistance && best !== null && h.confidence > best.confidence)) {
        best = h;
        bestDistance = d;
      }
      continue;
    }
    if (
      best === null ||
      h.confidence > best.confidence ||
      (h.confidence === best.confidence && (h.x < best.x || (h.x === best.x && h.y < best.y)))
    ) {
      best = h;
    }
  }
  return best;
}

/** End a live grab, resetting the tracking so the next one starts clean.
 *  Carries the hand it was reading, or null when there was none — the engine
 *  reads it for the arming gate and the cursor, and an end frame is exactly
 *  when "was there a hand at all" stops being obvious. */
function endGrab(
  reason: 'released' | 'lost' | 'stale',
  hand: HandSample | null = null,
): { state: GestureState; intent: GestureIntent; hand: HandSample | null } {
  return {
    state: { ...initialGestureState() },
    intent: { kind: 'grab-end', reason },
    hand,
  };
}

type GestureStep = { state: GestureState; intent: GestureIntent; hand: HandSample | null };

/** Where a live grab last was, so the hand it holds is followed; null with nothing held. */
function anchorOf(state: GestureState): { x: number; y: number } | null {
  // A live grab follows the hand it is holding — see chooseHand.
  return state.grabbing && state.lastX !== null && state.lastY !== null
    ? { x: state.lastX, y: state.lastY }
    : null;
}

// ── Nothing measurable this frame ────────────────────────────────────────
// 🚨 Not "the hand stopped". We do not know where it is, so we say nothing
// and, if a grab was live, we end it NAMED as lost rather than released.
function stepNoHand(state: GestureState, obs: HandObservation, cfg: GestureConfig): GestureStep {
  if (state.grabbing) {
    // A hand gone for a frame or two (turned edge-on) keeps the grab;
    // longer, it is lost, named.
    const since = state.openSinceT ?? obs.t;
    if (obs.t - since >= cfg.releaseHoldMs) return endGrab('lost');
    return { state: { ...state, openSinceT: since }, intent: { kind: 'idle' }, hand: null };
  }
  return { state: initialGestureState(), intent: { kind: 'idle' }, hand: null };
}

// ── An impossible jump is a different hand, not a fast one ───────────────
/** The answer to a jump, or null when the hand did not jump. */
function stepJump(state: GestureState, hand: HandSample, obs: HandObservation, cfg: GestureConfig): GestureStep | null {
  if (state.lastX !== null && state.lastY !== null) {
    const jump = Math.hypot(hand.x - state.lastX, hand.y - state.lastY);
    if (jump > cfg.maxJumpPerStep) {
      if (state.grabbing) return endGrab('lost', hand);
      // Not grabbing: adopt the new position without emitting a move.
      return {
        state: { ...initialGestureState(), lastX: hand.x, lastY: hand.y, lastT: obs.t },
        intent: { kind: 'tracking', x: hand.x, y: hand.y },
        hand,
      };
    }
  }
  return null;
}

// ── The pinch is unmeasurable ────────────────────────────────────────────
function stepUnknownPinch(state: GestureState, hand: HandSample, obs: HandObservation, cfg: GestureConfig): GestureStep {
  if (!state.grabbing) {
    // 🚨 An unknown never STARTS a grab.
    return {
      state: { ...state, lastX: hand.x, lastY: hand.y, lastT: obs.t, unknownSinceT: null },
      intent: { kind: 'tracking', x: hand.x, y: hand.y },
      hand,
    };
  }
  // A live grab holds through a brief occlusion — a single edge-on frame
  // dropping the window is worse than 200ms of a plane that does not move —
  // then gives up, named.
  const since = state.unknownSinceT ?? obs.t;
  if (obs.t - since > cfg.unknownPinchGraceMs) return endGrab('stale', hand);
  return {
    state: { ...state, lastT: obs.t, unknownSinceT: since },
    intent: { kind: 'idle' },
    hand,
  };
}

// ── Not grabbing: does the pinch close? ──────────────────────────────────
function stepClosing(next: GestureState, hand: HandSample, pinch: number, cfg: GestureConfig): GestureStep {
  if (pinch <= cfg.pinchClose) {
    // 🚨 grab-start carries NO delta. Closing a pinch moves the hand centroid
    // by itself, so emitting the first frame's movement throws the plane a
    // few dozen px at the exact moment the human commits. That single line
    // is the difference between "magic" and "unusable".
    return { state: { ...next, grabbing: true }, intent: { kind: 'grab-start', x: hand.x, y: hand.y }, hand };
  }
  return { state: next, intent: { kind: 'tracking', x: hand.x, y: hand.y }, hand };
}

// ── Grabbing: does the pinch open? ───────────────────────────────────────
// Open for a moment is a release; open for a frame is a hand turning.
function stepOpening(state: GestureState, hand: HandSample, obs: HandObservation, cfg: GestureConfig): GestureStep {
  const since = state.openSinceT ?? obs.t;
  if (obs.t - since >= cfg.releaseHoldMs) return endGrab('released', hand);
  return { state: { ...state, lastT: obs.t, unknownSinceT: null, openSinceT: since }, intent: { kind: 'idle' }, hand };
}

// ── Grabbing, still closed: move ─────────────────────────────────────────
function stepMove(state: GestureState, next: GestureState, hand: HandSample, obs: HandObservation, cfg: GestureConfig): GestureStep {
  if (state.lastX === null || state.lastY === null) {
    return { state: { ...next, grabbing: true }, intent: { kind: 'idle' }, hand };
  }
  const dx = (hand.x - state.lastX) * cfg.viewportW * cfg.gain;
  const dy = (hand.y - state.lastY) * cfg.viewportH * cfg.gain;
  if (Math.hypot(dx, dy) < cfg.jitterFloorPx) {
    // Below the floor this is the tracker breathing, not the human moving.
    // Hold the anchor so tiny movements accumulate instead of being lost.
    return { state: { ...state, lastT: obs.t, unknownSinceT: null, openSinceT: null }, intent: { kind: 'idle' }, hand };
  }
  return { state: { ...next, grabbing: true }, intent: { kind: 'grab-move', dx, dy }, hand };
}

/**
 * Advance the machine by one observation.
 *
 * Pure and deterministic: same state plus same observation gives the same
 * result, which is what lets the whole design be exercised in tests with no
 * camera, no DOM and no wall clock.
 */
export function stepGesture(
  state: GestureState,
  obs: HandObservation,
  cfg: GestureConfig,
): { state: GestureState; intent: GestureIntent; hand: HandSample | null } {
  const hand = chooseHand(obs.hands, cfg.minConfidence, anchorOf(state));
  if (!hand) return stepNoHand(state, obs, cfg);

  const jumped = stepJump(state, hand, obs, cfg);
  if (jumped) return jumped;

  // ── A live grab that has heard nothing for too long lets go ──────────────
  // The camera loop dying must not leave the plane grabbed forever.
  if (state.grabbing && state.lastT !== null && obs.t - state.lastT > cfg.staleMs) {
    return endGrab('stale', hand);
  }

  const pinch = hand.pinch;
  if (pinch === null || !Number.isFinite(pinch)) return stepUnknownPinch(state, hand, obs, cfg);

  const next: GestureState = {
    ...state,
    lastX: hand.x,
    lastY: hand.y,
    lastT: obs.t,
    unknownSinceT: null,
    openSinceT: null,
  };

  if (!state.grabbing) return stepClosing(next, hand, pinch, cfg);
  if (pinch >= cfg.pinchOpen) return stepOpening(state, hand, obs, cfg);
  return stepMove(state, next, hand, obs, cfg);
}
