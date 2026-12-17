// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * railPopupAnchor — a panel opened from a rail button (screens, presets) opens
 * off the rail, on the board's side, never over the title bar (doc 59 §8.5).
 */
import { describe, it, expect } from 'vitest';
import { RAIL_POPUP_GAP, railPopupAnchor } from './railPopupAnchor';

const VW = 1600;
const VH = 1000;
const W = 260;

function box(left: number, top: number, width: number, height: number) {
  return { left, top, right: left + width, bottom: top + height };
}

describe('railPopupAnchor', () => {
  it('on a rail docked on top, opens UNDER the rail, its right edge under the button (field 2026-11-17)', () => {
    const rail = box(0, 36, VW, 52);
    const pos = railPopupAnchor({ side: 'top', anchor: box(1400, 44, 36, 36), rail, width: W, viewportW: VW, viewportH: VH, viewportTop: 36 });
    expect(pos.top).toBe(rail.bottom + RAIL_POPUP_GAP);
    expect(pos.bottom).toBeUndefined();
    expect(pos.left).toBe(1436 - W);
    expect(pos.maxHeight).toBe(VH - rail.bottom - RAIL_POPUP_GAP - 8);
  });

  it('keeps the panel inside the window when the button is near the left edge', () => {
    const pos = railPopupAnchor({ side: 'top', anchor: box(20, 44, 36, 36), rail: box(0, 36, VW, 52), width: W, viewportW: VW, viewportH: VH });
    expect(pos.left).toBe(8);
  });

  it('on a rail at the bottom, grows upwards from above the rail', () => {
    const rail = box(0, VH - 52, VW, 52);
    const pos = railPopupAnchor({ side: 'bottom', anchor: box(1400, VH - 44, 36, 36), rail, width: W, viewportW: VW, viewportH: VH, viewportTop: 36 });
    expect(pos.bottom).toBe(52 + RAIL_POPUP_GAP);
    expect(pos.top).toBeUndefined();
    expect(pos.maxHeight).toBe(VH - pos.bottom! - 36 - 8);
  });

  it('on a side rail, opens beside it, towards the board', () => {
    const left = railPopupAnchor({ side: 'left', anchor: box(8, 800, 36, 36), rail: box(0, 36, 52, 964), width: W, viewportW: VW, viewportH: VH });
    expect(left.left).toBe(52 + RAIL_POPUP_GAP);
    expect(left.bottom).toBe(VH - 836);
    const right = railPopupAnchor({ side: 'right', anchor: box(VW - 44, 800, 36, 36), rail: box(VW - 52, 36, 52, 964), width: W, viewportW: VW, viewportH: VH });
    expect(right.left + W).toBe(VW - 52 - RAIL_POPUP_GAP);
  });
});

describe('railPopupAnchor under the title bar', () => {
  it('caps a side rail panel so its top never reaches into the title bar', () => {
    const pos = railPopupAnchor({ side: 'right', anchor: box(VW - 44, 800, 36, 36), rail: box(VW - 52, 36, 52, 964), width: W, viewportW: VW, viewportH: VH, viewportTop: 36 });
    expect(pos.maxHeight).toBe(VH - pos.bottom! - 36 - 8);
  });
});
