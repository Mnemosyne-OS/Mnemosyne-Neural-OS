// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * frameOwner — which cluster of gestures a given camera frame belongs to.
 *
 * 🚨 THE FIELD REPORT THIS EXISTS TO ANSWER: *"déplacement je me retrouve à
 * faire du zoom"*. Panning with one pinched hand, the plane would suddenly
 * start scaling. Two independent causes, one of them here:
 *
 *  1. The pinch was not depth-invariant, so a hand merely RESTING further
 *     back read as closed — fixed in `handObservation.ts`.
 *  2. `gestureEngine.handleResult` handed the frame to the two-hand cluster
 *     the instant a second hand was VISIBLE, whatever it was doing. Two
 *     confident hands was the whole test. A hand entering frame to scratch
 *     an ear ended the pan; if it also read as pinched, zoom engaged.
 *
 * The rules here are the second fix, pulled out of the engine because
 * arbitration between gestures is a DECISION and every decision in this
 * channel is exercised without a camera (gestureIntent.ts's own split).
 *
 * ═══ The four rules, in order ═══
 *
 *  1. A two-hand gesture already in flight keeps its frames — including the
 *     one where it lets go, so releasing one hand of a zoom is never read
 *     as "start something with the other".
 *  2. 🚨 A LIVE PAN IS EXCLUSIVE. Nothing takes a frame from a grab that is
 *     already moving the plane, unless the human deliberately holds an
 *     actionable two-hand pose for {@link INTERRUPT_FRAMES} — long enough
 *     that a stray hand, a misread frame, or a hand put down on the desk
 *     cannot do it. This is the rule that makes "one gesture, one action"
 *     true rather than aspirational.
 *  3. Two hands in a pose the cluster can actually ACT on, held for
 *     {@link COMMIT_FRAMES}, take the frame. "Can act on" reads the remap:
 *     two open hands are meaningless if the human moved both recenter and
 *     desktop-switch to one hand, and claiming the frame for them would
 *     starve the one-hand gestures that ARE assigned.
 *  4. Otherwise the single hand has it.
 *
 * ⚖️ Both thresholds are frame COUNTS, not milliseconds: this is consumed by
 * a per-detection loop whose cadence is the camera's, and a wall clock here
 * would need the caller to own a clock a pure function has no business
 * reading (the same reason `stepStillness` counts frames and `stepHold` is
 * handed `t`).
 *
 * @module components/canvas/gesture/frameOwner
 */

/** Consecutive frames an actionable two-hand pose must hold before it takes
 *  a frame nobody is using. ~100ms at 30fps: crisp enough that a deliberate
 *  two-hand pinch does not feel laggy, long enough that ONE misread frame
 *  cannot flip ownership. */
export const COMMIT_FRAMES = 3;

/**
 * Consecutive frames it must hold to interrupt a LIVE PAN. ~400ms at 30fps.
 *
 * ⚖️ Four times the price, because the two situations are not symmetric.
 * Taking a frame nobody is using costs nothing if it was wrong. Taking one
 * from a hand that is currently moving the plane is the exact complaint this
 * module answers, so it must be an act nobody performs by accident — while
 * still leaving the natural "I am panning, now I bring my other hand up to
 * zoom" reachable, which forbidding it outright would not.
 */
export const INTERRUPT_FRAMES = 12;

/** What one hand's pinch reading MEANS, against the thresholds in force.
 *  🎭 `unknown` is its own answer — never folded into open or closed, the
 *  rule gestureIntent.ts's docstring states and this module obeys. */
export type PinchState = 'closed' | 'open' | 'between' | 'unknown';

/** The pose two hands form TOGETHER. `null` when fewer than two hands are
 *  measurable this frame — an absence, not a pose. */
export type HandPairPose = 'bothClosed' | 'bothOpen' | 'mixed';

export interface FrameOwnerState {
  /** Consecutive frames the current actionable pose has been satisfied. */
  streak: number;
}

export function initialFrameOwnerState(): FrameOwnerState {
  return { streak: 0 };
}

export interface FrameOwnerObservation {
  /** A single-hand grab is moving the plane right now. */
  panLive: boolean;
  /**
   * A two-hand gesture is mid-flight: zoom engaged, a swipe tracking, or a
   * recenter hold accumulating.
   *
   * ⚠️ The caller must derive this ONLY from machines it stepped on a frame
   * the cluster actually owned. A zoom that engaged in the background while
   * the single hand had the frame would otherwise claim ownership on the
   * next one and walk straight past both commit windows — which is why
   * `gestureEngine` resets the two-hand machines whenever `single` wins.
   */
  twoHandLive: boolean;
  /** The two most confident hands' joint pose, or null for fewer than two. */
  pair: HandPairPose | null;
  /**
   * Whether two OPEN hands have anything to trigger under the current remap
   * (doc 106 §18). False when recenter AND desktop-switch have both been
   * moved to one hand: the pose is then decoration, and letting it take the
   * frame would silently disable the one-hand gestures the human chose.
   */
  twoHandOpenUseful: boolean;
}

export type FrameOwner = 'single' | 'twoHand';

export interface FrameOwnerResult {
  state: FrameOwnerState;
  owner: FrameOwner;
  /**
   * Whether this frame's pose is one the cluster could act on, regardless of
   * whether it has held long enough to win.
   *
   * The engine uses it for one thing the ownership answer cannot express: a
   * FRESH grab must not start on a frame where a two-hand pose is already
   * forming. Without it, pinching both hands at the same instant starts a
   * pan for the length of the commit window before the zoom it was always
   * meant to be takes over.
   */
  pairActionable: boolean;
}

/** One pinch reading against the thresholds actually in force — the same
 *  three-way answer everywhere, so a screen explaining the engine and the
 *  engine itself can never disagree about what "closed" means. */
export function pinchStateOf(
  pinch: number | null | undefined,
  pinchClose: number,
  pinchOpen: number,
): PinchState {
  if (pinch === null || pinch === undefined || !Number.isFinite(pinch)) return 'unknown';
  if (pinch <= pinchClose) return 'closed';
  if (pinch >= pinchOpen) return 'open';
  return 'between';
}

/**
 * The joint pose of two hands.
 *
 * 🎭 Anything involving an `unknown` is `mixed`, never a guess in either
 * direction: a pose the tracker could only half read is not a pose, and
 * `mixed` is precisely the answer that lets neither cluster claim the frame
 * on it.
 */
export function pairPoseOf(a: PinchState, b: PinchState): HandPairPose {
  if (a === 'closed' && b === 'closed') return 'bothClosed';
  if (a === 'open' && b === 'open') return 'bothOpen';
  return 'mixed';
}

/**
 * Advance the arbiter by one frame.
 *
 * Pure and deterministic, like every other detector in this channel: same
 * state plus same observation gives the same answer, with no camera, no DOM
 * and no wall clock.
 */
export function stepFrameOwner(
  state: FrameOwnerState,
  obs: FrameOwnerObservation,
): FrameOwnerResult {
  const pairActionable =
    obs.pair === 'bothClosed' || (obs.pair === 'bothOpen' && obs.twoHandOpenUseful);

  // The streak counts the pose, and only the pose — it must keep growing
  // while the cluster already owns the frame, or a gesture that briefly goes
  // idle would have to re-earn ownership from zero mid-use.
  const streak = pairActionable ? state.streak + 1 : 0;
  const next: FrameOwnerState = { streak };

  // ── 1. A gesture in flight keeps its frames, including the last one ─────
  if (obs.twoHandLive) return { state: next, owner: 'twoHand', pairActionable };

  // ── 2. A live pan is exclusive, at a deliberate price ───────────────────
  if (obs.panLive) {
    return {
      state: next,
      owner: streak >= INTERRUPT_FRAMES ? 'twoHand' : 'single',
      pairActionable,
    };
  }

  // ── 3. An actionable pose, held ─────────────────────────────────────────
  if (streak >= COMMIT_FRAMES) return { state: next, owner: 'twoHand', pairActionable };

  // ── 4. Nothing else is happening ────────────────────────────────────────
  return { state: next, owner: 'single', pairActionable };
}
