// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRecurrence.test.ts — month-end clamping, leap years, the iteration
 * cap, and the fast-forward-then-walk correctness that keeps a years-old
 * anchor from taking forever (or missing occurrences) when viewing "today."
 *
 * Dates are built with the local Date constructor throughout (never UTC
 * epoch literals) — occurrencesInRange itself walks calendar days with
 * setDate/getDate, so a test comparing against a UTC-computed expectation
 * would drift by the runner's own timezone offset.
 */
import { describe, it, expect } from 'vitest';
import { occurrencesInRange, nextOccurrence, MAX_OCCURRENCES } from './agendaRecurrence';
import type { AgendaEvent } from './agendaShared';

function at(y: number, m: number, d: number, hh = 9, mi = 0): number {
  return new Date(y, m - 1, d, hh, mi, 0, 0).getTime();
}

function base(fields: Partial<AgendaEvent>): AgendaEvent {
  return { id: 'ev1', title: 'Test', startAt: at(2026, 1, 5), ...fields };
}

describe('occurrencesInRange — one-off', () => {
  it('returns the single occurrence when it falls in range', () => {
    const event = base({ startAt: at(2026, 3, 10) });
    const out = occurrencesInRange(event, at(2026, 3, 1), at(2026, 3, 31));
    expect(out).toHaveLength(1);
    expect(out[0]?.start).toBe(at(2026, 3, 10));
    expect(out[0]?.key).toBe('ev1:2026-03-10');
  });

  it('returns nothing when the one-off falls outside the range', () => {
    const event = base({ startAt: at(2026, 3, 10) });
    expect(occurrencesInRange(event, at(2026, 4, 1), at(2026, 4, 30))).toHaveLength(0);
  });
});

describe('occurrencesInRange — daily', () => {
  it('lists every day inside the visible window', () => {
    const event = base({ startAt: at(2026, 1, 1), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 1, 10), at(2026, 1, 14));
    expect(out.map(o => o.start)).toEqual([
      at(2026, 1, 10), at(2026, 1, 11), at(2026, 1, 12), at(2026, 1, 13), at(2026, 1, 14),
    ]);
  });

  it('fast-forwards correctly for an anchor years before the window', () => {
    const event = base({ startAt: at(2020, 1, 1), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 6, 1), at(2026, 6, 3));
    expect(out.map(o => o.start)).toEqual([at(2026, 6, 1), at(2026, 6, 2), at(2026, 6, 3)]);
  });

  it('never returns an occurrence before the anchor', () => {
    const event = base({ startAt: at(2026, 6, 15), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 6, 1), at(2026, 6, 30));
    expect(out[0]?.start).toBe(at(2026, 6, 15));
  });
});

describe('occurrencesInRange — weekly', () => {
  it('honours an explicit weekday list', () => {
    // 2026-01-05 is a Monday. Mon/Wed/Fri = [1,3,5].
    const event = base({ startAt: at(2026, 1, 5), recurrence: { kind: 'weekly', weekdays: [1, 3, 5] } });
    const out = occurrencesInRange(event, at(2026, 1, 5), at(2026, 1, 18));
    const days = out.map(o => new Date(o.start).getDate());
    expect(days).toEqual([5, 7, 9, 12, 14, 16]);
  });

  it('defaults to the anchor\'s own weekday when the list is empty', () => {
    const event = base({ startAt: at(2026, 1, 5), recurrence: { kind: 'weekly', weekdays: [] } });
    const out = occurrencesInRange(event, at(2026, 1, 5), at(2026, 1, 26));
    expect(out.map(o => new Date(o.start).getDate())).toEqual([5, 12, 19, 26]);
  });
});

describe('occurrencesInRange — monthly (day-of-month clamping)', () => {
  it('clamps the 31st to the last day of a shorter month, independently each time', () => {
    // A trap: cursor-stepping from an already-clamped Feb date would carry
    // the clamped day (28) into March instead of recovering the 31st.
    const event = base({ startAt: at(2026, 1, 31), recurrence: { kind: 'monthly' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 4, 30));
    const labels = out.map(o => { const d = new Date(o.start); return `${d.getMonth() + 1}-${d.getDate()}`; });
    expect(labels).toEqual(['1-31', '2-28', '3-31', '4-30']);
  });

  it('fast-forwards correctly for a monthly anchor years before the window', () => {
    const event = base({ startAt: at(2020, 5, 15), recurrence: { kind: 'monthly' } });
    const out = occurrencesInRange(event, at(2026, 3, 1), at(2026, 3, 31));
    expect(out).toHaveLength(1);
    expect(out[0]?.start).toBe(at(2026, 3, 15));
  });
});

describe('occurrencesInRange — yearly (leap years)', () => {
  it('clamps Feb 29 to Feb 28 on a non-leap year', () => {
    const event = base({ startAt: at(2024, 2, 29), recurrence: { kind: 'yearly' } });
    const out = occurrencesInRange(event, at(2024, 1, 1), at(2027, 12, 31));
    const labels = out.map(o => { const d = new Date(o.start); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; });
    expect(labels).toEqual(['2024-2-29', '2025-2-28', '2026-2-28', '2027-2-28']);
  });
});

describe('occurrencesInRange — recurrenceUntil', () => {
  it('stops producing occurrences after the end date', () => {
    const event = base({
      startAt: at(2026, 1, 1),
      recurrence: { kind: 'daily' },
      recurrenceUntil: at(2026, 1, 3, 23, 59),
    });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 1, 10));
    expect(out).toHaveLength(3);
  });
});

describe('occurrencesInRange — the iteration cap', () => {
  it('never returns more than maxOccurrences, even over a huge window', () => {
    const event = base({ startAt: at(2000, 1, 1), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2000, 1, 1), at(2030, 1, 1));
    expect(out.length).toBeLessThanOrEqual(MAX_OCCURRENCES);
  });

  it('honours a caller-supplied cap', () => {
    const event = base({ startAt: at(2026, 1, 1), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 1, 1), at(2026, 12, 31), 5);
    expect(out).toHaveLength(5);
  });

  // The walk's own search budget (daily/monthly/yearly) is deliberately
  // looser than `maxOccurrences`, so it can survive the fast-forward's
  // initial misses — see the `nextOccurrence` tests below. That slack must
  // never let the cap itself slip: a dense daily walk keeps hitting on every
  // remaining iteration once it enters range, so without `tryPush`'s own
  // length check the extra search budget would push one result too many.
  it('still caps a daily walk at 1, even with search slack past the first hit', () => {
    const event = base({ startAt: at(2026, 9, 1, 9), recurrence: { kind: 'daily' } });
    const out = occurrencesInRange(event, at(2026, 9, 3, 10), at(2026, 12, 31), 1);
    expect(out).toHaveLength(1);
    expect(out[0]?.start).toBe(at(2026, 9, 4, 9));
  });
});

describe('nextOccurrence', () => {
  it('finds the next occurrence of a recurring event', () => {
    const event = base({ startAt: at(2026, 1, 1), recurrence: { kind: 'weekly', weekdays: [1] } });
    const found = nextOccurrence(event, at(2026, 3, 4));
    expect(found).not.toBeNull();
    expect(new Date(found!.start).getDay()).toBe(1);
    expect(found!.start).toBeGreaterThanOrEqual(at(2026, 3, 4));
  });

  it('returns null for a one-off event already in the past', () => {
    const event = base({ startAt: at(2020, 1, 1) });
    expect(nextOccurrence(event, at(2026, 1, 1))).toBeNull();
  });

  it('returns null once a recurrence has ended', () => {
    const event = base({
      startAt: at(2020, 1, 1),
      recurrence: { kind: 'daily' },
      recurrenceUntil: at(2020, 1, 5),
    });
    expect(nextOccurrence(event, at(2026, 1, 1))).toBeNull();
  });

  // The fast-forward heuristic (jump close, then walk) can undershoot
  // rangeStart by more than one step whenever the anchor's own time-of-day
  // (or day-of-month, for monthly/yearly) falls AFTER rangeStart's — the walk
  // then needs two misses before its first hit. `nextOccurrence` asks for
  // only ONE result (maxOccurrences: 1); bounding the search itself on that
  // same number meant it gave up after the first miss, one step short of the
  // occurrence it was looking for, and returned null for an event that very
  // much has one. This is the exact shape the far view's "next appointment"
  // depends on (agendaFarModel.ts).
  it('finds a daily occurrence even when `from` sits later in the day than the anchor', () => {
    // Anchor 9am; querying from 10am the day after means the fast-forward's
    // first guess (yesterday 9am) is already past, and so is TODAY's.
    const event = base({ startAt: at(2026, 9, 1, 9), recurrence: { kind: 'daily' } });
    const found = nextOccurrence(event, at(2026, 9, 3, 10));
    expect(found?.start).toBe(at(2026, 9, 4, 9));
  });

  it('finds a monthly occurrence even when `from` sits on a later day-of-month than the anchor', () => {
    // Anchor the 31st; querying from the 20th means the fast-forward's first
    // guess (Feb's clamped 28th) is still a miss — March's 31st is the hit,
    // one guarded iteration later.
    const event = base({ startAt: at(2026, 1, 31), recurrence: { kind: 'monthly' } });
    const found = nextOccurrence(event, at(2026, 3, 20));
    expect(found?.start).toBe(at(2026, 3, 31));
  });
});
