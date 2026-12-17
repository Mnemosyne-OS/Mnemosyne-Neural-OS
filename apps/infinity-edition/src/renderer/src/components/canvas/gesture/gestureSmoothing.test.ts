// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { drainLinear, drainLog, SMOOTH_RATE } from './gestureSmoothing';

describe('drainLinear', () => {
  it('emits a fraction of the pending amount and keeps the rest', () => {
    const { emit, remaining } = drainLinear(10, 0.35);
    expect(emit).toBeCloseTo(3.5);
    expect(remaining).toBeCloseTo(6.5);
  });

  it('emit plus remaining always reconstructs the input exactly', () => {
    const { emit, remaining } = drainLinear(-7.3, 0.35);
    expect(emit + remaining).toBeCloseTo(-7.3);
  });

  it('zero pending emits nothing', () => {
    expect(drainLinear(0, 0.35)).toEqual({ emit: 0, remaining: 0 });
  });

  it('a non-finite pool is treated as nothing owed, never NaN forwarded', () => {
    expect(drainLinear(NaN, 0.35)).toEqual({ emit: 0, remaining: 0 });
  });

  it('repeated draining converges toward zero, never overshoots or oscillates', () => {
    let pending = 100;
    for (let i = 0; i < 60; i++) {
      const { emit, remaining } = drainLinear(pending, SMOOTH_RATE);
      expect(emit).toBeGreaterThanOrEqual(0);
      pending = remaining;
    }
    // Under 1% of the original left after a second at 60Hz — see SMOOTH_RATE's
    // own docstring for the analytic reason this holds at 0.35.
    expect(Math.abs(pending)).toBeLessThan(1);
  });
});

describe('drainLog', () => {
  it('an untouched pool (0) emits factor 1 — no zoom owed', () => {
    expect(drainLog(0, 0.35)).toEqual({ emitFactor: 1, remainingLog: 0 });
  });

  it('draining the full pending log in one step reproduces the original factor', () => {
    // Simulates rate=1: everything owed is released at once.
    const pendingLog = Math.log(2); // "owe a 2x zoom"
    const { emitFactor } = drainLog(pendingLog, 1);
    expect(emitFactor).toBeCloseTo(2);
  });

  it('draining in several partial steps multiplies out to the same total as one big step', () => {
    const target = Math.log(3); // "owe a 3x zoom"
    let pendingLog = target;
    let total = 1;
    for (let i = 0; i < 20; i++) {
      const { emitFactor, remainingLog } = drainLog(pendingLog, 0.35);
      total *= emitFactor;
      pendingLog = remainingLog;
    }
    total *= Math.exp(pendingLog); // flush whatever tiny amount is left
    expect(total).toBeCloseTo(3, 5);
  });

  it('a non-finite pool emits factor 1 rather than a NaN or zero zoom', () => {
    expect(drainLog(NaN, 0.35)).toEqual({ emitFactor: 1, remainingLog: 0 });
  });
});
