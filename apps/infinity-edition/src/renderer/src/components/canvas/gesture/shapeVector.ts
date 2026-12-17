// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shapeVector — the twelve numbers that describe the SHAPE of a hand
 * (doc 106 §31.3, lot 0).
 *
 * The future learned gestures compare poses by this vector. Lot 0 only
 * measures it: the test screen prints it live and the shape meter captures
 * poses and prints their distances, so the refusal floor and margin of §31.5
 * come from a real hand and not from a guess.
 *
 * Every number is a ratio of two distances on the same hand, in the image
 * plane: none moves with the distance to the camera, nor with the hand
 * turning in that plane. Left and right hands give the same vector.
 *
 *  0-4   extension: index, middle, ring, pinky (tip-to-wrist over
 *        PIP-to-wrist), then the thumb (thumb tip to index knuckle, over the
 *        palm)
 *  5-8   thumb tip to index, middle, ring and pinky tips, over the palm
 *  9-11  neighbouring fingertips apart (index-middle, middle-ring,
 *        ring-pinky), over the palm
 *
 * The palm is wrist to middle knuckle, the bone span handObservation already
 * divides the pinch by.
 *
 * 🎭 One unreadable point makes the whole vector `null`. A vector with a
 * hole is not a shape, and a distance computed on eleven numbers is not
 * comparable to one computed on twelve.
 *
 * Pure: no DOM, no clock.
 *
 * @module components/canvas/gesture/shapeVector
 */
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';

/** The name of this measurement. A stored vector of another space is ignored,
 *  never compared (same rule as the calibration's `space: 'palm'`). */
export const SHAPE_SPACE = 'shape-v1';

/** How many numbers a shape has. */
export const SHAPE_LENGTH = 12;

/** Labels, in vector order, for the screens that print it. */
export const SHAPE_LABELS = [
  'ext.index', 'ext.middle', 'ext.ring', 'ext.pinky', 'ext.thumb',
  'thumb-index', 'thumb-middle', 'thumb-ring', 'thumb-pinky',
  'index-middle', 'middle-ring', 'ring-pinky',
] as const;

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;
const PIP = [6, 10, 14, 18] as const;
const TIP = [8, 12, 16, 20] as const;

/** Below this palm span (fraction of the frame) the hand is not measurable. */
const MIN_PALM = 1e-4;

const finite = (p: NormalizedLandmark | undefined): p is NormalizedLandmark =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

const dist = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The shape of one hand, or null when any point it needs is missing or the
 * palm is too small to divide by.
 */
export function shapeOf(landmarks: readonly NormalizedLandmark[]): number[] | null {
  const wrist = landmarks[WRIST];
  const thumb = landmarks[THUMB_TIP];
  const indexMcp = landmarks[INDEX_MCP];
  const middleMcp = landmarks[MIDDLE_MCP];
  if (!finite(wrist) || !finite(thumb) || !finite(indexMcp) || !finite(middleMcp)) return null;
  const palm = dist(wrist, middleMcp);
  if (palm < MIN_PALM) return null;

  const tips: NormalizedLandmark[] = [];
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const pip = landmarks[PIP[i] ?? -1];
    const tip = landmarks[TIP[i] ?? -1];
    if (!finite(pip) || !finite(tip)) return null;
    const toPip = dist(pip, wrist);
    if (toPip < MIN_PALM) return null;
    out.push(dist(tip, wrist) / toPip);
    tips.push(tip);
  }
  out.push(dist(thumb, indexMcp) / palm);
  for (const tip of tips) out.push(dist(thumb, tip) / palm);
  for (let i = 0; i < 3; i++) {
    const a = tips[i];
    const b = tips[i + 1];
    if (!a || !b) return null;
    out.push(dist(a, b) / palm);
  }
  return out;
}

/**
 * Euclidean distance between two shapes, or null when either is not a full
 * shape of this space's length.
 */
export function shapeDistance(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): number | null {
  if (!a || !b || a.length !== SHAPE_LENGTH || b.length !== SHAPE_LENGTH) return null;
  let sum = 0;
  for (let i = 0; i < SHAPE_LENGTH; i++) {
    const d = (a[i] ?? NaN) - (b[i] ?? NaN);
    if (!Number.isFinite(d)) return null;
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/**
 * The per-number median of several shapes: what one held pose measured,
 * without the frame where a finger blurred. Null for no shapes.
 */
export function medianShape(shapes: readonly (readonly number[])[]): number[] | null {
  const full = shapes.filter(s => s.length === SHAPE_LENGTH);
  if (full.length === 0) return null;
  const out: number[] = [];
  for (let i = 0; i < SHAPE_LENGTH; i++) {
    const col = full.map(s => s[i] ?? NaN).sort((x, y) => x - y);
    const mid = Math.floor(col.length / 2);
    const hi = col[mid] ?? NaN;
    out.push(col.length % 2 === 1 ? hi : ((col[mid - 1] ?? NaN) + hi) / 2);
  }
  return out;
}
