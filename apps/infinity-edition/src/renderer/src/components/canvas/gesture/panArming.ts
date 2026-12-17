// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * panArming — guards pan's grab-start against a pinch that was never
 * actually released.
 *
 * Field report (doc 106 §22): zooming in with two hands, then lowering one
 * of them, left the canvas panning uncontrollably afterward — "le drop et
 * deplace reste" (the drag stays). The cause: `gestureEngine.ts` only steps
 * the single-hand pan machine (`gestureIntent.ts`'s `stepGesture`) on a
 * frame the two-hand cluster does not own. The very first frame it regains
 * control, that machine has never seen this hand before — as far as it can
 * tell, a hand just appeared ALREADY PINCHED, which reads exactly like a
 * fresh, deliberate grab. It is not: the human pinched to zoom, not to pan,
 * and simply has not consciously opened their hand since.
 *
 * `gestureIntent.ts` itself stays untouched — its mutation-tested rule
 * ("not grabbing + pinch closed = grab-start") is correct and must stay
 * correct for a genuine session start with an already-pinched hand. This
 * module is a separate, parallel gate the ENGINE consults before honouring
 * that intent: armed by default, disarmed for the whole stretch the
 * two-hand cluster owns a frame, and re-armed only once the single hand is
 * seen genuinely OPEN, or is absent entirely (nothing left to carry over).
 * A pinch that merely reads UNKNOWN (occluded) does neither — an unknown is
 * not a release, so arming does not change on it either.
 *
 * @module components/canvas/gesture/panArming
 */

export interface ArmingState {
  /** Whether a fresh grab may start from an already-closed pinch. */
  armed: boolean;
}

export function initialArmingState(): ArmingState {
  return { armed: true };
}

export interface ArmingObservation {
  /** Whether THIS frame belongs to the two-hand cluster (zoom/recenter/
   *  swipe) — `gestureEngine.ts`'s own `twoHandOwnsThisFrame`. */
  twoHandOwnsFrame: boolean;
  /** Whether there is a single hand to read at all this frame. */
  handPresent: boolean;
  /** That hand's pinch reading, or `null` when unmeasurable. Ignored when
   *  `handPresent` is false. */
  pinch: number | null;
}

/**
 * Advance the gate by one frame.
 *
 * Pure and deterministic, same reason every other detector in this channel
 * is: exercised by tests with no camera, no engine, no wall clock.
 */
export function stepArming(state: ArmingState, obs: ArmingObservation, pinchOpen: number): ArmingState {
  if (obs.twoHandOwnsFrame) return { armed: false };
  if (!obs.handPresent) return { armed: true };
  if (obs.pinch !== null && Number.isFinite(obs.pinch) && obs.pinch >= pinchOpen) return { armed: true };
  return state;
}
