// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * contextMenuPlacement.test.ts — where a right-click menu lands, and how tall
 * it is allowed to be.
 *
 * The case this exists for: a menu opened near the BOTTOM edge, taller than the
 * space under the cursor. Clamping the position alone handles that only while
 * the menu is shorter than the screen; past that, the old code gave up and let
 * the rows fall off with nothing to scroll.
 */
import { describe, it, expect } from 'vitest';
import { placeContextMenu, menuMaxHeight, VIEWPORT_MARGIN } from './contextMenuPlacement';

const VW = 1440;
const VH = 900;
const W = 236;
const place = (x: number, y: number, height: number, viewportH = VH) =>
  placeContextMenu({ x, y, width: W, height, viewportW: VW, viewportH });

describe('placeContextMenu', () => {
  it('leaves a menu that fits exactly where the cursor is', () => {
    const box = place(400, 300, 200);
    expect(box.left).toBe(400);
    expect(box.top).toBe(300);
  });

  it('lifts a menu opened near the bottom so its LAST row is on screen', () => {
    const box = place(400, 820, 400);
    expect(box.top).toBe(VH - 400 - VIEWPORT_MARGIN);
    expect(box.top + 400).toBeLessThanOrEqual(VH - VIEWPORT_MARGIN);
  });

  it('pulls a menu opened near the right edge back inside', () => {
    const box = place(VW - 20, 100, 200);
    expect(box.left).toBe(VW - W - VIEWPORT_MARGIN);
  });

  it('caps the height of a menu taller than the viewport instead of overflowing', () => {
    const tall = 2000;
    const box = place(400, 820, tall);
    expect(box.maxHeight).toBe(VH - 2 * VIEWPORT_MARGIN);
    expect(box.maxHeight).toBeLessThan(tall);
    // Capped, it starts at the top margin and ends at the bottom one.
    expect(box.top).toBe(VIEWPORT_MARGIN);
    expect(box.top + box.maxHeight).toBe(VH - VIEWPORT_MARGIN);
  });

  it('keeps a menu just under the cap fully inside the viewport', () => {
    const box = place(400, 500, 890);
    expect(box.top).toBe(VIEWPORT_MARGIN);
    expect(box.top + Math.min(890, box.maxHeight)).toBeLessThanOrEqual(VH - VIEWPORT_MARGIN);
  });

  it('keeps a tall menu below the title bar, whose clicks Windows takes to move the window', () => {
    const TITLE = 36;
    const box = placeContextMenu({
      x: 400, y: 820, width: W, height: 2000, viewportW: VW, viewportH: VH, viewportTop: TITLE,
    });
    expect(box.top).toBe(TITLE + VIEWPORT_MARGIN);
    expect(box.maxHeight).toBe(VH - TITLE - 2 * VIEWPORT_MARGIN);
    expect(box.top + box.maxHeight).toBe(VH - VIEWPORT_MARGIN);
  });

  it('never places a menu above or left of the margin, whatever the cursor says', () => {
    const box = place(-500, -500, 200);
    expect(box.left).toBe(VIEWPORT_MARGIN);
    expect(box.top).toBe(VIEWPORT_MARGIN);
  });

  it('stays at the margin on a viewport too small for any menu at all', () => {
    const box = placeContextMenu({
      x: 10, y: 10, width: W, height: 300, viewportW: 100, viewportH: 100,
    });
    expect(box.left).toBe(VIEWPORT_MARGIN);
    expect(box.top).toBe(VIEWPORT_MARGIN);
    expect(box.maxHeight).toBe(100 - 2 * VIEWPORT_MARGIN);
  });

  it('never returns a negative cap, even on a degenerate viewport', () => {
    expect(menuMaxHeight(0)).toBe(0);
    expect(menuMaxHeight(4)).toBe(0);
  });

  it('re-places the same menu when the window gets shorter', () => {
    const roomy = place(400, 300, 500, 900);
    const cramped = place(400, 300, 500, 600);
    expect(roomy.top).toBe(300);
    expect(cramped.top).toBe(600 - 500 - VIEWPORT_MARGIN);
    expect(cramped.maxHeight).toBeLessThan(roomy.maxHeight);
  });
});
