// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { frameBoxes, showsPixels, textBarSpot, TEXT_BAR_H, TEXT_BAR_W, ZOOM_MAX, ZOOM_MIN } from './boardView';

describe('frameBoxes', () => {
  it('puts the centre of the boxes in the centre of the viewport', () => {
    const v = frameBoxes([{ x: 1000, y: 2000, w: 200, h: 100 }], 800, 600)!;
    expect(v.x + 1100 * v.zoom).toBeCloseTo(400);
    expect(v.y + 2050 * v.zoom).toBeCloseTo(300);
  });

  it('frames several boxes together, never closer than the cap', () => {
    const v = frameBoxes([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }], 800, 600)!;
    expect(v.zoom).toBe(1.5);
    expect(v.x + 15 * v.zoom).toBeCloseTo(400);
  });

  it('zooms out to fit what is wide, down to the floor and no further', () => {
    const v = frameBoxes([{ x: 0, y: 0, w: 1e6, h: 10 }], 800, 600)!;
    expect(v.zoom).toBe(ZOOM_MIN);
  });

  it('says nothing about no boxes, or a viewport not laid out yet', () => {
    expect(frameBoxes([], 800, 600)).toBeNull();
    expect(frameBoxes([{ x: 0, y: 0, w: 1, h: 1 }], 0, 600)).toBeNull();
  });

  it('never touches the tilt: the caller keeps it', () => {
    expect(frameBoxes([{ x: 0, y: 0, w: 1, h: 1 }], 800, 600)).not.toHaveProperty('rot');
  });
});

describe('boardView — the depth of the zoom (field 2026-09-30)', () => {
  it('goes far out and deep in', () => {
    expect(ZOOM_MIN).toBeLessThanOrEqual(0.02);
    expect(ZOOM_MAX).toBeGreaterThanOrEqual(20);
  });

  it('draws the pixels square only once the person is looking AT them', () => {
    // A 1024 px picture shown 3 072 px wide: 3 screen px per picture px.
    expect(showsPixels(3072, 1024)).toBe(true);
    expect(showsPixels(3000, 1024)).toBe(false);
    // A 4 000 px photo at the same width is still far from its pixels.
    expect(showsPixels(3072, 4000)).toBe(false);
    // A picture not loaded yet is not "tiny".
    expect(showsPixels(99999, 0)).toBe(false);
  });
});

describe('boardView — where the text bar floats (doc 92 §22.1)', () => {
  const room = { w: 1000, h: 600 };
  it('just above the text', () => {
    expect(textBarSpot({ left: 200, top: 300, bottom: 360 }, room)).toEqual({ left: 200, top: 300 - TEXT_BAR_H - 8 });
  });
  it('below it when the text touches the top of the board', () => {
    expect(textBarSpot({ left: 200, top: 10, bottom: 80 }, room).top).toBe(88);
  });
  it('never outside the board, on either side', () => {
    expect(textBarSpot({ left: -500, top: 300, bottom: 360 }, room).left).toBe(4);
    expect(textBarSpot({ left: 990, top: 300, bottom: 360 }, room).left).toBe(1000 - TEXT_BAR_W - 4);
    expect(textBarSpot({ left: 200, top: -900, bottom: 5000 }, room).top).toBe(600 - TEXT_BAR_H - 4);
  });
});
