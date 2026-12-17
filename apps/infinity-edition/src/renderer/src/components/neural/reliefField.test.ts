// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * reliefField — the density map under the constellation: higher where more
 * memories are, contour lines between bands, nothing where there are none.
 */
import { describe, it, expect } from 'vitest';
import { buildRelief, marchingSquares, RELIEF_BANDS } from './reliefField';

function alphaAt(r: ReturnType<typeof buildRelief>, wx: number, wy: number): number {
  if (!r) return -1;
  const px = Math.round(((wx - r.x) / r.w) * (r.width - 1));
  const py = Math.round(((wy - r.y) / r.h) * (r.height - 1));
  return r.data[(py * r.width + px) * 4 + 3]!;
}

describe('reliefField', () => {
  it('has no relief for a handful of points', () => {
    expect(buildRelief([{ x: 0, y: 0 }, { x: 1, y: 1 }], '#5aa9ff')).toBeNull();
  });

  it('covers every point with a margin, in world units', () => {
    const pts = [{ x: -100, y: -50 }, { x: 100, y: 50 }, { x: 0, y: 0 }];
    const r = buildRelief(pts, '#5aa9ff')!;
    expect(r.x).toBeLessThan(-100);
    expect(r.y).toBeLessThan(-50);
    expect(r.x + r.w).toBeGreaterThan(100);
    expect(r.y + r.h).toBeGreaterThan(50);
    expect(r.data.length).toBe(r.width * r.height * 4);
  });

  it('is higher (more opaque) where memories crowd than on empty ground', () => {
    const pts = [
      ...Array.from({ length: 200 }, (_, i) => ({ x: Math.cos(i) * 5, y: Math.sin(i) * 5 })),
      { x: 300, y: 300 }, { x: -300, y: -300 },
    ];
    const r = buildRelief(pts, '#5aa9ff')!;
    const centre = alphaAt(r, 0, 0);
    const empty = alphaAt(r, 150, -150);
    expect(centre).toBeGreaterThan(0);
    expect(empty).toBe(0);
  });

  it('traces contour lines as world-space vectors around a peak, lower levels wider', () => {
    const pts = Array.from({ length: 300 }, (_, i) => ({ x: Math.cos(i) * (i % 40), y: Math.sin(i) * (i % 40) }));
    const r = buildRelief(pts, '#5aa9ff')!;
    expect(r.contours.length).toBeGreaterThan(2);
    expect(r.contours.every((c) => c.level >= 1 && c.level <= RELIEF_BANDS && c.segments.length % 4 === 0)).toBe(true);
    const extent = (seg: Float32Array) => { let m = 0; for (let i = 0; i < seg.length; i += 2) m = Math.max(m, Math.hypot(seg[i]!, seg[i + 1]!)); return m; };
    const low = r.contours[0]!, high = r.contours[r.contours.length - 1]!;
    expect(extent(low.segments)).toBeGreaterThan(extent(high.segments));
    // Every contour point lies inside the image's world rectangle.
    for (const c of r.contours) for (let i = 0; i < c.segments.length; i += 2) {
      expect(c.segments[i]!).toBeGreaterThanOrEqual(r.x - 1e-3);
      expect(c.segments[i]!).toBeLessThanOrEqual(r.x + r.w + 1e-3);
    }
  });

  it('marching squares: a single raised cell is closed by four segments, placed by interpolation', () => {
    // 3×3 field, centre 1, rest 0, threshold 0.25: a diamond around the centre.
    // Not 0.5 — halfway is also what a "no interpolation" midpoint gives.
    const f = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const segs = marchingSquares(f, 3, 3, 0.25);
    expect(segs.length).toBe(4 * 4);
    // The field falls from 1 to 0 over one cell, so 0.25 is 0.75 from the centre.
    for (let i = 0; i < segs.length; i += 2) {
      const d = Math.hypot(segs[i]! - 1, segs[i + 1]! - 1);
      expect(d).toBeCloseTo(0.75, 5);
    }
  });

  it('marching squares: nothing on a flat field, above or below the threshold', () => {
    expect(marchingSquares(new Float32Array(9).fill(0), 3, 3, 0.5)).toEqual([]);
    expect(marchingSquares(new Float32Array(9).fill(1), 3, 3, 0.5)).toEqual([]);
  });

  it('tints with the colour it is given, and falls back to blue on an unreadable one', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 7 }));
    const red = buildRelief(pts, '#ff0000')!;
    const k = Array.from(red.data).findIndex((v, i) => i % 4 === 3 && v > 0) - 3;
    expect([red.data[k], red.data[k + 1], red.data[k + 2]]).toEqual([255, 0, 0]);
    const odd = buildRelief(pts, 'var(--x)')!;
    const j = Array.from(odd.data).findIndex((v, i) => i % 4 === 3 && v > 0) - 3;
    expect(odd.data[j + 2]).toBeGreaterThan(odd.data[j]!);
  });

  it('ignores a point that is not a number instead of losing the whole map', () => {
    const pts = [...Array.from({ length: 30 }, (_, i) => ({ x: i, y: 0 })), { x: Number.NaN, y: 3 }];
    expect(buildRelief(pts, '#5aa9ff')).not.toBeNull();
  });
});
