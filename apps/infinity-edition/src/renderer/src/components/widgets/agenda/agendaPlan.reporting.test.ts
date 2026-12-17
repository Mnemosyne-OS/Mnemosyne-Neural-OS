// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaPlan.reporting.test.ts — what a plan says about what it did NOT do.
 *
 * A count of what landed is not a report. An agent that sends sixty events
 * and reads `added: 50` has to infer the cap on its own; one whose cadence
 * was misspelled used to get a single one-off back under `added: 1`, a number
 * that agrees with the request and hides that the "weekly" was dropped.
 */
import { describe, it, expect } from 'vitest';
import { applyAgendaPlan, MAX_PLAN_EVENTS, type PlannedEvent } from './agendaPlan';
import { emptyAgendaData } from './agendaShared';

const START = '2026-09-10T14:00:00';

describe('applyAgendaPlan — what did not land', () => {
  it('counts the events it refused', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [
        { title: 'Good', start: START },
        { title: '', start: START },
        { title: 'No date', start: 'next tuesday' },
      ],
    });
    expect(out.ok).toBe(true);
    expect(out.skipped).toBe(2);
    expect(out.truncated).toBe(0);
    if (out.ok) expect(out.added).toBe(1);
  });

  it('counts what it never looked at, past the cap', () => {
    const events: PlannedEvent[] = Array.from({ length: MAX_PLAN_EVENTS + 7 }, (_, i) => ({
      title: `Event ${i}`, start: START,
    }));
    const out = applyAgendaPlan(emptyAgendaData(), { events });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.added).toBe(MAX_PLAN_EVENTS);
    expect(out.truncated).toBe(7);
    expect(out.skipped).toBe(0);
  });

  it('reports the counts on a refusal too', () => {
    const out = applyAgendaPlan(emptyAgendaData(), { events: [{ title: '', start: START }] });
    expect(out.ok).toBe(false);
    expect(out.skipped).toBe(1);
  });

  it('says nothing was lost when nothing was', () => {
    const out = applyAgendaPlan(emptyAgendaData(), { events: [{ title: 'Good', start: START }] });
    expect(out.skipped).toBe(0);
    expect(out.truncated).toBe(0);
  });
});

describe('applyAgendaPlan — a cadence nobody recognises', () => {
  it('is refused, never quietly filed as a one-off', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [{ title: 'Standup', start: START, recurrence: 'fortnightly' as never }],
    });
    expect(out.ok).toBe(false);
    expect(out.skipped).toBe(1);
  });

  it('does not take the rest of the plan down with it', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [
        { title: 'Standup', start: START, recurrence: 'fortnightly' as never },
        { title: 'Dentist', start: START },
      ],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.events.map(e => e.title)).toEqual(['Dentist']);
      expect(out.added).toBe(1);
    }
    expect(out.skipped).toBe(1);
  });

  it('the four real cadences still pass', () => {
    for (const kind of ['daily', 'weekly', 'monthly', 'yearly'] as const) {
      const out = applyAgendaPlan(emptyAgendaData(), {
        events: [{ title: 'x', start: START, recurrence: kind }],
      });
      expect(out.ok, kind).toBe(true);
      if (out.ok) expect(out.data.events[0]?.recurrence?.kind, kind).toBe(kind);
    }
  });
});

describe('applyAgendaPlan — a lead time nobody can read', () => {
  // Until 2026-09-08 this filed the appointment WITHOUT its reminder and
  // reported `added: 1` — a count that agreed with the request while the
  // reminder asked for was missing. The event is now refused whole and
  // counted in `skipped`, the way a bad cadence is (agendaPlan.test.ts).
  it('refuses the event rather than filing it with no reminder, or one that fires at the appointment', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [{ title: 'x', start: START, alarmMinutesBefore: 'soon' as never }],
    });
    // The only event was refused, so the plan is empty — and says so.
    expect(out).toEqual({ ok: false, error: 'EMPTY_PLAN', skipped: 1, truncated: 0 });
  });

  it('a readable one is kept and clamped', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [
        { title: 'a', start: START, alarmMinutesBefore: 15 },
        { title: 'b', start: START, alarmMinutesBefore: 999_999 },
      ],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.events[0]?.alarm?.minutesBefore).toBe(15);
      expect(out.data.events[1]?.alarm?.minutesBefore).toBe(10_080);
    }
  });
});
