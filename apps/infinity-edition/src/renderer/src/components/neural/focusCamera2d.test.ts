// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * focusCamera2d — the 2D camera that brings a searched memory to the centre.
 */
import { describe, it, expect } from 'vitest';
import { focusCamera2d, FOCUS_MIN_SCALE_2D } from './useAtlasView';

describe('focusCamera2d', () => {
  it('puts the node drawn at (sx, sy) at the centre of the canvas', () => {
    const cam = { x: 10, y: 20, scale: 2 };
    const next = focusCamera2d(cam, 700, 100, 800, 600);
    // The node's world point: ((700 − 10) / 2, (100 − 20) / 2).
    const wx = (700 - 10) / 2, wy = (100 - 20) / 2;
    expect(next.x + wx * next.scale).toBeCloseTo(400);
    expect(next.y + wy * next.scale).toBeCloseTo(300);
  });

  it('zooms in to the minimum when it is further out, and keeps the node centred', () => {
    const cam = { x: 0, y: 0, scale: 0.5 };
    const next = focusCamera2d(cam, 100, 50, 800, 600);
    expect(next.scale).toBe(FOCUS_MIN_SCALE_2D);
    expect(next.x + (100 / 0.5) * next.scale).toBeCloseTo(400);
    expect(next.y + (50 / 0.5) * next.scale).toBeCloseTo(300);
  });

  it('never zooms out', () => {
    expect(focusCamera2d({ x: 0, y: 0, scale: 4 }, 1, 1, 800, 600).scale).toBe(4);
  });
});
