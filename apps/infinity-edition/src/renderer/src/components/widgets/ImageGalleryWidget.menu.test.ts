// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ImageGalleryWidget.menu.test.ts — the context menu stays inside the widget.
 *
 * Field 2026-08-25: « quand je clic droit la modale est cachée si le widget est
 * pas déployé ». It was never hidden — it was CUT. Only the top-left corner was
 * clamped, so a right-click near the right or bottom edge put the menu past a
 * widget that clips, and the entries were sliced off mid-word.
 *
 * jsdom reports every offset/client size as 0, so a DOM test would assert this
 * against a zero-sized world and pass no matter what the code did. The
 * arithmetic is the feature; the arithmetic is what is tested.
 */
import { describe, it, expect } from 'vitest';
import { clampMenuIntoBox } from './imageGalleryMenu';

const MENU = { w: 190, h: 160 };
const BOX = { w: 600, h: 400 };

describe('clampMenuIntoBox', () => {
  it('leaves a click with room to spare exactly where it landed', () => {
    expect(clampMenuIntoBox({ x: 100, y: 80 }, MENU, BOX)).toEqual({ x: 100, y: 80 });
  });

  it('pulls a click near the RIGHT edge back in — the cut-off "Envoyer au cha…"', () => {
    const { x } = clampMenuIntoBox({ x: 560, y: 80 }, MENU, BOX);
    expect(x).toBe(BOX.w - MENU.w - 4);
    expect(x + MENU.w).toBeLessThanOrEqual(BOX.w);
  });

  it('pulls a click near the BOTTOM edge back in', () => {
    const { y } = clampMenuIntoBox({ x: 100, y: 380 }, MENU, BOX);
    expect(y).toBe(BOX.h - MENU.h - 4);
    expect(y + MENU.h).toBeLessThanOrEqual(BOX.h);
  });

  it('handles the corner — both axes at once', () => {
    const p = clampMenuIntoBox({ x: 590, y: 395 }, MENU, BOX);
    expect(p.x + MENU.w).toBeLessThanOrEqual(BOX.w);
    expect(p.y + MENU.h).toBeLessThanOrEqual(BOX.h);
  });

  it('never returns a negative corner when the widget is smaller than the menu', () => {
    // The un-deployed widget, which is where this was reported. The menu cannot
    // fit: cropped at the bottom is the answer, pinned off the top-left is not.
    const p = clampMenuIntoBox({ x: 40, y: 40 }, MENU, { w: 120, h: 90 });
    expect(p).toEqual({ x: 4, y: 4 });
  });

  it('grows the correction when the submenu unfolds — the taller menu is the overflowing one', () => {
    const short = clampMenuIntoBox({ x: 100, y: 300 }, { w: 190, h: 120 }, BOX);
    const tall = clampMenuIntoBox({ x: 100, y: 300 }, { w: 190, h: 320 }, BOX);
    expect(short.y).toBe(276);
    expect(tall.y).toBeLessThan(short.y);
    expect(tall.y + 320).toBeLessThanOrEqual(BOX.h);
  });
});
