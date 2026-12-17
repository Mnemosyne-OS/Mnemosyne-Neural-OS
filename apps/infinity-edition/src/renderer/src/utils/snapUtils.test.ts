// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * snapUtils.test.ts — Tests for the spatial snap/magnetic system
 *
 * Covers:
 * - No snap when far from edges
 * - Edge snapping (left, right, top, bottom)
 * - Widget-to-widget snapping (alignment + adjacency)
 * - Guide line generation
 * - SNAP_THRESHOLD boundary
 */
import { describe, it, expect } from 'vitest';
import { computeSnap, SNAP_THRESHOLD, SNAP_GAP, type WidgetRect } from './snapUtils';

const CANVAS_W = 1000;
const CANVAS_H = 800;
const MY_W = 200;
const MY_H = 150;

describe('computeSnap', () => {
  // ── No snap ──────────────────────────────────────────────────────────────────

  it('returns raw position when far from all edges and no other widgets', () => {
    const result = computeSnap(300, 250, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(300);
    expect(result.y).toBe(250);
    expect(result.guideX).toBeNull();
    expect(result.guideY).toBeNull();
  });

  // ── Canvas edge snapping ─────────────────────────────────────────────────────

  it('snaps to left edge when close', () => {
    const result = computeSnap(5, 250, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(0);
    expect(result.guideX).toBe(0);
  });

  it('snaps to right edge when close', () => {
    const result = computeSnap(CANVAS_W - MY_W + 5, 250, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(CANVAS_W - MY_W);
    expect(result.guideX).toBe(CANVAS_W);
  });

  it('snaps to top edge when close', () => {
    const result = computeSnap(300, 3, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.y).toBe(0);
    expect(result.guideY).toBe(0);
  });

  it('snaps to bottom edge when close', () => {
    const result = computeSnap(300, CANVAS_H - MY_H + 8, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.y).toBe(CANVAS_H - MY_H);
    expect(result.guideY).toBe(CANVAS_H);
  });

  it('snaps to both corners simultaneously', () => {
    const result = computeSnap(4, 6, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.guideX).toBe(0);
    expect(result.guideY).toBe(0);
  });

  // ── Threshold boundary ───────────────────────────────────────────────────────

  it('does NOT snap when exactly at threshold distance', () => {
    const result = computeSnap(SNAP_THRESHOLD, SNAP_THRESHOLD, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(SNAP_THRESHOLD);
    expect(result.y).toBe(SNAP_THRESHOLD);
    expect(result.guideX).toBeNull();
    expect(result.guideY).toBeNull();
  });

  it('snaps when just inside threshold', () => {
    const result = computeSnap(SNAP_THRESHOLD - 1, 200, MY_W, MY_H, CANVAS_W, CANVAS_H, []);
    expect(result.x).toBe(0);
    expect(result.guideX).toBe(0);
  });

  // ── Widget-to-widget snapping ────────────────────────────────────────────────

  const otherWidget: WidgetRect = { id: 'w2', x: 500, y: 300, w: 180, h: 120 };

  it('aligns left edges of two widgets', () => {
    const result = computeSnap(505, 100, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.x).toBe(500);
    expect(result.guideX).toBe(500);
  });

  it('aligns right edges of two widgets', () => {
    // other right = 500 + 180 = 680
    // my right = x + 200, so x = 680-200+5 = 485 → should snap to 480
    const result = computeSnap(485, 100, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.x).toBe(680 - MY_W);
    expect(result.guideX).toBe(680);
  });

  it('snaps widget adjacent left-to-right', () => {
    // place my right edge near other's left edge (500)
    // my right = x + 200, so if x = 298 → myRight = 498, close to 500
    const result = computeSnap(298, 100, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.x).toBe(500 - MY_W - SNAP_GAP);
    expect(result.guideX).toBe(500);
  });

  it('snaps widget adjacent right-to-left', () => {
    // place my left edge near other's right edge (680)
    // if x = 682 → close to 680
    const result = computeSnap(682, 100, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.x).toBe(680 + SNAP_GAP);
    expect(result.guideX).toBe(680);
  });

  it('aligns top edges of two widgets', () => {
    const result = computeSnap(100, 305, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.y).toBe(300);
    expect(result.guideY).toBe(300);
  });

  it('aligns bottom edges of two widgets', () => {
    // other bottom = 300 + 120 = 420
    // my bottom = y + 150, so y = 420-150+3 = 273
    const result = computeSnap(100, 273, MY_W, MY_H, CANVAS_W, CANVAS_H, [otherWidget]);
    expect(result.y).toBe(420 - MY_H);
    expect(result.guideY).toBe(420);
  });

  // ── Edge takes priority over widget ──────────────────────────────────────────

  it('canvas edge wins over widget snap when close to edge', () => {
    const widgetNearEdge: WidgetRect = { id: 'w3', x: 8, y: 300, w: 100, h: 100 };
    const result = computeSnap(3, 250, MY_W, MY_H, CANVAS_W, CANVAS_H, [widgetNearEdge]);
    expect(result.x).toBe(0);
    expect(result.guideX).toBe(0);
  });
});
