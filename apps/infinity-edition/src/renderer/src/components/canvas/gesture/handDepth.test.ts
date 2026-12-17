// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * handDepth.test.ts — a holding hand that comes toward the camera brings the
 * 3D view closer; a hand that stays at its distance moves nothing.
 */
import { describe, it, expect } from 'vitest';
import { stepHandDepth, initialHandDepthState, DEPTH_GAIN, type HandDepthState } from './handDepth';

function run(scales: Array<number | null>): { state: HandDepthState; factors: number[] } {
  let state = initialHandDepthState();
  const factors: number[] = [];
  for (const s of scales) {
    const r = stepHandDepth(state, s);
    state = r.state;
    if (r.factor !== null) factors.push(r.factor);
  }
  return { state, factors };
}

describe('stepHandDepth', () => {
  it('a hand at the same distance moves nothing, tremble included', () => {
    expect(run([0.2, 0.2005, 0.1996, 0.2002, 0.1999, 0.2]).factors).toEqual([]);
  });
  it('a hand coming closer gives factors above 1; their product is the move to the power of the gain', () => {
    const scales = [0.2, ...Array.from({ length: 30 }, () => 0.24)];
    const { factors } = run(scales);
    expect(factors.length).toBeGreaterThan(0);
    expect(factors.every(f => f > 1)).toBe(true);
    const total = factors.reduce((a, b) => a * b, 1);
    // The smoothing is not finished to the last frame, so close to, never past.
    expect(total).toBeLessThanOrEqual((0.24 / 0.2) ** DEPTH_GAIN + 1e-9);
    expect(total).toBeGreaterThan((0.24 / 0.2) ** DEPTH_GAIN * 0.95);
  });
  it('a hand moving away gives factors under 1', () => {
    const { factors } = run([0.2, 0.17, 0.17, 0.17, 0.17]);
    expect(factors.length).toBeGreaterThan(0);
    expect(factors.every(f => f < 1)).toBe(true);
  });
  it('the first reading anchors and applies nothing; an unreadable one keeps the state', () => {
    const first = stepHandDepth(initialHandDepthState(), 0.2);
    expect(first.factor).toBeNull();
    const kept = stepHandDepth(first.state, null);
    expect(kept.state).toBe(first.state);
    expect(stepHandDepth(first.state, NaN).factor).toBeNull();
  });
  it('slow drift under the deadband adds up instead of being lost', () => {
    const scales = Array.from({ length: 80 }, (_, i) => 0.2 * (1 + i * 0.0005));
    expect(run(scales).factors.length).toBeGreaterThan(0);
  });
});
