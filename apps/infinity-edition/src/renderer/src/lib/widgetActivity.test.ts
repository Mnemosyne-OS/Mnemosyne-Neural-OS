// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { machineActivity, activityRingPx, ACTIVITY_HOT_PCT } from './widgetActivity';

const calm = { error: false, cpuPct: 12, memPct: 30, gpuPct: 4, busyRuntimes: 0 };

describe('machineActivity', () => {
  it('says nothing when there is nothing to say', () => {
    expect(machineActivity(calm)).toBe('idle');
  });

  it('lights up while a local engine is busy', () => {
    expect(machineActivity({ ...calm, busyRuntimes: 1 })).toBe('working');
  });

  it('turns to load past the hot threshold, on any of the three', () => {
    expect(machineActivity({ ...calm, cpuPct: ACTIVITY_HOT_PCT + 1 })).toBe('load');
    expect(machineActivity({ ...calm, memPct: 94 })).toBe('load');
    expect(machineActivity({ ...calm, gpuPct: 99 })).toBe('load');
    // AT the threshold is still not past it.
    expect(machineActivity({ ...calm, cpuPct: ACTIVITY_HOT_PCT })).toBe('idle');
  });

  it('prefers the saturation over the reason for it', () => {
    // A model inferring at 95% CPU: the frame reports the wall you are about to
    // hit, and the "why" is one zoom away inside the panel.
    expect(machineActivity({ ...calm, cpuPct: 95, busyRuntimes: 2 })).toBe('load');
  });

  it('puts a failed reading above everything', () => {
    expect(machineActivity({ ...calm, error: true, cpuPct: 99, busyRuntimes: 3 })).toBe('error');
  });

  it('never lets an unread counter certify the machine as calm', () => {
    // All three unreadable: nothing is claimed, and a busy engine still shows.
    const blind = { error: false, cpuPct: null, memPct: null, gpuPct: null };
    expect(machineActivity({ ...blind, busyRuntimes: 0 })).toBe('idle');
    expect(machineActivity({ ...blind, busyRuntimes: 1 })).toBe('working');
    // A NaN reading is not a reading either.
    expect(machineActivity({ ...calm, cpuPct: Number.NaN })).toBe('idle');
  });
});

describe('activityRingPx', () => {
  it('stays a hairline up close', () => {
    expect(activityRingPx(1)).toBeCloseTo(2.5);
    expect(activityRingPx(2)).toBe(2);
  });

  it('thickens as the board pulls away, so the signal survives the distance', () => {
    // At 22% a 2.5px ring would paint at half a pixel: it has to grow in world
    // units to stay the same size on screen.
    expect(activityRingPx(0.22)).toBeGreaterThan(10);
    expect(activityRingPx(0.22) * 0.22).toBeCloseTo(2.5);
  });

  it('is capped at the far end and safe on a nonsense zoom', () => {
    expect(activityRingPx(0.01)).toBe(16);
    expect(activityRingPx(0)).toBeCloseTo(2.5);
    expect(activityRingPx(Number.NaN)).toBeCloseTo(2.5);
  });
});
