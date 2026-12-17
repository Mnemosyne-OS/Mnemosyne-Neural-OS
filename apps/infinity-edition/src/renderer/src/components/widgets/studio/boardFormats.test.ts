// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * boardFormats.test.ts — a format that promises pixels must produce them.
 *
 * The lie to guard against is the printed one: "A4" chosen in a dropdown and
 * discovered at 595 px wide on the day it goes to a printer. Centimetres and
 * pixels are two different facts and both are held here.
 */
import { describe, it, expect } from 'vitest';
import {
  BOARD_FORMATS, FRAME_LONG_SIDE, FREE_FORMAT_ID,
  exportPixels, exportScale, formatById, formatLabel, frameRect, isFree,
} from './boardFormats';

describe('the paper sizes', () => {
  it('are the real ones at 300 dpi', () => {
    // 21 × 29,7 cm at 300 dpi. The number every layout app shows for A4.
    expect(formatById('a4').px).toEqual({ w: 2480, h: 3508 });
    expect(formatById('a3').px).toEqual({ w: 3508, h: 4961 });
    expect(formatById('a5').px).toEqual({ w: 1748, h: 2480 });
  });

  it('offer both orientations, and they are each other turned', () => {
    const p = formatById('a4');
    const l = formatById('a4l');
    expect(l.px).toEqual({ w: p.px.h, h: p.px.w });
  });

  it('carry their dpi, because centimetres alone are not a pixel size', () => {
    for (const f of BOARD_FORMATS.filter(x => x.group === 'print')) {
      expect(f.dpi).toBe(300);
      expect(f.cm).toBeTruthy();
    }
  });
});

describe('what the label says', () => {
  it('shows the name, the paper size AND what it actually produces', () => {
    // 🚨 Someone picks A4 for the centimetres and gets pixels. Both, always.
    expect(formatLabel(formatById('a4'), 'free')).toBe('A4 · 21 × 29.7 cm · 2480 × 3508 px');
  });

  it('shows pixels alone for a screen size, without repeating itself', () => {
    expect(formatLabel(formatById('sq1080'), 'free')).toBe('1080 × 1080 px');
  });

  it('calls the infinite plane whatever the reader\'s language calls it', () => {
    expect(formatLabel(formatById(FREE_FORMAT_ID), 'Infinite')).toBe('Infinite');
  });
});

describe('the frame on the board', () => {
  it('has none for the infinite plane', () => {
    expect(isFree(formatById(FREE_FORMAT_ID))).toBe(true);
    expect(frameRect(formatById(FREE_FORMAT_ID))).toBeNull();
  });

  it('is laid out at a workable size, NOT at its pixel size', () => {
    // 🪤 An A2 frame drawn at 4961 board points would dwarf every plane, and
    // composing inside it would mean scaling each picture up by ten.
    const rect = frameRect(formatById('a2'))!;
    expect(Math.max(rect.w, rect.h)).toBe(FRAME_LONG_SIDE);
    expect(rect.w).toBeLessThan(formatById('a2').px.w);
  });

  it('keeps the format\'s own proportions', () => {
    const f = formatById('story');
    const rect = frameRect(f)!;
    expect(rect.w / rect.h).toBeCloseTo(f.px.w / f.px.h, 2);
  });

  it('is centred on the origin, where the first plane lands', () => {
    const rect = frameRect(formatById('sq2048'))!;
    expect(rect.x + rect.w / 2).toBeCloseTo(0, 0);
    expect(rect.y + rect.h / 2).toBeCloseTo(0, 0);
  });
});

describe('the promise an export has to keep', () => {
  it('scales the layout back up to the declared pixels', () => {
    for (const f of BOARD_FORMATS.filter(x => !isFree(x))) {
      const rect = frameRect(f)!;
      // Rounding the frame to whole board points costs a fraction of a pixel;
      // a whole pixel would be a format that does not produce its own size.
      expect(rect.w * exportScale(f)).toBeCloseTo(f.px.w, 0);
    }
  });

  it('🚨 a framed export renders EXACTLY the promised pixels, both axes (A2 was 4961 × 7012)', () => {
    for (const f of BOARD_FORMATS.filter(x => !isFree(x))) {
      const rect = frameRect(f)!;
      expect(exportPixels(f, rect, exportScale(f), true), f.id).toEqual({ w: f.px.w, h: f.px.h });
    }
  });

  it('a free export is the bounds at its scale', () => {
    expect(exportPixels(formatById(FREE_FORMAT_ID), { w: 320, h: 200 }, 2, false)).toEqual({ w: 640, h: 400 });
  });

  it('scales by one on the infinite plane, where nothing was promised', () => {
    expect(exportScale(formatById(FREE_FORMAT_ID))).toBe(1);
  });
});

describe('the list itself', () => {
  it('starts with the infinite plane, which is the default', () => {
    expect(BOARD_FORMATS[0]!.id).toBe(FREE_FORMAT_ID);
  });

  it('has no duplicate id, or a selector would show two identical rows', () => {
    const ids = BOARD_FORMATS.map(f => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('answers an unknown id with the free plane rather than throwing', () => {
    // Stored user data: a format id from a future version must not break a load.
    expect(formatById('a-format-from-2027').id).toBe(FREE_FORMAT_ID);
  });
});
