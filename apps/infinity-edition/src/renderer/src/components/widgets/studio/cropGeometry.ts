// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cropGeometry — the arithmetic of the frame you drag, apart from the frame.
 *
 * It lived inside `CropOverlay.tsx`, beside the component. That is one module
 * exporting a component AND values, which React Fast Refresh cannot handle: it
 * re-executes such a module inconsistently and the consumer is told the export
 * does not exist, for a function sitting right there in a file that compiles.
 * It killed the whole canvas once (doc 92 §10.8), from a sibling file, so the
 * geometry moved out before it could do it a second time.
 *
 * Everything here is in FRACTIONS of the image, never pixels: the picture is
 * displayed at whatever width the panel happens to be, and the crop has to mean
 * the same thing on the full-resolution file the caller will cut.
 */

/** A rectangle in image fractions: 0 = left/top edge, 1 = right/bottom. */
export interface CropRect { x: number; y: number; w: number; h: number }

/** Below this, a rectangle is a mis-click rather than an intention. */
export const MIN_FRACTION = 0.02;

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * The rectangle between two points, ordered and clamped.
 *
 * The failure it guards against — a negative width from a right-to-left drag —
 * is invisible in a screenshot and obvious in a test.
 */
export function rectBetween(a: { x: number; y: number }, b: { x: number; y: number }): CropRect {
  const x1 = clamp01(Math.min(a.x, b.x));
  const y1 = clamp01(Math.min(a.y, b.y));
  const x2 = clamp01(Math.max(a.x, b.x));
  const y2 = clamp01(Math.max(a.y, b.y));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Whether a rectangle is worth cutting. */
export function isUsableCrop(r: CropRect | null): r is CropRect {
  return !!r && r.w >= MIN_FRACTION && r.h >= MIN_FRACTION;
}

/** Which part of the frame is held: a corner, an edge, or the inside. */
export type CropHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const CROP_HANDLES: readonly CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * The frame slid by (dx, dy), kept whole inside the picture: pushed against an
 * edge it stops, it never shrinks.
 */
export function moveRect(r: CropRect, dx: number, dy: number): CropRect {
  return {
    ...r,
    x: Math.min(Math.max(0, r.x + dx), 1 - r.w),
    y: Math.min(Math.max(0, r.y + dy), 1 - r.h),
  };
}

/**
 * The frame with one handle dragged by (dx, dy).
 *
 * `lock` is a width/height ratio IN IMAGE FRACTIONS (1 = the picture's own
 * shape), or null for a free frame. Locked, the opposite corner (or edge) stays
 * put, the other side follows, and the frame shrinks as a whole rather than
 * break the ratio when it meets the picture's edge. A drag that would make it
 * smaller than a real intention is refused: the frame stays as it was.
 */
export function resizeRect(r: CropRect, handle: CropHandle, dx: number, dy: number, lock: number | null): CropRect {
  let x1 = r.x;
  let y1 = r.y;
  let x2 = r.x + r.w;
  let y2 = r.y + r.h;
  if (handle.includes('w')) x1 = Math.min(Math.max(0, x1 + dx), x2 - MIN_FRACTION);
  if (handle.includes('e')) x2 = Math.max(Math.min(1, x2 + dx), x1 + MIN_FRACTION);
  if (handle.includes('n')) y1 = Math.min(Math.max(0, y1 + dy), y2 - MIN_FRACTION);
  if (handle.includes('s')) y2 = Math.max(Math.min(1, y2 + dy), y1 + MIN_FRACTION);
  if (!lock || !(lock > 0)) return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };

  let w = x2 - x1;
  let h = y2 - y1;
  // An edge on the vertical axis drives the height; everything else the width.
  if (handle === 'n' || handle === 's') w = h * lock; else h = w / lock;
  // What stays put: the opposite side, or the middle of the axis not held.
  const ax = handle.includes('w') ? x2 : handle.includes('e') ? x1 : (x1 + x2) / 2;
  const ay = handle.includes('n') ? y2 : handle.includes('s') ? y1 : (y1 + y2) / 2;
  const maxW = handle.includes('w') ? ax : handle.includes('e') ? 1 - ax : 2 * Math.min(ax, 1 - ax);
  const maxH = handle.includes('n') ? ay : handle.includes('s') ? 1 - ay : 2 * Math.min(ay, 1 - ay);
  const scale = Math.min(1, maxW / w, maxH / h);
  w *= scale;
  h *= scale;
  if (w < MIN_FRACTION || h < MIN_FRACTION) return r;
  return {
    x: handle.includes('w') ? ax - w : handle.includes('e') ? ax : ax - w / 2,
    y: handle.includes('n') ? ay - h : handle.includes('s') ? ay : ay - h / 2,
    w,
    h,
  };
}

/** The largest frame of this shape (fractions, 1 = the picture's own), centred. */
export function fitRatio(lock: number): CropRect {
  // Wider than the picture: full width. Taller: full height.
  const w = Math.min(1, lock);
  const h = w / lock;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/**
 * A pixel ratio ("16:9" = 16/9) turned into image fractions, given the
 * picture's own width/height. 1 means "the picture's own shape".
 */
export function lockFor(pixelRatio: number, imageAspect: number): number | null {
  if (!(pixelRatio > 0) || !(imageAspect > 0)) return null;
  return pixelRatio / imageAspect;
}

/**
 * Whether the frame is still the whole picture. Cropping to it would write a
 * copy identical to the original and call it a crop, so Apply waits until the
 * frame has actually moved.
 */
export function isWholePicture(r: CropRect | null): boolean {
  return !!r && r.x <= 0.001 && r.y <= 0.001 && r.w >= 0.999 && r.h >= 0.999;
}
