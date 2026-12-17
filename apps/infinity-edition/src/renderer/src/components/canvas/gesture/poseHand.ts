// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * poseHand — what the one-hand pose detectors share: which hand they read,
 * and how long an unreadable pose is forgiven.
 *
 * The V (twoFingerGesture), three fingers and the fist (heldPose) and the
 * old finger snap each had their own copy of both. gestureIntent keeps its own
 * `chooseHand` on purpose: a live pan follows the hand it holds, which these
 * poses do not need.
 *
 * Pure: no DOM, no clock.
 *
 * @module components/canvas/gesture/poseHand
 */
import type { HandObservation, HandSample } from './gestureIntent';

/**
 * How many frames a pose whose fingers cannot be read (`null`) is kept
 * before it ends. A finger half hidden for one frame is the tracker
 * blinking, not the human changing pose.
 */
export const UNKNOWN_GRACE_FRAMES = 3;

/**
 * The hand a one-hand pose is read on: the most confident one with a
 * readable position, at or above the confidence floor. Null when none.
 *
 * @param minConfidence - the same floor every detector reads hands against.
 */
export function mostConfidentHand(obs: HandObservation, minConfidence: number): HandSample | null {
  return handForPose(obs, minConfidence, () => false);
}

/** How a hand stands toward a pose: makes it, cannot be read, does not. */
export type PoseReading = boolean | null | undefined;

/**
 * The hand a pose is read on: a hand that MAKES the pose first, then a hand
 * whose fingers cannot be read, then any hand; the most confident within
 * each rank.
 *
 * 🚨 With a second hand resting in frame, the resting hand can be the more
 * confident one. Reading only the most confident hand then reads the hand
 * that does nothing, and the V or the three fingers are never seen
 * (verifier pass, 2026-10-01, T5).
 *
 * 🪤 Unknown ranks BELOW « makes the pose »: a resting hand whose fingers
 * blur reads unknown too, and ranked equal it could win a tie against the
 * hand doing the V (found by a test, 2026-10-01). Ranked above « does not »,
 * so a pose half hidden for a frame keeps its hand and its grace frames.
 *
 * @param read - the pose reading of a hand (`twoFingers`, `threeFingers`).
 */
export function handForPose(
  obs: HandObservation,
  minConfidence: number,
  read: (h: HandSample) => PoseReading,
): HandSample | null {
  const rank = (h: HandSample) => { const r = read(h); return r === true ? 2 : r === null ? 1 : 0; };
  let best: HandSample | null = null;
  for (const h of obs.hands) {
    if (!Number.isFinite(h.x) || !Number.isFinite(h.y) || h.confidence < minConfidence) continue;
    if (!best || rank(h) > rank(best) || (rank(h) === rank(best) && h.confidence > best.confidence)) best = h;
  }
  return best;
}
