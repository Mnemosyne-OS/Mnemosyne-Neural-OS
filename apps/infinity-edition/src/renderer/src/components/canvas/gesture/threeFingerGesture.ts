// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * threeFingerGesture — the « three fingers » pose held still opens or closes
 * the app pad (doc 106 §29, split from the V on 2026-10-01).
 *
 * Field report: scrolling and opening the pad were confused, and the scroll
 * was not recognised. The V did both, told apart by a 600 ms
 * timer: a hand raised and then moved was usually still long enough to open
 * the pad first, and the scroll was lost. Tony chose two poses: the V
 * scrolls, three fingers open the pad.
 *
 * The hold itself (still, once, unknown forgiven) is heldPose.ts, shared with
 * the closed fist.
 *
 * @module components/canvas/gesture/threeFingerGesture
 */
import type { HandObservation } from './gestureIntent';
import {
  stepHeldPose, initialHeldPoseState, heldPoseActive, HELD_STILL_TRAVEL, UNKNOWN_GRACE_FRAMES,
  type HeldPoseState,
} from './heldPose';

export { UNKNOWN_GRACE_FRAMES };

/** How long the pose must stay still to toggle the pad. */
export const PAD_HOLD_MS = 600;
/** Travel (fraction of the frame) that restarts the hold. */
export const PAD_STILL_TRAVEL = HELD_STILL_TRAVEL;

export type ThreeFingerState = HeldPoseState;

/** What one frame of the pose asks for: nothing, progress, or the toggle. */
export type ThreeFingerIntent =
  | { kind: 'none' }
  /** Held still; `progress` 0..1 toward the toggle. */
  | { kind: 'holding'; progress: number }
  | { kind: 'pad' };

/** No pose followed. */
export const initialThreeFingerState = initialHeldPoseState;

/** True while a three-finger pose is being followed (it owns the hand). */
export const threeFingerActive = heldPoseActive;

/** Advance one frame. */
export function stepThreeFinger(
  state: ThreeFingerState,
  obs: HandObservation,
  minConfidence: number,
): { state: ThreeFingerState; intent: ThreeFingerIntent } {
  const r = stepHeldPose(state, obs, minConfidence, h => h.threeFingers, PAD_HOLD_MS);
  return { state: r.state, intent: r.step.kind === 'fired' ? { kind: 'pad' } : r.step };
}
