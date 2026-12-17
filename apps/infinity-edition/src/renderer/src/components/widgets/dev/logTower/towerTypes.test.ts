// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * towerTypes.test.ts — an hour that is read later carries its day.
 *
 * Every date here is built from local parts and compared with a "now" that is
 * passed in: the answer does not depend on the day or the zone the suite runs in.
 */
import { describe, it, expect } from 'vitest';
import { clockOf, whenOf } from './towerTypes';

describe('whenOf', () => {
  const noon = new Date(2026, 10, 18, 12, 0, 0).getTime();

  it('writes the hour alone for something of today', () => {
    const at = new Date(2026, 10, 18, 9, 15, 2).getTime();
    expect(whenOf(at, noon)).toBe(clockOf(at));
  });

  it('adds the day once it is not today: a problem of yesterday is not read as one of this morning', () => {
    const at = new Date(2026, 10, 17, 9, 15, 2).getTime();
    const out = whenOf(at, noon);
    expect(out.startsWith(clockOf(at))).toBe(true);
    const day = new Date(at).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' });
    expect(out).toBe(`${clockOf(at)} (${day})`);
    // The day and the month, as numbers: no word to translate.
    expect(day).toMatch(/17/);
    expect(day).toMatch(/11/);
  });

  it('goes by the calendar day, never by twenty-four hours', () => {
    const lateYesterday = new Date(2026, 10, 17, 23, 59, 30).getTime();
    const earlyToday = new Date(2026, 10, 18, 0, 0, 30).getTime();
    // One minute apart, and two different days.
    expect(whenOf(lateYesterday, earlyToday)).not.toBe(clockOf(lateYesterday));
    // Twenty hours apart, and the same day.
    const morning = new Date(2026, 10, 18, 0, 5, 0).getTime();
    const evening = new Date(2026, 10, 18, 20, 5, 0).getTime();
    expect(whenOf(morning, evening)).toBe(clockOf(morning));
  });

  it('tells the same day of another month or year apart', () => {
    const lastMonth = new Date(2026, 9, 18, 9, 0, 0).getTime();
    const lastYear = new Date(2025, 10, 18, 9, 0, 0).getTime();
    expect(whenOf(lastMonth, noon)).not.toBe(clockOf(lastMonth));
    expect(whenOf(lastYear, noon)).not.toBe(clockOf(lastYear));
  });
});
