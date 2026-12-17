// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { lineColors, textPlaneFor, toScanLines, zoneForLine, type ScanLine } from './textScanModel';

const quad = (x: number, y: number, w: number, h: number): Array<[number, number]> =>
  [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

describe('textScanModel — the OCR answer in the studio\'s units (doc 92 §20)', () => {
  it('pixels become fractions of the picture, and the quad is kept for the eraser', () => {
    const [line] = toScanLines([{ text: 'SOLDES', score: 0.96, box: quad(60, 85, 603, 70) }], 900, 360);
    expect(line?.box.x).toBeCloseTo(60 / 900);
    expect(line?.box.y).toBeCloseTo(85 / 360);
    expect(line?.box.w).toBeCloseTo(603 / 900);
    expect(line?.box.h).toBeCloseTo(70 / 360);
    expect(line?.quad).toHaveLength(4);
  });

  it('reads top to bottom, and left to right on one line', () => {
    const lines = toScanLines([
      { text: 'bottom', score: 1, box: quad(10, 200, 50, 20) },
      { text: 'right', score: 1, box: quad(300, 12, 50, 20) },
      { text: 'left', score: 1, box: quad(10, 10, 50, 20) },
    ], 400, 300);
    expect(lines.map(l => l.text)).toEqual(['left', 'right', 'bottom']);
  });

  it('drops empty words, flat boxes, and everything when the picture has no size', () => {
    expect(toScanLines([{ text: '  ', score: 1, box: quad(0, 0, 10, 10) }], 100, 100)).toEqual([]);
    expect(toScanLines([{ text: 'x', score: 1, box: [[0, 0], [10, 0], [20, 0]] }], 100, 100)).toEqual([]);
    expect(toScanLines([{ text: 'x', score: 1, box: quad(0, 0, 10, 10) }], 0, 100)).toEqual([]);
  });
});

describe('textScanModel — the zone a model redraws', () => {
  it('the line with a margin of half its height, inside the picture', () => {
    const line: ScanLine = { text: 'x', score: 1, quad: [], box: { x: 0.1, y: 0.4, w: 0.5, h: 0.1 } };
    const z = zoneForLine(line);
    expect(z.x).toBeCloseTo(0.05);
    expect(z.y).toBeCloseTo(0.35);
    expect(z.w).toBeCloseTo(0.6);
    expect(z.h).toBeCloseTo(0.2);
    const edge = zoneForLine({ ...line, box: { x: 0, y: 0.95, w: 1, h: 0.05 } });
    expect(edge.x).toBe(0);
    expect(edge.y + edge.h).toBeLessThanOrEqual(1);
  });
});

describe('textScanModel — the colours of a line', () => {
  /** A w×h RGBA block of one colour, with a stroke of another in the middle. */
  function block(w: number, h: number, bg: [number, number, number], ink?: [number, number, number]): number[] {
    const out: number[] = [];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const onStroke = ink && y >= h / 3 && y < (2 * h) / 3 && x >= w / 4 && x < (3 * w) / 4;
        const c = onStroke ? ink! : bg;
        out.push(c[0], c[1], c[2], 255);
      }
    }
    return out;
  }

  it('background from the border, text from the strokes', () => {
    const c = lineColors(block(40, 12, [200, 30, 30], [255, 255, 255]), 40, 12);
    expect(c.background).toBe('#c81e1e');
    expect(c.text).toBe('#ffffff');
  });

  it('no stroke to read: a colour that contrasts with the background, never the same one', () => {
    expect(lineColors(block(20, 10, [250, 250, 250]), 20, 10).text).toBe('#000000');
    expect(lineColors(block(20, 10, [10, 10, 40]), 20, 10).text).toBe('#ffffff');
  });

  it('a block too small or too short is refused with a readable default', () => {
    expect(lineColors([1, 2, 3], 1, 1)).toEqual({ text: '#ffffff', background: '#000000' });
  });
});

describe('textScanModel — the text layer that replaces a line', () => {
  it('sits over the line, sized from its height, with room to grow', () => {
    const line: ScanLine = { text: 'old', score: 1, quad: [], box: { x: 0.1, y: 0.25, w: 0.5, h: 0.2 } };
    const spot = textPlaneFor({ x: 1000, y: 500, w: 400, h: 200 }, line, 'New', '#ffcc00');
    expect(spot.x).toBe(1040);
    expect(spot.y).toBe(550);
    expect(spot.w).toBe(260);
    expect(spot.text).toMatchObject({ value: 'New', color: '#ffcc00', size: 32 });
  });

  it('a hairline or a huge line stays within the text size limits', () => {
    const tiny: ScanLine = { text: 'x', score: 1, quad: [], box: { x: 0, y: 0, w: 0.1, h: 0.001 } };
    expect(textPlaneFor({ x: 0, y: 0, w: 100, h: 100 }, tiny, 'a', '#fff').text.size).toBeGreaterThanOrEqual(8);
    const huge: ScanLine = { text: 'x', score: 1, quad: [], box: { x: 0, y: 0, w: 1, h: 1 } };
    expect(textPlaneFor({ x: 0, y: 0, w: 100, h: 5000 }, huge, 'a', '#fff').text.size).toBeLessThanOrEqual(400);
  });
});
