// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * poseCapture — one held pose turned into one shape (doc 106 §31.4).
 *
 * Shared by the shape meter (lot 0) and the learning screen (lot 1): both
 * collect the frames of a pose held still for {@link CAPTURE_MS} and keep the
 * per-number median. Two copies of « what counts as held » would drift, and
 * a pose accepted by the meter would be refused by the learning screen.
 *
 * Pure: the caller owns the clock and the frame events.
 *
 * @module components/canvas/gesture/poseCapture
 */
import { medianShape } from './shapeVector';
import type { GestureDebugFrame } from './gestureDebugStatus';
import type { HandSample } from './gestureIntent';

/** How long a pose is held for one capture. */
export const CAPTURE_MS = 800;
/** Fewer frames than this with a readable shape: the capture is refused. */
export const CAPTURE_MIN_FRAMES = 5;
/** Wrist travel (fraction of the frame) that means the hand did not hold still. */
export const CAPTURE_MAX_TRAVEL = 0.05;
/**
 * Seconds between asking for a capture and the capture itself: the hand that
 * aimed at the button needs the time to go back into the pose.
 */
export const CAPTURE_COUNTDOWN_S = 3;

/** One frame of a capture: the shape read, and where the wrist was. */
export interface CaptureFrame {
  shape: number[];
  x: number;
  y: number;
}

export type CaptureVerdict =
  | { ok: true; vec: number[]; frames: number }
  | { ok: false; reason: 'tooFewFrames' | 'moved' };

/** The hand a capture reads: the most confident one with a full shape. */
export function shapedHand(frame: GestureDebugFrame | null): HandSample | null {
  let best: HandSample | null = null;
  for (const h of frame?.hands ?? []) {
    if (!h.shape) continue;
    if (!best || h.confidence > best.confidence) best = h;
  }
  return best;
}

/**
 * The verdict on the frames one capture collected.
 *
 * 🎭 Too few frames, or a wrist that travelled, is refused with its reason: a
 * shape computed on a pose that was not held is not a measurement of it.
 */
export function judgeCapture(frames: readonly CaptureFrame[]): CaptureVerdict {
  if (frames.length < CAPTURE_MIN_FRAMES) return { ok: false, reason: 'tooFewFrames' };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, f.x); maxX = Math.max(maxX, f.x);
    minY = Math.min(minY, f.y); maxY = Math.max(maxY, f.y);
  }
  if (maxX - minX > CAPTURE_MAX_TRAVEL || maxY - minY > CAPTURE_MAX_TRAVEL) return { ok: false, reason: 'moved' };
  const vec = medianShape(frames.map(f => f.shape));
  if (!vec) return { ok: false, reason: 'tooFewFrames' };
  return { ok: true, vec, frames: frames.length };
}
