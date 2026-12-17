// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The calendar has no archive, so every rule here is about not losing an
 * appointment quietly: an id that names nothing, an end time nobody could read
 * being dropped instead of refused, a cadence turned into a one-off, an edit
 * that produces a shape the loader would throw away on the next boot.
 */
import { describe, it, expect } from 'vitest';
import { applyAgendaOps, appliedCount, MAX_AGENDA_OPS, type AgendaOp } from './agendaOps';
import { agendaSnapshot } from './agendaSnapshot';
import { isWritableSource, MAX_DISMISSED_SOURCES, withDismissedSource, type AgendaData, type AgendaEvent } from './agendaShared';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 7, 9, 0, 0);

function event(id: string, title: string, startAt: number, extra: Partial<AgendaEvent> = {}): AgendaEvent {
  return { id, title, startAt, ...extra };
}

function seed(): AgendaData {
  return {
    events: [
      event('e1', 'Dentist', NOW + DAY),
      event('e2', 'Standup', NOW + 2 * DAY, { recurrence: { kind: 'weekly', weekdays: [] } }),
      event('e3', 'Old lunch', NOW - 30 * DAY),
    ],
  };
}

const run = (data: AgendaData, ops: AgendaOp[]): ReturnType<typeof applyAgendaOps> =>
  applyAgendaOps(data, ops, NOW);

describe('applyAgendaOps — removal', () => {
  it('names what disappeared, so the sentence can be checked against a memory', () => {
    const out = run(seed(), [{ op: 'remove', event: 'e1' }]);
    expect(out.results[0]).toMatchObject({ ok: true, title: 'Dentist', startAt: NOW + DAY });
    expect(out.data.events.map(e => e.id)).toEqual(['e2', 'e3']);
  });

  /**
   * 🎭 `startAt` alone cannot be rendered honestly. An all-day event starts at
   * local midnight, so whoever prints the result writes "Sat 13 Sep, 00:00" for
   * something that has no time — a precision the file never claimed. The flag
   * rides with the two fields it qualifies, and stays ABSENT otherwise rather
   * than becoming a measured-looking `false`.
   */
  it('says when the start it reports is a DAY and not a moment', () => {
    const data: AgendaData = { events: [event('e9', 'Holiday', NOW + DAY, { allDay: true })] };
    const out = run(data, [{ op: 'remove', event: 'e9' }]);
    expect(out.results[0]).toMatchObject({ ok: true, title: 'Holiday', allDay: true });

    const timed = run(seed(), [{ op: 'remove', event: 'e1' }]);
    expect(timed.results[0]?.allDay).toBeUndefined();

    // The edit path reports the event AS IT STANDS AFTER the op, so a day that
    // has just become a moment must report the moment.
    const stillADay = run(data, [{ op: 'edit', event: 'e9', title: 'Holidays' }]);
    expect(stillADay.results[0]).toMatchObject({ ok: true, title: 'Holidays', allDay: true });
    const nowAMoment = run(data, [{ op: 'edit', event: 'e9', allDay: false }]);
    expect(nowAMoment.results[0]?.allDay).toBeUndefined();
  });

  it('refuses an id that names nothing and changes nothing', () => {
    const data = seed();
    const out = run(data, [{ op: 'remove', event: 'ghost' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'EVENT_NOT_FOUND' });
    expect(out.results[0]?.title).toBeUndefined();
    expect(out.data).toBe(data);
  });

  it('removes a repeating event as the whole series', () => {
    const out = run(seed(), [{ op: 'remove', event: 'e2' }]);
    expect(out.data.events.some(e => e.id === 'e2')).toBe(false);
  });
});

describe('applyAgendaOps — editing', () => {
  it('moves a start given as an ISO string', () => {
    const out = run(seed(), [{ op: 'edit', event: 'e1', start: '2026-09-12T14:30' }]);
    expect(out.results[0]?.ok).toBe(true);
    const moved = out.data.events.find(e => e.id === 'e1') as AgendaEvent;
    expect(new Date(moved.startAt).getHours()).toBe(14);
    expect(moved.updatedAt).toBe(NOW);
  });

  it('REFUSES an unreadable start rather than leaving the old one in place', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', event: 'e1', start: 'next tuesdayish' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_START', title: 'Dentist' });
    expect(out.data).toBe(data);
  });

  it('REFUSES an unreadable end rather than reading it as "no end"', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', event: 'e1', end: 'soon' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_START' });
    expect(out.data).toBe(data);
  });

  it('clears the end when it is sent as null', () => {
    const data: AgendaData = { events: [event('e1', 'Dentist', NOW + DAY, { endAt: NOW + DAY + 3_600_000 })] };
    const out = run(data, [{ op: 'edit', event: 'e1', end: null }]);
    expect(out.data.events[0]?.endAt).toBeUndefined();
  });

  it('refuses a cadence nobody recognises instead of quietly making it a one-off', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', event: 'e1', recurrence: 'fortnightly' as never }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_RECURRENCE' });
    expect(out.data).toBe(data);
  });

  it('stopping a series takes its end date with it', () => {
    const data: AgendaData = {
      events: [event('e2', 'Standup', NOW, {
        recurrence: { kind: 'weekly', weekdays: [] },
        recurrenceUntil: NOW + 90 * DAY,
      })],
    };
    const out = run(data, [{ op: 'edit', event: 'e2', recurrence: null }]);
    expect(out.data.events[0]?.recurrence).toBeUndefined();
    expect(out.data.events[0]?.recurrenceUntil).toBeUndefined();
  });

  it('a reminder keeps its ring and volume when only the lead time changes', () => {
    const data: AgendaData = {
      events: [event('e1', 'Dentist', NOW + DAY, {
        alarm: {
          minutesBefore: 10, enabled: true, sound: true, ring: 'bell',
          volume: 0.3, ringSeconds: 9, lastFiredKey: 'x', snoozedUntil: null, snoozedKey: null,
        },
      })],
    };
    const out = run(data, [{ op: 'edit', event: 'e1', alarmMinutesBefore: 60 }]);
    expect(out.data.events[0]?.alarm).toMatchObject({ minutesBefore: 60, ring: 'bell', volume: 0.3 });
  });

  it('removes the reminder on null', () => {
    const data: AgendaData = {
      events: [event('e1', 'Dentist', NOW + DAY, {
        alarm: {
          minutesBefore: 10, enabled: true, sound: true, ring: 'bell',
          volume: 0.3, ringSeconds: 9, lastFiredKey: null, snoozedUntil: null, snoozedKey: null,
        },
      })],
    };
    const out = run(data, [{ op: 'edit', event: 'e1', alarmMinutesBefore: null }]);
    expect(out.data.events[0]?.alarm).toBeUndefined();
  });

  // 🚨 A lead nobody can read is a refusal, not a deletion. Handed to the
  // normaliser, `"15"` dropped the whole alarm and the op answered `ok: true`:
  // an edit meant to CHANGE a reminder silently removed it.
  it('refuses an unreadable lead time and leaves the existing reminder intact', () => {
    const alarm = {
      minutesBefore: 10, enabled: true, sound: true, ring: 'bell' as const,
      volume: 0.3, ringSeconds: 9, lastFiredKey: 'x', snoozedUntil: null, snoozedKey: null,
    };
    const data: AgendaData = { events: [event('e1', 'Dentist', NOW + DAY, { alarm })] };
    for (const bad of ['15', NaN, Infinity, true, {}] as unknown[]) {
      const out = run(data, [{ op: 'edit', event: 'e1', alarmMinutesBefore: bad as number }]);
      expect(out.results[0], `lead ${String(bad)}`).toMatchObject({ ok: false, error: 'BAD_ALARM', title: 'Dentist' });
      expect(out.data, `lead ${String(bad)} changed the file`).toBe(data);
      expect(out.data.events[0]?.alarm).toEqual(alarm);
    }
  });

  it('an unreadable lead time on an event WITHOUT a reminder is refused too, never a reminder at 0', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', event: 'e1', alarmMinutesBefore: '5' as unknown as number }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_ALARM' });
    expect(out.data.events[0]?.alarm).toBeUndefined();
  });

  it('refuses to empty a title', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', event: 'e1', title: '  ' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'TITLE_EMPTY' });
    expect(out.data).toBe(data);
  });

  it('leaves fields nobody named alone', () => {
    const data: AgendaData = {
      events: [event('e1', 'Dentist', NOW + DAY, { location: 'Rue Basse', description: 'bring the card' })],
    };
    const out = run(data, [{ op: 'edit', event: 'e1', title: 'Dentist (moved)' }]);
    expect(out.data.events[0]).toMatchObject({
      title: 'Dentist (moved)', location: 'Rue Basse', description: 'bring the card',
    });
  });
});

describe('applyAgendaOps — what an edit carries but does not own (doc 153)', () => {
  it('an imported appointment keeps its source, its links, its mark and its colour through an edit', () => {
    const data: AgendaData = {
      events: [event('e1', 'Point', NOW + DAY, {
        color: '#f00', sourceId: 'google:primary:abc', sourceUrl: 'https://calendar.google.com/x',
        meetUrl: 'https://meet.google.com/a-b-c', upstreamMissingAt: NOW,
      })],
    };
    const out = run(data, [{ op: 'edit', event: 'e1', title: 'Point (moved)' }]);
    expect(out.data.events[0]).toMatchObject({
      title: 'Point (moved)', color: '#f00', sourceId: 'google:primary:abc',
      sourceUrl: 'https://calendar.google.com/x', meetUrl: 'https://meet.google.com/a-b-c', upstreamMissingAt: NOW,
    });
  });
});

describe('applyAgendaOps — a series and a writable source (doc 168 lots 2-3)', () => {
  it('a series keeps its rule, its exceptions and its series id through an edit of its title', () => {
    const data: AgendaData = { events: [event('s', 'Yoga', NOW + DAY, {
      rrule: 'FREQ=WEEKLY;INTERVAL=2', exdates: ['2026-09-22'], seriesId: 'root',
    })] };
    const out = run(data, [{ op: 'edit', event: 's', title: 'Yoga (salle B)' }]);
    expect(out.data.events[0]).toMatchObject({
      title: 'Yoga (salle B)', rrule: 'FREQ=WEEKLY;INTERVAL=2', exdates: ['2026-09-22'], seriesId: 'root',
    });
  });

  it('an edit of what Google owns is marked to be sent; an appointment made here never is', () => {
    const data: AgendaData = { events: [
      event('g', 'Point', NOW + DAY, { sourceId: 'google:primary:abc' }),
      event('l', 'Mine', NOW + DAY),
    ] };
    const out = run(data, [{ op: 'edit', event: 'g', title: 'Point 2' }, { op: 'edit', event: 'l', title: 'Mine 2' }]);
    expect(out.data.events[0]?.syncPending).toBe(NOW);
    expect(out.data.events[1]?.syncPending).toBeUndefined();
  });

  it('an occurrence of a CalDAV series is read-only; the series resource itself is writable', () => {
    expect(isWritableSource('caldav:bbbbbbbbbbbb:%2Fr.ics:u1#20261023T070000')).toBe(false);
    expect(isWritableSource('caldav:bbbbbbbbbbbb:%2Fr.ics:u1')).toBe(true);
    expect(isWritableSource('ics:aaaaaaaaaaaa:u1')).toBe(false);
  });

  it('past the cap the OLDEST deletions are forgotten first', () => {
    let data: AgendaData = { events: [], dismissedSources: Array.from({ length: MAX_DISMISSED_SOURCES }, (_, i) => `google:primary:old${i}`) };
    data = withDismissedSource(data, 'google:primary:newest');
    expect(data.dismissedSources).toHaveLength(MAX_DISMISSED_SOURCES);
    expect(data.dismissedSources?.at(-1)).toBe('google:primary:newest');
    expect(data.dismissedSources?.[0]).toBe('google:primary:old1');
  });
});

describe('applyAgendaOps — the batch', () => {
  it('one failing op does not sink the ones around it', () => {
    const out = run(seed(), [
      { op: 'remove', event: 'e1' },
      { op: 'remove', event: 'ghost' },
      { op: 'remove', event: 'e3' },
    ]);
    expect(out.results.map(r => r.ok)).toEqual([true, false, true]);
    expect(appliedCount(out.results)).toBe(2);
    expect(out.data.events.map(e => e.id)).toEqual(['e2']);
  });

  it('counts what it never looked at', () => {
    const ops: AgendaOp[] = Array.from({ length: MAX_AGENDA_OPS + 2 }, () => ({ op: 'remove', event: 'ghost' }));
    const out = run(seed(), ops);
    expect(out.results).toHaveLength(MAX_AGENDA_OPS);
    expect(out.truncated).toBe(2);
  });

  it('an unknown op is refused', () => {
    const out = run(seed(), [{ op: 'cancel', event: 'e1' } as unknown as AgendaOp]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_OP' });
  });
});

describe('agendaSnapshot — a series the simple cadences cannot say (doc 168 lot 2)', () => {
  it('says its rule, so an agent never takes it for a one-off', () => {
    const data: AgendaData = { events: [event('r', 'Every 2 weeks', NOW + DAY, { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' })] };
    const ev = agendaSnapshot(data, NOW).events.find(e => e.id === 'r');
    expect(ev?.repeatsRule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR');
    expect(ev?.repeats).toBeUndefined();
  });
});

describe('agendaSnapshot', () => {
  it('lists a series ONCE, with its cadence and its next occurrence', () => {
    const view = agendaSnapshot(seed(), NOW);
    const standup = view.events.find(e => e.id === 'e2');
    expect(view.events.filter(e => e.id === 'e2')).toHaveLength(1);
    expect(standup).toMatchObject({ repeats: 'weekly' });
    expect(standup?.nextAt).toBe(NOW + 2 * DAY);
  });

  it('leaves the past out and SAYS how many it left out', () => {
    const view = agendaSnapshot(seed(), NOW);
    expect(view.events.map(e => e.id)).toEqual(['e1', 'e2']);
    expect(view.outsideWindow).toBe(1);
  });

  it('a past one-off carries NO nextAt when it is asked for', () => {
    const view = agendaSnapshot(seed(), NOW, { includePast: true });
    const old = view.events.find(e => e.id === 'e3');
    expect(old).toBeDefined();
    expect(old?.nextAt).toBeUndefined();
    expect(view.outsideWindow).toBe(0);
  });

  it('sorts soonest first and honours an upper bound', () => {
    const view = agendaSnapshot(seed(), NOW, { to: NOW + 36 * 3_600_000 });
    expect(view.events.map(e => e.id)).toEqual(['e1']);
  });

  // 🚨 The worst shape this file can take, and it shipped: `includePast` folded
  // "no occurrence left" together with "its next occurrence is past your
  // window", so the standup two days out came back with NO nextAt - which the
  // reader prints as "no occurrence left", about an appointment that is still
  // coming, to a caller whose next move is to remove it.
  it('includePast does NOT widen the upper bound, and never fakes an absence', () => {
    const view = agendaSnapshot(seed(), NOW, { to: NOW + 36 * 3_600_000, includePast: true });
    // e1 is inside; e2 (in 2 days) is beyond the bound; e3 is genuinely past.
    expect(view.events.map(e => e.id)).toEqual(['e1', 'e3']);
    expect(view.events.find(e => e.id === 'e2')).toBeUndefined();
    expect(view.outsideWindow).toBe(1);
    // The one that IS here without a nextAt is the one that really has none.
    expect(view.events.find(e => e.id === 'e3')?.nextAt).toBeUndefined();
  });

  it('an event beyond the bound is counted outside it, past or not', () => {
    const view = agendaSnapshot(seed(), NOW, { to: NOW + 36 * 3_600_000 });
    // e2 is beyond, e3 is past: two different reasons, one honest count.
    expect(view.outsideWindow).toBe(2);
  });

  it('says how many matches it cut', () => {
    const view = agendaSnapshot(seed(), NOW, { limit: 1 });
    expect(view.events).toHaveLength(1);
    expect(view.total).toBe(2);
    expect(view.truncated).toBe(1);
  });
});
