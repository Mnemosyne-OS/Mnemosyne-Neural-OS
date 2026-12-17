// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Sparkline geometry.
 *
 * Tested because a wrong chart still looks like a chart: an off-by-one in the
 * x-step or a divide-by-zero on a flat series renders happily and lies quietly.
 */
import { describe, it, expect } from 'vitest';
import { toPolylinePoints, pushSample } from './sparkline';

describe('pushSample', () => {
  it('keeps the newest samples and drops the oldest past the cap', () => {
    let h: number[] = [];
    for (let i = 1; i <= 5; i++) h = pushSample(h, i, 3);
    expect(h).toEqual([3, 4, 5]);
  });

  it('never mutates the array it was given', () => {
    const original = [1, 2];
    const next = pushSample(original, 3, 10);
    expect(original).toEqual([1, 2]);
    expect(next).toEqual([1, 2, 3]);
  });
});

describe('toPolylinePoints', () => {
  it('spans the full width — last sample lands exactly on the right edge', () => {
    expect(toPolylinePoints([0, 50, 100], 100, 10)).toBe('0,10 50,5 100,0');
  });

  it('inverts y, because SVG grows downward', () => {
    // 100% must sit at the TOP (y=0), not the bottom.
    expect(toPolylinePoints([100], 100, 20)).toBe('0,0');
    expect(toPolylinePoints([0], 100, 20)).toBe('0,20');
  });

  it('clamps out-of-range samples instead of drawing outside the box', () => {
    expect(toPolylinePoints([150, -20], 10, 10)).toBe('0,0 10,10');
  });

  it('survives a zero max instead of dividing by it', () => {
    // A flat all-zero series with maxValue 0 must not produce NaN coordinates.
    expect(toPolylinePoints([0, 0], 10, 10, 0)).toBe('0,10 10,10');
  });

  it('returns nothing for an empty series or a zero-sized box', () => {
    expect(toPolylinePoints([], 100, 10)).toBe('');
    expect(toPolylinePoints([1, 2], 0, 10)).toBe('');
    expect(toPolylinePoints([1, 2], 100, 0)).toBe('');
  });

  it('places a lone sample at the left edge rather than dividing by zero', () => {
    expect(toPolylinePoints([50], 100, 10)).toBe('0,5');
  });
});
