// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * AnalogClock.test.ts — the dial's geometry.
 *
 * The trap: the hour hand CREEPS. At 3:30 it sits halfway between 3 and 4, and
 * a dial whose hour hand jumps from hour to hour reads as broken to anyone who
 * owns a watch. Angles are degrees clockwise from 12.
 */
import { describe, it, expect } from 'vitest';
import { handAngles } from './analogClockAngles';

describe('handAngles', () => {
  it('puts noon and midnight at the top', () => {
    expect(handAngles(12, 0, 0)).toEqual({ hour: 0, minute: 0, second: 0 });
    expect(handAngles(0, 0, 0)).toEqual({ hour: 0, minute: 0, second: 0 });
  });

  it('reads a plain hour', () => {
    expect(handAngles(3, 0, 0).hour).toBe(90);
    expect(handAngles(6, 0, 0).hour).toBe(180);
    expect(handAngles(9, 0, 0).hour).toBe(270);
  });

  it('creeps the hour hand with the minutes', () => {
    // 3:30 → 90° + half an hour of travel (15°).
    expect(handAngles(3, 30, 0).hour).toBe(105);
    expect(handAngles(11, 59, 0).hour).toBeCloseTo(359.5, 1);
  });

  it('sweeps the minute hand with the seconds', () => {
    expect(handAngles(0, 15, 0).minute).toBe(90);
    expect(handAngles(0, 15, 30).minute).toBe(93);
    expect(handAngles(0, 0, 30).second).toBe(180);
  });

  it('folds a 24h hour and any out-of-range input', () => {
    expect(handAngles(15, 0, 0).hour).toBe(90);
    expect(handAngles(-3, 0, 0).hour).toBe(270);
    expect(handAngles(0, -15, 0).minute).toBe(270);
  });
});
