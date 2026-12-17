// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * fistGesture — a closed fist held still closes the window in front.
 *
 * Field report 2026-10-01: the finger snap never closed anything. A snap
 * lasts under a tenth of a second, the camera sees it blurred between two
 * frames, and three rounds of thresholds did not change that. Tony chose
 * « poing fermé ferme fenêtre »: a pose the camera reads well, held still
 * like three fingers (heldPose.ts).
 *
 * 🚨 A thumb ON the index is a pinch, never a fist (field report the same
 * evening: « sélection marche plus »). A pinching hand curls its other
 * fingers too, so it read as a fist, and the fist took the hand before the
 * pinch could start a pan or a select.
 *
 * 🚨 Closing only hides the window: its state is kept and the dock reopens
 * it as it was. A false fist costs a click, never data.
 *
 * @module components/canvas/gesture/fistGesture
 */
import type { HandObservation, HandSample } from './gestureIntent';
import { stepHeldPose, initialHeldPoseState, heldPoseActive, type HeldPoseState } from './heldPose';

/** How long the fist must stay still to close the window. */
export const FIST_HOLD_MS = 600;

export type FistState = HeldPoseState;
export type FistIntent = { kind: 'none' } | { kind: 'holding'; progress: number } | { kind: 'close' };

export const initialFistState = initialHeldPoseState;
/** True while a fist is being followed (it owns the hand). */
export const fistActive = heldPoseActive;

/**
 * Advance one frame.
 *
 * @param pinchClose - the pinch threshold in force: at or under it, the
 *   thumb is on the index and the hand is pinching.
 */
export function stepFist(
  state: FistState,
  obs: HandObservation,
  minConfidence: number,
  pinchClose: number,
): { state: FistState; intent: FistIntent } {
  const read = (h: HandSample) =>
    typeof h.pinch === 'number' && Number.isFinite(h.pinch) && h.pinch <= pinchClose ? false : h.fist;
  const r = stepHeldPose(state, obs, minConfidence, read, FIST_HOLD_MS);
  return { state: r.state, intent: r.step.kind === 'fired' ? { kind: 'close' } : r.step };
}
