// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * snapUtils.ts — Spatial magnetism system for widgets
 *
 * Two snap types:
 * - Edge snap: magnetism to the canvas edges
 * - Widget snap: magnetism to other widgets' edges (L/R/T/B + adjacent)
 */

/** Pixel distance at which snap magnetism activates */
export const SNAP_THRESHOLD = 14;

/** Pixel gap between adjacent widgets (0 = flush) */
export const SNAP_GAP = 0;

export interface WidgetRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guideX: number | null; // position of the vertical guide line (null = none)
  guideY: number | null; // position of the horizontal guide line
}

/**
 * Calculates the snapped position of a widget being dragged.
 *
 * @param rawX - Cursor X position (unsnapped)
 * @param rawY - Cursor Y position (unsnapped)
 * @param myW - Width of the widget being dragged
 * @param myH - Height of the widget being dragged
 * @param canvasW - Total canvas width
 * @param canvasH - Total canvas height
 * @param others - Array of other widgets to snap against
 * @returns Snapped position and optional guide line coordinates
 */
export function computeSnap(
  rawX: number,
  rawY: number,
  myW: number,
  myH: number,
  canvasW: number,
  canvasH: number,
  others: WidgetRect[],
): SnapResult {
  let x = rawX, y = rawY;
  let guideX: number | null = null;
  let guideY: number | null = null;

  const myRight  = x + myW;
  const myBottom = y + myH;

  // ── 1. Edge snapping ────────────────────────────────────────────────────
  // Left edge of the canvas
  if (Math.abs(x) < SNAP_THRESHOLD) {
    x = 0; guideX = 0;
  }
  // Right edge of the canvas
  else if (Math.abs(myRight - canvasW) < SNAP_THRESHOLD) {
    x = canvasW - myW; guideX = canvasW;
  }

  // Top edge of the canvas
  if (Math.abs(y) < SNAP_THRESHOLD) {
    y = 0; guideY = 0;
  }
  // Bottom edge of the canvas
  else if (Math.abs(myBottom - canvasH) < SNAP_THRESHOLD) {
    y = canvasH - myH; guideY = canvasH;
  }

  // ── 2. Widget-to-widget snapping ────────────────────────────────────────
  for (const other of others) {
    const oRight  = other.x + other.w;
    const oBottom = other.y + other.h;

    // ── X axis ──
    if (guideX === null) {
      // My left edge ↔ its left edge
      if (Math.abs(x - other.x) < SNAP_THRESHOLD) {
        x = other.x; guideX = other.x;
      }
      // My right edge ↔ its right edge
      else if (Math.abs(myRight - oRight) < SNAP_THRESHOLD) {
        x = oRight - myW; guideX = oRight;
      }
      // My left edge ↔ its right edge (adjacent widget, right→left)
      else if (Math.abs(x - oRight) < SNAP_THRESHOLD) {
        x = oRight + SNAP_GAP; guideX = oRight;
      }
      // My right edge ↔ its left edge (adjacent widget, left→right)
      else if (Math.abs(myRight - other.x) < SNAP_THRESHOLD) {
        x = other.x - myW - SNAP_GAP; guideX = other.x;
      }
    }

    // ── Y axis ──
    if (guideY === null) {
      // My top edge ↔ its top edge
      if (Math.abs(y - other.y) < SNAP_THRESHOLD) {
        y = other.y; guideY = other.y;
      }
      // My bottom edge ↔ its bottom edge
      else if (Math.abs(myBottom - oBottom) < SNAP_THRESHOLD) {
        y = oBottom - myH; guideY = oBottom;
      }
      // My top edge ↔ its bottom edge (adjacent widget, bottom→top)
      else if (Math.abs(y - oBottom) < SNAP_THRESHOLD) {
        y = oBottom + SNAP_GAP; guideY = oBottom;
      }
      // My bottom edge ↔ its top edge (adjacent widget, top→bottom)
      else if (Math.abs(myBottom - other.y) < SNAP_THRESHOLD) {
        y = other.y - myH - SNAP_GAP; guideY = other.y;
      }
    }
  }

  return { x, y, guideX, guideY };
}
