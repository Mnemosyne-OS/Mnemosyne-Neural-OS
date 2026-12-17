// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * heldPose — a hand pose held still fires once (doc 106).
 *
 * Shared by the two one-shot poses: three fingers toggle the pad
 * (threeFingerGesture.ts) and the closed fist closes the front window
 * (fistGesture.ts, 2026-10-01: the finger snap was never seen by the camera,
 * Tony chose « poing fermé ferme fenêtre »). Two copies of « held, still,
 * once » would drift.
 *
 * 🚨 Fires ONCE per pose (latched until the pose changes), so the pose that
 * just fired does not fire again a frame later.
 *
 * 🚨 A hand that drifts more than {@link HELD_STILL_TRAVEL} restarts the
 * hold: a pose passed through on the way to another is not a request.
 *
 * 🎭 An unknown reading is forgiven for {@link UNKNOWN_GRACE_FRAMES} frames:
 * a finger half hidden for one frame is the tracker blinking, not the human
 * changing pose.
 *
 * Pure and deterministic: no DOM, no clock.
 *
 * @module components/canvas/gesture/heldPose
 */
import type { HandObservation, HandSample } from './gestureIntent';
import { handForPose, UNKNOWN_GRACE_FRAMES } from './poseHand';

export { UNKNOWN_GRACE_FRAMES };

/** Travel (fraction of the frame) that restarts the hold. */
export const HELD_STILL_TRAVEL = 0.05;

/** Where the pose is: none, holding still, or already fired. */
export interface HeldPoseState {
  /** Where the current hold started, or null when no pose is followed. */
  anchorX: number | null;
  anchorY: number;
  since: number;
  mode: 'idle' | 'holding' | 'fired';
  unknownFrames: number;
}

/** What one frame asks for: nothing, progress, or the action. */
export type HeldPoseStep =
  | { kind: 'none' }
  /** Held still; `progress` 0..1 toward firing. */
  | { kind: 'holding'; progress: number }
  | { kind: 'fired' };

/** No pose followed. */
export function initialHeldPoseState(): HeldPoseState {
  return { anchorX: null, anchorY: 0, since: 0, mode: 'idle', unknownFrames: 0 };
}

/** True while a pose is being followed (it owns the hand). */
export function heldPoseActive(state: HeldPoseState): boolean {
  return state.anchorX !== null;
}

/**
 * Advance one frame.
 *
 * @param read - the pose reading of a hand (`threeFingers`, `fist`).
 * @param holdMs - how long the pose must stay still to fire.
 */
export function stepHeldPose(
  state: HeldPoseState,
  obs: HandObservation,
  minConfidence: number,
  read: (h: HandSample) => boolean | null | undefined,
  holdMs: number,
): { state: HeldPoseState; step: HeldPoseStep } {
  const hand = handForPose(obs, minConfidence, read);
  const pose = hand ? read(hand) : false;

  if (pose === null || pose === undefined) {
    if (state.anchorX === null) return { state, step: { kind: 'none' } };
    const unknownFrames = state.unknownFrames + 1;
    if (unknownFrames > UNKNOWN_GRACE_FRAMES) return { state: initialHeldPoseState(), step: { kind: 'none' } };
    return { state: { ...state, unknownFrames }, step: { kind: 'none' } };
  }

  if (!pose || !hand) return { state: initialHeldPoseState(), step: { kind: 'none' } };

  if (state.anchorX === null) {
    return {
      state: { anchorX: hand.x, anchorY: hand.y, since: obs.t, mode: 'holding', unknownFrames: 0 },
      step: { kind: 'holding', progress: 0 },
    };
  }

  const base = { ...state, unknownFrames: 0 };
  if (state.mode === 'fired') return { state: base, step: { kind: 'none' } };

  // Moved too far: the hold starts again from here.
  if (Math.hypot(hand.x - state.anchorX, hand.y - state.anchorY) > HELD_STILL_TRAVEL) {
    return {
      state: { ...base, anchorX: hand.x, anchorY: hand.y, since: obs.t, mode: 'holding' },
      step: { kind: 'holding', progress: 0 },
    };
  }

  const held = obs.t - state.since;
  if (held >= holdMs) return { state: { ...base, mode: 'fired' }, step: { kind: 'fired' } };
  return { state: base, step: { kind: 'holding', progress: held / holdMs } };
}
