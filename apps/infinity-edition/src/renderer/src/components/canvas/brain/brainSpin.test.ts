// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { ARRIVAL_SPIN, spinOffset } from './brainSpin';

const TURN = 2 * Math.PI;

describe('spinOffset — the brain turning on its own axis', () => {
  it('starts at rest and fastest, then slows: each half second turns less than the one before', () => {
    expect(spinOffset(ARRIVAL_SPIN, 0)).toEqual({ ry: 0, rx: 0.35 });
    const steps = [0, 0.5, 1, 1.5, 2, 2.5, 3].map(t => spinOffset(ARRIVAL_SPIN, t).ry);
    const deltas = steps.slice(1).map((v, i) => v - (steps[i] ?? 0));
    for (let i = 1; i < deltas.length; i++) expect(deltas[i]).toBeLessThan(deltas[i - 1] ?? Infinity);
  });

  it('ends its slowing down after whole turns, facing the person, and straight', () => {
    const end = spinOffset(ARRIVAL_SPIN, ARRIVAL_SPIN.seconds);
    expect(end.ry).toBeCloseTo(ARRIVAL_SPIN.turns * TURN, 9);
    expect(end.rx).toBe(0);
  });

  it('then keeps turning gently at the idle rate', () => {
    const a = spinOffset(ARRIVAL_SPIN, ARRIVAL_SPIN.seconds + 1).ry;
    const b = spinOffset(ARRIVAL_SPIN, ARRIVAL_SPIN.seconds + 2).ry;
    expect(b - a).toBeCloseTo(ARRIVAL_SPIN.idle, 9);
  });

  it('a spin with no idle rests facing the person for good', () => {
    const still = { ...ARRIVAL_SPIN, idle: 0 };
    expect(spinOffset(still, 60).ry).toBeCloseTo(still.turns * TURN, 9);
  });
});
