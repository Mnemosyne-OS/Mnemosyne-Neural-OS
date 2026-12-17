// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaDayBounds.test.ts — `dayKey` and its inverse.
 *
 * The pair has one job: whatever local day a moment belongs to, the bounds
 * built back from its key must contain that moment and nothing from the days
 * either side. Written as a round-trip so it holds in every timezone, and
 * walked across a whole year so any DST transition the runner's zone has is
 * actually crossed.
 *
 * ⛔ HALF PROVEN. Mutation-checked 2026-09-04: reading the key with `new
 * Date(key)` (i.e. UTC midnight) is caught, as it must be — that is the bug
 * this pair exists for. Replacing `dayKeyEnd`'s `setDate(+1)` with `start +
 * 86_399_999` is NOT caught, because the machine that ran it sits at UTC-4
 * all year and the two are then the same expression. That second one only
 * bites in a zone that shifts, and no runner here has one.
 */
import { describe, it, expect } from 'vitest';
import { dayKey, dayKeyStart, dayKeyEnd } from './agendaShared';

describe('dayKeyStart / dayKeyEnd', () => {
  it('round-trips: the bounds of a moment\'s own day contain it', () => {
    for (let i = 0; i < 366; i++) {
      const t = new Date(2026, 0, 1 + i, 23, 30, 0, 0).getTime();
      const key = dayKey(t);
      const from = dayKeyStart(key)!;
      const to = dayKeyEnd(key)!;
      expect(from).not.toBeNull();
      expect(t).toBeGreaterThanOrEqual(from);
      expect(t).toBeLessThanOrEqual(to);
      expect(dayKey(from)).toBe(key);
      expect(dayKey(to)).toBe(key);
    }
  });

  it('the day after starts exactly one millisecond after this one ends', () => {
    for (let i = 0; i < 366; i++) {
      const key = dayKey(new Date(2026, 0, 1 + i, 12, 0, 0, 0).getTime());
      const nextKey = dayKey(new Date(2026, 0, 2 + i, 12, 0, 0, 0).getTime());
      expect(dayKeyEnd(key)! + 1).toBe(dayKeyStart(nextKey)!);
    }
  });

  it('a 23:30 appointment belongs to its own day, not the next one', () => {
    const t = new Date(2026, 8, 4, 23, 30, 0, 0).getTime();
    expect(dayKey(t)).toBe('2026-09-04');
    expect(t).toBeLessThanOrEqual(dayKeyEnd('2026-09-04')!);
    expect(t).toBeGreaterThan(dayKeyEnd('2026-09-03')!);
  });

  it('starts at local midnight, never UTC midnight', () => {
    expect(dayKeyStart('2026-09-10')).toBe(new Date(2026, 8, 10, 0, 0, 0, 0).getTime());
  });

  it('refuses anything that is not a day key, and impossible days', () => {
    for (const bad of ['', 'today', '2026-9-10', '2026-09-10T00:00', '2026-02-31', '2026-13-01']) {
      expect(dayKeyStart(bad)).toBeNull();
      expect(dayKeyEnd(bad)).toBeNull();
    }
  });
});
