// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureSmoothing — why a hand-driven pan feels like a series of jumps
 * rather than a glide, and the one number that fixes it.
 *
 * `gestureIntent.stepGesture` only ever runs once per DECODED camera frame
 * (`requestVideoFrameCallback` in gestureEngine.ts) — a webcam under a CPU
 * MediaPipe delegate typically lands well under the display's own refresh
 * rate. Applying each detected delta to the canvas the instant it arrives
 * therefore paints the pan in visible steps: correct positions, wrong
 * cadence. A mouse drag never has this problem because `pointermove` fires
 * roughly once per painted frame already.
 *
 * The fix is not to detect faster — a webcam is not going to. It is to stop
 * COMMITTING each detection instantly and instead spend it down over the
 * frames between detections: every detected delta lands in a "pending"
 * pool, and a `requestAnimationFrame` loop running at DISPLAY rate (ticked
 * from gestureEngine.ts, independent of the camera) emits a fraction of
 * whatever is pending on every painted frame. Between two camera frames the
 * pool keeps draining — the view keeps gliding — and a new detection just
 * tops the pool back up rather than resetting anything.
 *
 * Pan and zoom pool DIFFERENT quantities for the same reason: pan is
 * additive (screen px), zoom is multiplicative (a ratio) — draining a ratio
 * linearly toward 1 would not compose correctly frame to frame, so the log
 * of the factor is pooled instead (drain in log-space, `exp()` on the way
 * out), which is exactly what makes repeated small multiplicative steps
 * equivalent to one big one, in either order.
 *
 * @module components/canvas/gesture/gestureSmoothing
 */

/**
 * One display-frame tick: emit `rate` of whatever is pending, keep the rest.
 *
 * @param rate - Fraction of the pending amount released this tick, 0..1.
 *   Not a duration — the SAME rate applied every tick is what makes this an
 *   exponential decay: each camera update restarts the catch-up from
 *   wherever it left off, rather than animating toward a fixed endpoint on a
 *   fixed clock (which would fight a detection arriving mid-animation).
 */
export function drainLinear(pending: number, rate: number): { emit: number; remaining: number } {
  if (!Number.isFinite(pending) || pending === 0) return { emit: 0, remaining: 0 };
  const emit = pending * rate;
  return { emit, remaining: pending - emit };
}

/**
 * Same idea, for a multiplicative quantity pooled as its natural log — see
 * the module header. `pendingLog` of 0 means "no zoom owed"; the caller adds
 * `Math.log(factor)` to the pool on each detection and calls this once per
 * display frame.
 */
export function drainLog(pendingLog: number, rate: number): { emitFactor: number; remainingLog: number } {
  if (!Number.isFinite(pendingLog) || pendingLog === 0) return { emitFactor: 1, remainingLog: 0 };
  const stepLog = pendingLog * rate;
  return { emitFactor: Math.exp(stepLog), remainingLog: pendingLog - stepLog };
}

/**
 * Below this, a pending pan amount is not worth another `nudgeCanvasBy` call
 * — sub-pixel, and the decay would otherwise never quite reach exactly zero
 * (an exponential asymptote), leaving a `requestAnimationFrame` loop that
 * never has a reason to stop ticking meaningfully.
 */
export const PAN_SETTLE_PX = 0.02;

/** Same idea for the log-pooled zoom factor — `exp(0.00005) ≈ 1.00005`,
 *  imperceptible and not worth a `nudgeCanvasZoomBy` call. */
export const ZOOM_SETTLE_LOG = 0.00005;

/**
 * How much of the pending pool is released per DISPLAY frame.
 *
 * 🎭 Not tuned against a real camera — no launched app to tune it against
 * (doc 106). Chosen for the property that matters analytically: at 60Hz,
 * `(1 - rate) ** 60` is how much of a single detected delta is STILL
 * un-emitted a full second later, and 0.35 puts that under 1% — a gesture
 * that stops moving audibly (visibly) catches up within a couple of frames
 * of camera latency, not seconds.
 */
export const SMOOTH_RATE = 0.35;
