// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * handSkeleton — the 21-point hand as a drawable shape: which joints connect,
 * and where a frame-space point lands on a screen-filling overlay.
 *
 * Written for the immersive tutorial (doc 106 §24), which draws hands large
 * and translucent over a blacked-out app instead of showing a small camera
 * preview in a dialog. The drawing itself is canvas work and lives in the
 * component; the DECISION lives here, because it has exactly one way of being
 * wrong and no way of being noticed:
 *
 * 🚨 MEDIAPIPE NORMALISES X BY WIDTH AND Y BY HEIGHT SEPARATELY. Equal
 * normalised distances are therefore NOT equal pixel distances unless the
 * source's aspect ratio is put back. Multiplying x by the screen width and y
 * by the screen height — the obvious thing, and what the small preview
 * overlay gets away with because its canvas matches the video — stretches a
 * hand drawn on a 16:9 screen from a 4:3 camera by a third. Fingers come out
 * splayed, and the pinch you see is not the pinch the engine measured.
 *
 * 🎭 Which is why {@link projectHand} REQUIRES the source aspect ratio and
 * has no default. A caller that does not know it yet must draw nothing for a
 * frame, not draw a hand at a shape nobody measured.
 *
 * @module components/canvas/gesture/handSkeleton
 */
import type { HandPoint } from './gestureIntent';

/**
 * The bones, as pairs of landmark indices — MediaPipe's own hand topology.
 * Wrist to each finger's base, then along each finger, plus the knuckle ridge
 * that makes a palm read as a palm rather than five separate spider legs.
 */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle
  [9, 10], [10, 11], [11, 12],
  // Ring
  [13, 14], [14, 15], [15, 16],
  // Pinky
  [0, 17], [17, 18], [18, 19], [19, 20],
  // The knuckle ridge across the palm
  [5, 9], [9, 13], [13, 17],
];

/** The two fingertips the pinch is measured between — drawn as the one thing
 *  a learner is asked to control, so they are marked rather than left as two
 *  anonymous dots. */
export const PINCH_TIPS = { thumb: 4, index: 8 } as const;

export interface ProjectOptions {
  /** Overlay size, in CSS pixels. */
  width: number;
  height: number;
  /**
   * The CAMERA's aspect ratio (videoWidth / videoHeight), not the screen's.
   * Required: see the module header on what a guess here does to a hand.
   */
  aspect: number;
  /**
   * How much of the overlay's smaller dimension the full camera frame fills.
   * 1 = the whole frame is visible, letterboxed (`contain`).
   *
   * ⚖️ `contain` rather than `cover`: a hand at the edge of the camera frame
   * must stay on screen. Cropping it would make the overlay disagree with the
   * tracker about whether a hand is visible at all, on the one screen whose
   * entire job is showing someone what the tracker sees.
   */
  fit?: number;
  /**
   * Draw through this part of the frame instead (the pad's comfort zone,
   * stretched over the whole overlay): the studio draws the hand where the
   * engine AIMS, so the drawn fingertip is the pointer (2026-10-01). Points
   * outside the zone fall off the overlay; `aspect` and `fit` are unused.
   */
  zone?: { x0: number; x1: number; y0: number; y1: number };
}

/**
 * Frame-space points → overlay pixels, undistorted and centred.
 *
 * 🎭 A non-finite input point comes back non-finite. It is not dropped (an
 * index into the array still has to mean the same joint) and it is certainly
 * not clamped to an edge — a renderer skips it, the same refusal
 * `handObservation.ts` makes for a wrist it could not read.
 */
export function projectHand(points: readonly HandPoint[], opts: ProjectOptions): HandPoint[] {
  const { width, height, aspect, fit = 1, zone } = opts;
  if (zone) {
    const zx = width / (zone.x1 - zone.x0);
    const zy = height / (zone.y1 - zone.y0);
    return points.map(p => ({
      x: Number.isFinite(p.x) ? (p.x - zone.x0) * zx : NaN,
      y: Number.isFinite(p.y) ? (p.y - zone.y0) * zy : NaN,
    }));
  }
  // The frame is drawn as a rect of the camera's own proportions, as large as
  // fits inside the overlay. One scale for both axes is what keeps it honest.
  const frameH = Math.min(height, width / aspect) * fit;
  const frameW = frameH * aspect;
  const originX = (width - frameW) / 2;
  const originY = (height - frameH) / 2;
  return points.map(p => ({
    x: Number.isFinite(p.x) ? originX + p.x * frameW : NaN,
    y: Number.isFinite(p.y) ? originY + p.y * frameH : NaN,
  }));
}

/** Whether a projected point can be drawn at all. */
export function isDrawable(p: HandPoint | undefined): p is HandPoint {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}
