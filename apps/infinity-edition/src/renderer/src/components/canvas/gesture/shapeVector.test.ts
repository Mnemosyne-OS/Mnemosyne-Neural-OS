// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * shapeVector.test.ts — the twelve numbers of a hand shape (doc 106 §31.3)
 * stay the same when the hand moves away, turns in the image plane, or is
 * the other hand; an unreadable point gives no shape at all.
 */
import { describe, it, expect } from 'vitest';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import { shapeOf, shapeDistance, medianShape, SHAPE_LENGTH } from './shapeVector';

/** A plausible hand: wrist at the origin of the hand, fingers up, some bent. */
function baseHand(): [number, number][] {
  return [
    [0, 0],                                        // 0 wrist
    [-0.04, -0.03], [-0.07, -0.06], [-0.09, -0.09], [-0.1, -0.12], // thumb 1-4
    [-0.03, -0.1], [-0.035, -0.14], [-0.037, -0.17], [-0.038, -0.2], // index 5-8
    [0, -0.1], [0, -0.15], [0, -0.18], [0, -0.21],                 // middle 9-12
    [0.025, -0.095], [0.03, -0.12], [0.028, -0.1], [0.025, -0.09], // ring 13-16 (bent)
    [0.05, -0.085], [0.055, -0.1], [0.05, -0.085], [0.047, -0.08], // pinky 17-20 (bent)
  ];
}

/** Place the hand: scale, rotate in the image plane, mirror, translate. */
function place(pts: [number, number][], opts: { scale?: number; angle?: number; mirror?: boolean; at?: [number, number] } = {}): NormalizedLandmark[] {
  const { scale = 1, angle = 0, mirror = false, at = [0.5, 0.6] } = opts;
  const c = Math.cos(angle), s = Math.sin(angle);
  return pts.map(([x0, y0]) => {
    const x = (mirror ? -x0 : x0) * scale;
    const y = y0 * scale;
    return { x: at[0] + x * c - y * s, y: at[1] + x * s + y * c, z: 0, visibility: 1 };
  });
}

describe('the shape of a hand', () => {
  it('has twelve numbers', () => {
    expect(shapeOf(place(baseHand()))).toHaveLength(SHAPE_LENGTH);
  });

  it('does not change with the distance to the camera', () => {
    const near = shapeOf(place(baseHand()));
    const far = shapeOf(place(baseHand(), { scale: 0.4 }));
    expect(shapeDistance(near, far)).toBeCloseTo(0, 6);
  });

  it('does not change when the hand turns in the image plane', () => {
    const upright = shapeOf(place(baseHand()));
    const tilted = shapeOf(place(baseHand(), { angle: 0.7 }));
    expect(shapeDistance(upright, tilted)).toBeCloseTo(0, 6);
  });

  it('the other hand gives the same shape', () => {
    expect(shapeDistance(shapeOf(place(baseHand())), shapeOf(place(baseHand(), { mirror: true })))).toBeCloseTo(0, 6);
  });

  it('a different pose is measurably far', () => {
    const fist = baseHand();
    // Index and middle curled too.
    fist[8] = [-0.035, -0.12]; fist[12] = [0, -0.12];
    expect(shapeDistance(shapeOf(place(baseHand())), shapeOf(place(fist)))!).toBeGreaterThan(0.2);
  });

  it('🎭 one unreadable point gives no shape, never eleven numbers', () => {
    const lm = place(baseHand());
    lm[16] = { x: NaN, y: NaN, z: 0, visibility: 0 };
    expect(shapeOf(lm)).toBeNull();
  });

  it('a palm collapsed to a point gives no shape', () => {
    expect(shapeOf(place(baseHand(), { scale: 0 }))).toBeNull();
  });
});

describe('distance and median', () => {
  it('no distance with a missing or short shape', () => {
    expect(shapeDistance(null, [1])).toBeNull();
    expect(shapeDistance(new Array(11).fill(0), new Array(11).fill(0))).toBeNull();
  });

  it('the median ignores the one blurred frame', () => {
    const good = new Array(SHAPE_LENGTH).fill(1);
    const blurred = new Array(SHAPE_LENGTH).fill(9);
    // The blurred frame comes FIRST: a « first frame » shortcut would keep it.
    expect(medianShape([blurred, good, good])).toEqual(good);
  });

  it('no median without shapes', () => {
    expect(medianShape([])).toBeNull();
  });
});
