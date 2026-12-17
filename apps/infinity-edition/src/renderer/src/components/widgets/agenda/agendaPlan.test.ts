// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaPlan.test.ts — a batch of external events lands in one write, and
 * every candidate goes through the SAME normalizeEvent a hand-edited file
 * would be read with — an agent's plan cannot sneak in what the loader
 * itself would refuse.
 */
import { describe, it, expect } from 'vitest';
import { applyAgendaPlan } from './agendaPlan';
import { emptyAgendaData } from './agendaShared';

describe('applyAgendaPlan', () => {
  it('adds a well-formed event', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [{ title: 'Dentist', start: '2026-09-10T14:00:00' }],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.added).toBe(1);
      expect(out.data.events[0]?.title).toBe('Dentist');
      expect(out.data.events[0]?.startAt).toBe(new Date(2026, 8, 10, 14, 0, 0).getTime());
    }
  });

  it('refuses an event with no title or no readable start, keeping the rest', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [
        { title: '', start: '2026-09-10T14:00:00' },
        { title: 'x', start: 'not a date' },
        { title: 'Good', start: '2026-09-11T09:00:00' },
      ],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.added).toBe(1);
      expect(out.data.events[0]?.title).toBe('Good');
    }
  });

  it('refuses the whole plan when nothing survives', () => {
    const out = applyAgendaPlan(emptyAgendaData(), { events: [{ title: '', start: '' }] });
    expect(out).toEqual({ ok: false, error: 'EMPTY_PLAN', skipped: 1, truncated: 0 });
  });

  it('builds a recurrence and an alarm from the flat plan fields', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [{ title: 'Standup', start: '2026-09-10T09:00:00', recurrence: 'weekly', alarmMinutesBefore: 10 }],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.events[0]?.recurrence).toEqual({ kind: 'weekly', weekdays: [] });
      expect(out.data.events[0]?.alarm?.minutesBefore).toBe(10);
    }
  });

  // 🚨 A lead nobody can read refuses the EVENT (counted in `skipped`), the
  // way a bad cadence does. Left to the normaliser, `"15"` produced the
  // appointment WITHOUT its reminder and `added: 1` — a count that agrees
  // with the request while the reminder asked for is missing.
  it('refuses an event whose lead time cannot be read, rather than filing it without its reminder', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [
        { title: 'Quiet', start: '2026-09-10T09:00:00', alarmMinutesBefore: '15' as unknown as number },
        { title: 'Loud', start: '2026-09-10T10:00:00', alarmMinutesBefore: 15 },
      ],
    });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.added).toBe(1);
      expect(out.skipped).toBe(1);
      expect(out.data.events.map(e => e.title)).toEqual(['Loud']);
      expect(out.data.events[0]?.alarm?.minutesBefore).toBe(15);
    }
  });

  it('reuses normalizeEvent\'s own caps — an inverted end is dropped, not stored', () => {
    const out = applyAgendaPlan(emptyAgendaData(), {
      events: [{ title: 'x', start: '2026-09-10T14:00:00', end: '2026-09-10T10:00:00' }],
    });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.data.events[0]?.endAt).toBeUndefined();
  });

  it('appends to existing events rather than replacing them', () => {
    const base = { events: [{ id: 'e0', title: 'Existing', startAt: 1000 }] };
    const out = applyAgendaPlan(base, { events: [{ title: 'New', start: '2026-09-10T14:00:00' }] });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.data.events.map(e => e.title)).toEqual(['Existing', 'New']);
  });
});
