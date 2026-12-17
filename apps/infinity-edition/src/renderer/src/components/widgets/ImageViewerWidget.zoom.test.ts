// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ImageViewerWidget.zoom.test.ts — the wheel-zoom math (field ask 2026-08-24).
 * One property IS the feature: the world point under the cursor stays under
 * the cursor, whatever the zoom direction. Plus the clamps and the snap-home.
 */
import { describe, it, expect } from 'vitest';
import { applyWheelZoom, ZOOM_MAX, ZOOM_MIN, type ZoomState } from './imageViewerModel';

const worldToScreen = (z: ZoomState, local: number): number => z.ox + z.s * local;

describe('applyWheelZoom', () => {
  it('keeps the point under the cursor FIXED across zoom in and out', () => {
    let z: ZoomState = { s: 1, ox: 0, oy: 0 };
    const px = 300, py = 180;
    const localX = (px - z.ox) / z.s; // the world point under the cursor now
    for (const dir of [-1, -1, -1, +1, -1]) {
      z = applyWheelZoom(z, dir, px, py);
      expect(worldToScreen(z, localX)).toBeCloseTo(px, 6);
    }
  });

  it('clamps at both ends and never drifts past them', () => {
    let z: ZoomState = { s: 1, ox: 0, oy: 0 };
    for (let i = 0; i < 40; i++) z = applyWheelZoom(z, -1, 100, 100);
    expect(z.s).toBe(ZOOM_MAX);
    for (let i = 0; i < 80; i++) z = applyWheelZoom(z, +1, 100, 100);
    expect(z.s).toBe(ZOOM_MIN);
  });

  it('zooming back to 1 snaps the pan home — a fitted image has nowhere to pan', () => {
    let z: ZoomState = { s: 1, ox: 0, oy: 0 };
    z = applyWheelZoom(z, -1, 250, 90);
    z = { ...z, ox: z.ox + 57, oy: z.oy - 31 }; // user dragged meanwhile
    z = applyWheelZoom(z, +1, 10, 10);
    expect(z).toEqual({ s: 1, ox: 0, oy: 0 });
  });

  it('at the floor, zooming out returns the SAME state (no pointless renders)', () => {
    const z: ZoomState = { s: 1, ox: 0, oy: 0 };
    expect(applyWheelZoom(z, +1, 50, 50)).toBe(z);
  });
});
