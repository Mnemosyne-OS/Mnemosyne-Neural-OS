// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * folderPopupPlacement — a dock folder's popup opens outside the rail, on its
 * inner side, whatever edge the rail is docked to (doc 59 §8.4).
 */
import { describe, it, expect } from 'vitest';
import { FOLDER_POPUP_GAP, folderPopupPlacement } from './folderPopupPlacement';

const VW = 1600;
const VH = 1000;
const W = 200;
const H = 160;

function box(left: number, top: number, width: number, height: number) {
  return { left, top, right: left + width, bottom: top + height };
}

describe('folderPopupPlacement', () => {
  it('on a rail docked on top, opens BELOW the rail, centred under the folder', () => {
    const rail = box(0, 36, VW, 52);
    const anchor = box(900, 44, 36, 36);
    const pos = folderPopupPlacement({ side: 'top', anchor, rail, width: W, height: H, viewportW: VW, viewportH: VH, viewportTop: 36 });
    expect(pos.top).toBe(rail.bottom + FOLDER_POPUP_GAP);
    expect(pos.left).toBe(918 - W / 2);
  });

  it('on a rail docked at the bottom, opens ABOVE it', () => {
    const rail = box(0, VH - 52, VW, 52);
    const anchor = box(900, VH - 44, 36, 36);
    const pos = folderPopupPlacement({ side: 'bottom', anchor, rail, width: W, height: H, viewportW: VW, viewportH: VH });
    expect(pos.top + H).toBe(rail.top - FOLDER_POPUP_GAP);
  });

  it('on a side rail, opens beside it, towards the board', () => {
    const left = folderPopupPlacement({ side: 'left', anchor: box(8, 400, 36, 36), rail: box(0, 36, 52, 964), width: W, height: H, viewportW: VW, viewportH: VH });
    expect(left.left).toBe(52 + FOLDER_POPUP_GAP);
    expect(left.top).toBe(418 - H / 2);
    const right = folderPopupPlacement({ side: 'right', anchor: box(VW - 44, 400, 36, 36), rail: box(VW - 52, 36, 52, 964), width: W, height: H, viewportW: VW, viewportH: VH });
    expect(right.left + W).toBe(VW - 52 - FOLDER_POPUP_GAP);
  });

  it('stays inside the window when the folder sits at the end of a top rail', () => {
    const pos = folderPopupPlacement({ side: 'top', anchor: box(VW - 50, 44, 36, 36), rail: box(0, 36, VW, 52), width: W, height: H, viewportW: VW, viewportH: VH });
    expect(pos.left + W).toBeLessThanOrEqual(VW);
  });
});

describe('a folder taller than the room beside the rail (never over the rail)', () => {
  const VW2 = 1280;
  for (const [items, VH2] of [[3, 720], [18, 720], [25, 1000]] as const) {
    const height = 46 + items * 34;
    it(`${items} rows (${height} px) in a ${VH2} px window, rail on top: starts under the rail and scrolls past the room`, () => {
      const rail = { left: 0, top: 36, right: VW2, bottom: 88 };
      const pos = folderPopupPlacement({ side: 'top', anchor: { left: 600, top: 44, right: 636, bottom: 80 }, rail, width: 200, height, viewportW: VW2, viewportH: VH2, viewportTop: 36 });
      expect(pos.top).toBe(rail.bottom + FOLDER_POPUP_GAP);
      expect(pos.top + Math.min(height, pos.maxHeight)).toBeLessThanOrEqual(VH2 - 8);
    });
    it(`${items} rows (${height} px) in a ${VH2} px window, rail at the bottom: ends above the rail, under the title bar`, () => {
      const rail = { left: 0, top: VH2 - 52, right: VW2, bottom: VH2 };
      const pos = folderPopupPlacement({ side: 'bottom', anchor: { left: 600, top: VH2 - 44, right: 636, bottom: VH2 - 8 }, rail, width: 200, height, viewportW: VW2, viewportH: VH2, viewportTop: 36 });
      expect(pos.top + Math.min(height, pos.maxHeight)).toBeLessThanOrEqual(rail.top - FOLDER_POPUP_GAP);
      expect(pos.top).toBeGreaterThanOrEqual(36 + 8);
    });
  }

  it('on a side rail, a folder near the top starts under the title bar', () => {
    const pos = folderPopupPlacement({ side: 'left', anchor: box(8, 40, 36, 36), rail: box(0, 36, 52, 964), width: W, height: 300, viewportW: VW, viewportH: VH, viewportTop: 36 });
    expect(pos.top).toBeGreaterThanOrEqual(36 + 8);
  });
});
