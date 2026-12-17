// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * holdToConfirm — "keep meaning the same thing for a while" as one small,
 * reusable primitive. Two very different gestures both need it: recenter
 * (both hands open and roughly still) and dock-select (a pinch parked over
 * one icon). Neither should fire on the frame the pose is first read — a
 * hold is what turns "this happened to be true for one frame" into "a human
 * meant this" (the same reasoning gestureIntent.ts's `grab-start` carries no
 * delta on, one level up: commit on INTENT, not on the first measurement).
 *
 * Deliberately generic over WHAT is being held — a `targetId` string, chosen
 * by the caller each frame (a fixed sentinel like `'recenter'`, or a dock
 * item's own id). The target changing — including to `null`, "nothing
 * counts right now" — resets the timer: a hand drifting off the icon it was
 * hovering, or a pose breaking, must cancel a hold in progress rather than
 * let it keep counting toward a confirm for a target that is no longer true.
 *
 * @module components/canvas/gesture/holdToConfirm
 */

export interface HoldState {
  targetId: string | null;
  since: number | null;
}

export function initialHoldState(): HoldState {
  return { targetId: null, since: null };
}

export interface HoldResult {
  state: HoldState;
  /** The target that was just confirmed, or null on every other frame. */
  confirmed: string | null;
}

/**
 * @param targetId - What this frame says is being held, or null for nothing.
 * @param t - Monotonic ms.
 * @param holdMs - How long the SAME target must hold before it confirms.
 *
 * 🚨 Confirming RESETS the state to empty rather than leaving `targetId` set
 * — holding past the threshold fires exactly once, not once per frame for as
 * long as the pose is sustained. The caller decides whether holding longer
 * should re-arm (most callers should not: a human who kept pinching after
 * "select" fired did not ask to select the SAME thing again).
 */
export function stepHold(state: HoldState, targetId: string | null, t: number, holdMs: number): HoldResult {
  if (targetId === null) return { state: initialHoldState(), confirmed: null };
  if (state.targetId !== targetId) return { state: { targetId, since: t }, confirmed: null };
  const since = state.since ?? t;
  if (t - since >= holdMs) return { state: initialHoldState(), confirmed: targetId };
  return { state, confirmed: null };
}

/**
 * A hold that fires ONCE per target, then stays quiet until the target goes
 * away — `stepHold` plus the latch its header leaves to the caller.
 *
 * 🚨 Without it, every caller in gestureEngine.ts re-armed by accident: a
 * confirm resets the plain hold to empty, the next frame reads the same
 * target, and `holdMs` later it confirms AGAIN. An open hand parked over a
 * dock icon launched it every 650 ms; two still hands recentred every 800 ms
 * for as long as they stayed still. Confirming meant "I meant this", and
 * keeping the pose afterwards means nothing new.
 *
 * The latch clears only when the target CHANGES — to another id, or to null
 * (the hand left the icon, the stillness broke, the pose ended). A new hold on
 * the same target then counts from scratch.
 */
export interface LatchedHoldState {
  hold: HoldState;
  /** The target already confirmed during this uninterrupted hold, or null. */
  firedFor: string | null;
}

export function initialLatchedHoldState(): LatchedHoldState {
  return { hold: initialHoldState(), firedFor: null };
}

export interface LatchedHoldResult {
  state: LatchedHoldState;
  /** The target that was just confirmed, or null on every other frame. */
  confirmed: string | null;
}

export function stepLatchedHold(
  state: LatchedHoldState, targetId: string | null, t: number, holdMs: number,
): LatchedHoldResult {
  if (targetId === null) return { state: initialLatchedHoldState(), confirmed: null };
  if (state.firedFor === targetId) {
    // Already fired for this very target and it never went away: no counting,
    // no second confirm — the hold stays empty so no progress is shown either.
    return { state: { hold: initialHoldState(), firedFor: targetId }, confirmed: null };
  }
  const r = stepHold(state.hold, targetId, t, holdMs);
  if (r.confirmed !== null) return { state: { hold: initialHoldState(), firedFor: targetId }, confirmed: targetId };
  return { state: { hold: r.state, firedFor: null }, confirmed: null };
}
