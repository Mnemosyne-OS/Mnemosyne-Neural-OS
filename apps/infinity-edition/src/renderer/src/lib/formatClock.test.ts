// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * formatClock.test.ts — the close-time chrono.
 *
 * Small, and shared by two surfaces that show the same pass, so the interesting
 * cases are the ones that only happen when the caller's arithmetic is wrong: a
 * clock is a very convincing way to display a number nobody measured.
 */
import { describe, it, expect } from 'vitest';
import { formatClock } from './formatClock';

describe('formatClock', () => {
  it('pads both halves, so the digits do not jump a column', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(9)).toBe('00:09');
    expect(formatClock(31)).toBe('00:31');
    expect(formatClock(60)).toBe('01:00');
    expect(formatClock(192)).toBe('03:12');
  });

  it('carries past an hour rather than wrapping', () => {
    // 3 h 1 min: the dream's own ceiling is three hours, so this is reachable.
    expect(formatClock(3 * 3600 + 60)).toBe('181:00');
  });

  it('truncates a fractional second instead of showing it', () => {
    expect(formatClock(12.9)).toBe('00:12');
  });

  it('floors a negative elapsed at zero', () => {
    // A clock started from a clock that moved backwards. "-1:-3" would be the
    // caller's bug rendered as a measurement.
    expect(formatClock(-4)).toBe('00:00');
  });

  it('reads zero for an unmeasurable input rather than NaN', () => {
    expect(formatClock(Number.NaN)).toBe('00:00');
    expect(formatClock(Number.POSITIVE_INFINITY)).toBe('00:00');
  });
});
