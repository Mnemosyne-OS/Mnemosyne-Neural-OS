// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * twoFingerGesture — the « two fingers » pose (the V) scrolls (doc 106 §29).
 *
 * Until 2026-10-01 the same pose also opened the app pad when held still for
 * 600 ms. Field report: scrolling and opening the pad were confused, and the
 * scroll was not recognised. A hand raised and then moved was still
 * long enough to open the pad first. The pad now has its own pose (three
 * fingers, threeFingerGesture.ts) and the V only scrolls.
 *
 * The pose starts « waiting »: it owns the hand (nothing else reads it) but
 * sends nothing until the hand has travelled {@link SCROLL_START} vertically.
 * After that it scrolls for as long as the pose lasts, pauses included.
 *
 * 🎭 An unknown (`twoFingers: null`) neither starts nor ends the pose for
 * {@link UNKNOWN_GRACE_FRAMES} frames: a finger half hidden for one frame is
 * the tracker blinking, not the human changing pose. A certain « not two
 * fingers » ends it at once.
 *
 * 🧲 The clutch (field report 2026-10-01: « un scroll long demande de
 * refermer les doigts pour garder l'emplacement, puis rouvrir pour récupérer
 * de la distance »). Like a mouse lifted off the desk: fold the fingers,
 * bring the hand back, raise the V again. A V raised within
 * {@link SCROLL_CLUTCH_MS} of a scroll RESUMES it: no travel to wait for.
 * The engine keeps the hand meanwhile (nothing pans, nothing closes).
 *
 * Pure and deterministic like every other detector here: no DOM, no clock.
 *
 * @module components/canvas/gesture/twoFingerGesture
 */
import type { HandObservation } from './gestureIntent';
import { handForPose, UNKNOWN_GRACE_FRAMES } from './poseHand';

export { UNKNOWN_GRACE_FRAMES };

/**
 * Vertical travel (fraction of the frame) that turns the pose into a scroll.
 * Halved from 0.04 on 2026-10-01: with no pad to tell apart any more, the
 * only thing this guards is the tremble of a hand that just raised the V.
 */
export const SCROLL_START = 0.02;
/**
 * While scrolling, hand travel under this (fraction of the frame) since the
 * last emitted step is held back, not sent: a hand held still trembles by a
 * few thousandths of the frame, and at sensitivity 2.2 each thousandth is
 * about 3 px of page. Slow travel still adds up past it and scrolls.
 */
export const SCROLL_DEADZONE = 0.004;
/**
 * How long after the last scrolling frame the fingers may stay folded while
 * the hand comes back: a V raised again within it resumes the scroll at
 * once, and the engine lets nothing else read the hand meanwhile.
 */
export const SCROLL_CLUTCH_MS = 1000;


/** Where the V is in its life: none, waiting for the hand to move, scrolling. */
export interface TwoFingerState {
  /** Where the pose started, or null when no pose is being followed. */
  anchorY: number | null;
  lastY: number;
  since: number;
  mode: 'idle' | 'waiting' | 'scrolling';
  unknownFrames: number;
  /** Time of the last frame spent scrolling, or null: the clutch reads it. */
  lastScrollT: number | null;
}

/** What one frame of the V asks for: nothing, or a scroll by `dy`. */
export type TwoFingerIntent =
  | { kind: 'none' }
  /** Scroll by this many FRAME units (a fraction of the frame height):
   *  positive = the hand went UP = the content scrolls further down, like two
   *  fingers on a trackpad. */
  | { kind: 'scroll'; dy: number };

/** No pose followed. */
export function initialTwoFingerState(): TwoFingerState {
  return { anchorY: null, lastY: 0, since: 0, mode: 'idle', unknownFrames: 0, lastScrollT: null };
}

/** True while the fingers are folded between two strokes of a long scroll. */
export function scrollClutched(state: TwoFingerState, t: number): boolean {
  return state.anchorY === null && state.lastScrollT !== null && t - state.lastScrollT <= SCROLL_CLUTCH_MS;
}

/** Back to « no pose », keeping when the last scroll was (the clutch). */
function released(state: TwoFingerState): TwoFingerState {
  return { ...initialTwoFingerState(), lastScrollT: state.lastScrollT };
}


/**
 * Advance one frame.
 *
 * @param minConfidence - the same floor every detector reads hands against.
 */
export function stepTwoFinger(
  state: TwoFingerState,
  obs: HandObservation,
  minConfidence: number,
): { state: TwoFingerState; intent: TwoFingerIntent } {
  const hand = handForPose(obs, minConfidence, h => h.twoFingers);
  const pose = hand ? hand.twoFingers : false;

  if (pose === null || pose === undefined) {
    // Unknown: keep the pose alive for a few frames, change nothing else.
    if (state.anchorY === null) return { state, intent: { kind: 'none' } };
    const unknownFrames = state.unknownFrames + 1;
    if (unknownFrames > UNKNOWN_GRACE_FRAMES) return { state: released(state), intent: { kind: 'none' } };
    return { state: { ...state, unknownFrames }, intent: { kind: 'none' } };
  }

  if (!pose || !hand) return { state: released(state), intent: { kind: 'none' } };

  // A new pose waits for the hand to move, unless it resumes a clutched scroll.
  if (state.anchorY === null) {
    const resume = scrollClutched(state, obs.t);
    return {
      state: {
        anchorY: hand.y, lastY: hand.y, since: obs.t, mode: resume ? 'scrolling' : 'waiting', unknownFrames: 0,
        lastScrollT: resume ? obs.t : state.lastScrollT,
      },
      intent: { kind: 'none' },
    };
  }

  const base = { ...state, unknownFrames: 0, lastScrollT: state.mode === 'scrolling' ? obs.t : state.lastScrollT };

  if (state.mode === 'scrolling') {
    const dy = state.lastY - hand.y;
    // lastY only moves when a step is emitted, so slow travel accumulates.
    if (Math.abs(dy) < SCROLL_DEADZONE) return { state: base, intent: { kind: 'none' } };
    return { state: { ...base, lastY: hand.y }, intent: { kind: 'scroll', dy } };
  }

  // Waiting: it moves far enough to become a scroll, or it keeps waiting.
  if (Math.abs(hand.y - state.anchorY) >= SCROLL_START) {
    const dy = state.lastY - hand.y;
    return { state: { ...base, lastY: hand.y, mode: 'scrolling', lastScrollT: obs.t }, intent: { kind: 'scroll', dy } };
  }
  return { state: { ...base, lastY: hand.y }, intent: { kind: 'none' } };
}
