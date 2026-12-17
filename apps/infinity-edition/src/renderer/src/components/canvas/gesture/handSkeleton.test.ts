// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * handSkeleton.test.ts — the projection, which has one way of being wrong and
 * no way of being noticed by eye: a hand stretched by the difference between
 * the camera's aspect ratio and the screen's still looks like a hand.
 */
import { describe, it, expect } from 'vitest';
import { projectHand, isDrawable, HAND_CONNECTIONS, PINCH_TIPS } from './handSkeleton';
import { padPointFromHand } from './gesturePadStatus';

const OPTS = { width: 1920, height: 1080, aspect: 4 / 3 };

describe('projectHand', () => {
  it('puts the centre of the frame at the centre of the overlay', () => {
    const [p] = projectHand([{ x: 0.5, y: 0.5 }], OPTS);
    expect(p?.x).toBeCloseTo(960);
    expect(p?.y).toBeCloseTo(540);
  });

  it('🚨 keeps the hand undistorted: equal normalised steps scale by the aspect', () => {
    // x is normalised by WIDTH and y by HEIGHT, so the same normalised
    // distance is `aspect` times longer in pixels horizontally. Getting this
    // wrong splays every finger on a 16:9 screen and nobody can see it.
    const [a, b, c] = projectHand(
      [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.5, y: 0.6 }],
      OPTS,
    );
    const dx = (b?.x as number) - (a?.x as number);
    const dy = (c?.y as number) - (a?.y as number);
    expect(dx / dy).toBeCloseTo(OPTS.aspect);
  });

  it('fits the whole frame inside the overlay, letterboxed, never cropped', () => {
    const corners = projectHand([{ x: 0, y: 0 }, { x: 1, y: 1 }], OPTS);
    const [topLeft, bottomRight] = corners;
    expect(topLeft?.x).toBeGreaterThanOrEqual(0);
    expect(topLeft?.y).toBeCloseTo(0);            // height is the tight axis here
    expect(bottomRight?.x).toBeLessThanOrEqual(OPTS.width);
    expect(bottomRight?.y).toBeCloseTo(OPTS.height);
  });

  it('fits against the WIDTH when the overlay is taller than the camera frame', () => {
    const tall = { width: 400, height: 1200, aspect: 4 / 3 };
    const [topLeft, bottomRight] = projectHand([{ x: 0, y: 0 }, { x: 1, y: 1 }], tall);
    expect(topLeft?.x).toBeCloseTo(0);
    expect(bottomRight?.x).toBeCloseTo(400);
    expect(bottomRight?.y).toBeLessThanOrEqual(1200);
  });

  it('honours a fit factor without moving the centre', () => {
    const half = projectHand([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], { ...OPTS, fit: 0.5 });
    const full = projectHand([{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], OPTS);
    const halfWidth = (half[1]?.x as number) - (half[0]?.x as number);
    const fullWidth = (full[1]?.x as number) - (full[0]?.x as number);
    expect(halfWidth).toBeCloseTo(fullWidth / 2);
    expect((half[0]?.x as number) + halfWidth / 2).toBeCloseTo(960);
  });

  it('🎭 passes a non-finite point through as non-finite, never clamped to an edge', () => {
    const [p] = projectHand([{ x: NaN, y: 0.5 }], OPTS);
    expect(Number.isFinite(p?.x)).toBe(false);
    expect(p?.y).toBeCloseTo(540);   // the half it COULD read is still read
  });

  it('keeps the array aligned so an index still means the same joint', () => {
    const points = Array.from({ length: 21 }, (_, i) => ({ x: i / 21, y: 0.5 }));
    points[7] = { x: NaN, y: NaN };
    const out = projectHand(points, OPTS);
    expect(out).toHaveLength(21);
    expect(isDrawable(out[7])).toBe(false);
    expect(isDrawable(out[8])).toBe(true);
  });
});

describe('projectHand through a zone (the studio draws where the engine aims)', () => {
  const zone = { x0: 0.2, x1: 0.8, y0: 0.2, y1: 0.8 };
  it('stretches the zone over the overlay, and lets the rest fall off it', () => {
    const [a, b, c] = projectHand([{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.8 }, { x: 0.1, y: 0.5 }], { width: 1200, height: 600, aspect: 16 / 9, zone });
    expect(a).toEqual({ x: 0, y: 0 });
    expect(b?.x).toBeCloseTo(600, 6);
    expect(b?.y).toBeCloseTo(600, 6);
    expect(c?.x).toBeCloseTo(-200, 6);
  });

  it('matches padPointFromHand inside the zone, so the drawn tip is the cursor', () => {
    const [p] = projectHand([{ x: 0.37, y: 0.61 }], { width: 1000, height: 800, aspect: 4 / 3, zone });
    const q = padPointFromHand(0.37, 0.61, 1000, 800);
    expect(p?.x).toBeCloseTo(q.x, 6);
    expect(p?.y).toBeCloseTo(q.y, 6);
  });
});

describe('the topology', () => {
  it('names only real landmark indices', () => {
    for (const [a, b] of HAND_CONNECTIONS) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(21);
    }
  });

  it('reaches every one of the 21 landmarks — a joint no bone touches is invisible', () => {
    const touched = new Set<number>();
    for (const [a, b] of HAND_CONNECTIONS) { touched.add(a); touched.add(b); }
    for (let i = 0; i < 21; i++) expect(touched.has(i)).toBe(true);
  });

  it('marks the two fingertips the pinch is measured between', () => {
    expect(PINCH_TIPS.thumb).toBe(4);
    expect(PINCH_TIPS.index).toBe(8);
  });
});
