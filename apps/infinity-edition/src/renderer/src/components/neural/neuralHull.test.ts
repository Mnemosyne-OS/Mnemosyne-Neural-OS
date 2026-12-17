// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralHull — the outline follows the group, not a circle around its box.
 */
import { describe, it, expect } from 'vitest';
import { convexHull, hullCentroid, hullTop } from './neuralHull';

describe('convexHull', () => {
  it('drops interior points and keeps the corners, counter-clockwise', () => {
    const hull = convexHull([
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
      { x: 5, y: 5 }, { x: 2, y: 7 }, { x: 8, y: 3 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).toEqual(expect.arrayContaining([
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
    ]));
    // Counter-clockwise: the signed area is positive.
    let area = 0;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      if (!a || !b) throw new Error('hull vertex missing');
      area += a.x * b.y - b.x * a.y;
    }
    expect(area).toBeGreaterThan(0);
  });

  it('answers the small cases without inventing vertices', () => {
    expect(convexHull([])).toEqual([]);
    expect(convexHull([{ x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }]);
    expect(convexHull([{ x: 3, y: 4 }, { x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }]);
    expect(convexHull([{ x: 0, y: 0 }, { x: 5, y: 5 }])).toHaveLength(2);
  });

  it('reduces collinear points to their two extremes', () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]);
    expect(hull).toEqual(expect.arrayContaining([{ x: 0, y: 0 }, { x: 3, y: 3 }]));
    expect(hull).toHaveLength(2);
  });

  it('a long flat group gets a flat hull, not a circle as tall as it is wide', () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: (i % 3) * 4 }));
    const hull = convexHull(pts);
    const ys = hull.map(p => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(8);
    expect(hullTop(hull)).toBe(0);
  });
});

describe('hullCentroid', () => {
  it('sits in the middle of a square and at the origin for nothing', () => {
    expect(hullCentroid([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }])).toEqual({ x: 5, y: 5 });
    expect(hullCentroid([])).toEqual({ x: 0, y: 0 });
  });
});
