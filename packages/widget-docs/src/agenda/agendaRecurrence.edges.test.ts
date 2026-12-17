// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRecurrence.edges.test.ts — the limits the main suite did not state.
 *
 * Daylight saving is the interesting one, and it cannot be tested by pinning
 * a timezone: the runner's own zone is whatever the machine says, and there
 * is no portable way to change it inside a Vitest worker. So these assert the
 * INVARIANTS instead, which hold in every zone and can only break in one that
 * actually shifts:
 *
 *   - a daily 09:00 event is at 09:00 local on every single occurrence,
 *   - a long walk produces exactly one occurrence per calendar day, no day
 *     skipped and none doubled.
 *
 * Millisecond arithmetic (`start + n * 86_400_000`) satisfies neither in a
 * DST zone; the calendar walk this module actually uses satisfies both
 * everywhere.
 *
 * ⛔ NOT PROVEN HERE. Mutation-checked 2026-09-04 by replacing the daily
 * walk's `addDays(cursor, 1)` with `cursor + 86_400_000` — the mutant
 * SURVIVED, because a machine that sits at UTC-4 all year (offset
 * 240 in January and in July) and the two are then literally the same
 * function. `TZ=…` does not reach a Vitest worker on Windows, and pinning a
 * timezone in the shared vitest.config would move every other date-sensitive
 * test in the app. So these assertions are vacuous on a non-DST runner and
 * only bite on one that shifts. Kept anyway: they cost nothing, they state
 * the property in a place a reader will find it, and they are the guard the
 * day someone "simplifies" this walk back into arithmetic.
 */
import { describe, it, expect } from 'vitest';
import { occurrencesInRange, nextOccurrence } from './agendaRecurrence';
import { dayKey, type AgendaEvent } from './agendaShared';

function at(y: number, m: number, d: number, hh = 9, mi = 0): number {
  return new Date(y, m - 1, d, hh, mi, 0, 0).getTime();
}

function base(fields: Partial<AgendaEvent>): AgendaEvent {
  return { id: 'ev1', title: 'Test', startAt: at(2026, 1, 5), ...fields };
}

describe('occurrencesInRange — daylight saving', () => {
  it('a daily 09:00 event is at 09:00 local on every occurrence of a year-long walk', () => {
    // A whole year necessarily spans both transitions wherever they fall.
    const event = base({ startAt: at(2026, 1, 1, 9, 0), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 12, 31, 23, 59), 400);
    expect(out.length).toBeGreaterThan(300);
    const offHour = out.filter(o => {
      const d = new Date(o.start);
      return d.getHours() !== 9 || d.getMinutes() !== 0;
    });
    expect(offHour).toEqual([]);
  });

  it('produces exactly one occurrence per calendar day — none skipped, none doubled', () => {
    const event = base({ startAt: at(2026, 1, 1, 9, 0), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 12, 31, 23, 59), 400);
    const keys = out.map(o => dayKey(o.start));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a weekly event keeps its weekday and its hour across the year', () => {
    const monday = at(2026, 1, 5, 9, 0); // 2026-01-05 is a Monday
    const event = base({ startAt: monday, recurrence: { kind: 'weekly', weekdays: [1] } });
    const out = occurrencesInRange(event, monday, at(2026, 12, 31, 23, 59), 100);
    expect(out.length).toBeGreaterThan(40);
    const wrong = out.filter(o => {
      const d = new Date(o.start);
      return d.getDay() !== 1 || d.getHours() !== 9;
    });
    expect(wrong).toEqual([]);
  });

  it('a monthly event keeps its hour every month of the year', () => {
    const event = base({ startAt: at(2026, 1, 15, 9, 0), recurrence: { kind: 'monthly' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 12, 31, 23, 59));
    expect(out).toHaveLength(12);
    expect(out.every(o => new Date(o.start).getHours() === 9)).toBe(true);
  });
});

describe('occurrencesInRange — a series that cannot happen', () => {
  it('an end date BEFORE the start yields nothing, and does not hang', () => {
    const event = base({
      startAt: at(2026, 5, 10),
      recurrence: { kind: 'daily' },
      recurrenceUntil: at(2026, 5, 1),
    });
    expect(occurrencesInRange(event, at(2026, 1, 1), at(2027, 1, 1))).toEqual([]);
    expect(nextOccurrence(event, at(2026, 1, 1))).toBeNull();
  });

  it('the same is true of every cadence, weekly included', () => {
    const cadences: AgendaEvent['recurrence'][] = [
      { kind: 'weekly', weekdays: [] },
      { kind: 'monthly' },
      { kind: 'yearly' },
    ];
    for (const recurrence of cadences) {
      const event = base({ startAt: at(2026, 5, 10), recurrence, recurrenceUntil: at(2026, 5, 1) });
      expect(occurrencesInRange(event, at(2026, 1, 1), at(2027, 1, 1))).toEqual([]);
    }
  });

  it('a weekly recurrence with an empty weekday list falls back to the anchor\'s own day, never an empty series', () => {
    const friday = at(2026, 1, 2, 9, 0); // 2026-01-02 is a Friday
    const event = base({ startAt: friday, recurrence: { kind: 'weekly', weekdays: [] } });
    const out = occurrencesInRange(event, friday, at(2026, 2, 28));
    expect(out.length).toBeGreaterThan(5);
    expect(out.every(o => new Date(o.start).getDay() === 5)).toBe(true);
  });

  it('a one-off carrying a stale recurrenceUntil is still shown — the end date is about a series it does not have', () => {
    const event = base({ startAt: at(2026, 5, 10), recurrenceUntil: at(2026, 5, 1) });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2027, 1, 1));
    expect(out.map(o => o.start)).toEqual([at(2026, 5, 10)]);
  });
});

describe('occurrencesInRange — 29 February', () => {
  it('a yearly event anchored on 29 Feb lands on the 29th again in the next leap year', () => {
    const event = base({ startAt: at(2024, 2, 29, 9, 0), recurrence: { kind: 'yearly' } });
    const out = occurrencesInRange(event, at(2024, 1, 1), at(2029, 1, 1), 10);
    const days = out.map(o => dayKey(o.start));
    expect(days).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });

  it('a monthly event anchored on the 31st never carries a clamped day forward', () => {
    const event = base({ startAt: at(2026, 1, 31, 9, 0), recurrence: { kind: 'monthly' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 6, 30, 23, 59));
    // June clamps to the 30th, and that is still February clamping to the
    // 28th and March going back to the 31st — each month's clamp derived
    // from the anchor, never from the month before it.
    expect(out.map(o => dayKey(o.start)))
      .toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
  });
});
