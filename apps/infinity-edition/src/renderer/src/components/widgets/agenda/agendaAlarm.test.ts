// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaAlarm.test.ts — when an appointment's reminder is due (sweep A1).
 *
 * The two rules from the Todo's field (doc 96 §3), in their agenda form: no
 * catch-up (the OCCURRENCE is remembered, never the instant), and a snooze
 * REPLACES the next ring — plus the one chosen number, the late grace.
 */
import { describe, it, expect } from 'vitest';
import {
  nextAgendaRing, msUntilAgendaRing, snoozeAgendaAlarm, firedAgendaAlarm, LATE_GRACE_MS,
} from './agendaAlarm';
import { defaultAlarm, dayKey, type AgendaEvent, type AgendaAlarm } from './agendaShared';

const MIN = 60_000;
const DAY = 86_400_000;
/** A Monday morning, local time, so keys and clock times read naturally. */
const T0 = new Date(2026, 7, 31, 9, 0, 0, 0).getTime();

function ev(over: Partial<AgendaEvent> = {}, alarm: Partial<AgendaAlarm> = {}): AgendaEvent {
  return {
    id: 'e1', title: 'Dentist', startAt: T0 + 10 * MIN, createdAt: T0, updatedAt: T0,
    alarm: { ...defaultAlarm(15), ...alarm },
    ...over,
  };
}
const keyFor = (start: number) => `e1:${dayKey(start)}`;

describe('nextAgendaRing', () => {
  it('rings minutesBefore before the start, for that occurrence', () => {
    const e = ev();
    expect(nextAgendaRing(e, T0)).toEqual({ at: e.startAt - 15 * MIN, key: keyFor(e.startAt), start: e.startAt });
  });

  it('has no ring without a reminder, or with one switched off', () => {
    const { alarm: _a, ...bare } = ev();
    expect(nextAgendaRing(bare, T0)).toBeNull();
    expect(nextAgendaRing(ev({}, { enabled: false }), T0)).toBeNull();
    expect(msUntilAgendaRing(ev({}, { enabled: false }), T0)).toBeNull();
  });

  it('does not ring an occurrence that already rang', () => {
    const e = ev({}, { lastFiredKey: keyFor(T0 + 10 * MIN) });
    expect(nextAgendaRing(e, T0)).toBeNull();
  });

  // 🚨 NO CATCH-UP. A daily stand-up closed for four days rings ONCE, for the
  // occurrence coming up — the three it missed are not owed.
  it('a recurring event closed for days rings once, for the next occurrence only', () => {
    const anchor = T0 - 4 * DAY + 10 * MIN;
    const e = ev({ startAt: anchor, recurrence: { kind: 'daily', interval: 1 } as never },
      { lastFiredKey: keyFor(anchor) });
    const ring = nextAgendaRing(e, T0);
    expect(ring?.key).toBe(keyFor(T0 + 10 * MIN));
    expect(ring?.start).toBe(T0 + 10 * MIN);
    // And once that one rang, nothing until tomorrow's comes into view.
    expect(nextAgendaRing({ ...e, alarm: firedAgendaAlarm(e.alarm!, ring!.key) }, T0)).toBeNull();
  });

  // The one CHOSEN number: an occurrence that started less than LATE_GRACE_MS
  // ago still counts as "the next one", so "at the time" can ring at all.
  it('a lead of zero rings within the grace after the start, and not beyond it', () => {
    const within = ev({ startAt: T0 - 3 * MIN }, { minutesBefore: 0 });
    expect(nextAgendaRing(within, T0)?.at).toBe(T0 - 3 * MIN);
    const beyond = ev({ startAt: T0 - LATE_GRACE_MS - MIN }, { minutesBefore: 0 });
    expect(nextAgendaRing(beyond, T0)).toBeNull();
  });

  it('an appointment missed while the app was closed is not rung afterwards', () => {
    // Started half an hour ago with a 15-minute lead: the moment is gone.
    expect(nextAgendaRing(ev({ startAt: T0 - 30 * MIN }), T0)).toBeNull();
  });

  // 🚨 A SNOOZE REPLACES THE NEXT RING — five minutes, even though the lead is
  // fifteen and the schedule "already rang" this occurrence.
  it('a snooze replaces the next ring, for the same occurrence', () => {
    const e = ev();
    const key = keyFor(e.startAt);
    const snoozed = { ...e, alarm: snoozeAgendaAlarm(firedAgendaAlarm(e.alarm!, key), key, 5, T0) };
    expect(nextAgendaRing(snoozed, T0)).toEqual({ at: T0 + 5 * MIN, key, start: e.startAt });
    expect(msUntilAgendaRing(snoozed, T0 + 2 * MIN)).toBe(3 * MIN);
    expect(msUntilAgendaRing(snoozed, T0 + 9 * MIN)).toBe(0);
  });

  it('a snooze taken on one occurrence rings for THAT one, never for the next', () => {
    const anchor = T0 - DAY + 10 * MIN;
    const yesterday = keyFor(anchor);
    const e = ev({ startAt: anchor, recurrence: { kind: 'daily', interval: 1 } as never },
      { lastFiredKey: yesterday, snoozedKey: yesterday, snoozedUntil: T0 + 5 * MIN });
    // The pending snooze is owed to yesterday's occurrence: its key, its start.
    expect(nextAgendaRing(e, T0)).toEqual({ at: T0 + 5 * MIN, key: yesterday, start: anchor });
    // Once it has rung, today's occurrence follows the ordinary rule.
    const after = { ...e, alarm: firedAgendaAlarm(e.alarm!, yesterday) };
    expect(nextAgendaRing(after, T0)).toEqual({ at: T0 + 10 * MIN - 15 * MIN, key: keyFor(T0 + 10 * MIN), start: T0 + 10 * MIN });
  });

  // 🚨 THE SNOOZE OUTLIVES THE GRACE. The schedule forgets an occurrence ten
  // minutes after it starts; a snooze of fifteen or sixty minutes taken on a
  // reminder set "at the time" therefore used to vanish — no ring, no clear.
  describe('a snooze longer than lead + grace still rings (the silent no-op)', () => {
    it('+15 on a one-off with a lead of zero, asked after the grace has passed', () => {
      const e = ev({ startAt: T0 }, { minutesBefore: 0 });
      const key = keyFor(T0);
      const snoozed = { ...e, alarm: snoozeAgendaAlarm(firedAgendaAlarm(e.alarm!, key), key, 15, T0) };
      // 12 minutes in: past LATE_GRACE_MS, so the schedule has no next occurrence.
      expect(nextAgendaRing(snoozed, T0 + 12 * MIN)).toEqual({ at: T0 + 15 * MIN, key, start: T0 });
      expect(msUntilAgendaRing(snoozed, T0 + 12 * MIN)).toBe(3 * MIN);
    });

    it('+60 on a daily event, asked when the schedule would already say "tomorrow"', () => {
      const e = ev({ startAt: T0, recurrence: { kind: 'daily' } }, { minutesBefore: 0 });
      const key = keyFor(T0);
      const snoozed = { ...e, alarm: snoozeAgendaAlarm(firedAgendaAlarm(e.alarm!, key), key, 60, T0) };
      expect(nextAgendaRing(snoozed, T0 + 30 * MIN)).toEqual({ at: T0 + 60 * MIN, key, start: T0 });
      // And the ring, once recorded, hands over to tomorrow's occurrence.
      const rung = { ...e, alarm: firedAgendaAlarm(snoozed.alarm, key) };
      expect(nextAgendaRing(rung, T0 + 61 * MIN)).toEqual({ at: T0 + DAY, key: keyFor(T0 + DAY), start: T0 + DAY });
    });

    it('a snooze whose occurrence no longer exists yields to the schedule', () => {
      // The appointment was moved to another day after the snooze was taken.
      const e = ev({}, { snoozedKey: 'e1:2020-01-01', snoozedUntil: T0 + 5 * MIN });
      expect(nextAgendaRing(e, T0)).toEqual({ at: e.startAt - 15 * MIN, key: keyFor(e.startAt), start: e.startAt });
      // Another event's key on the SAME day is not this event's snooze either.
      const foreign = ev({}, { snoozedKey: `e2:${dayKey(e.startAt)}`, snoozedUntil: T0 + 5 * MIN });
      expect(nextAgendaRing(foreign, T0)).toEqual({ at: e.startAt - 15 * MIN, key: keyFor(e.startAt), start: e.startAt });
    });
  });

  it('recording the ring clears the snooze it fulfils', () => {
    const a = snoozeAgendaAlarm(defaultAlarm(15), 'e1:2026-08-31', 5, T0);
    expect(a.snoozedUntil).toBe(T0 + 5 * MIN);
    const fired = firedAgendaAlarm(a, 'e1:2026-08-31');
    expect(fired).toMatchObject({ lastFiredKey: 'e1:2026-08-31', snoozedUntil: null, snoozedKey: null });
  });

  it('an unreadable snooze length falls back to five minutes rather than "now"', () => {
    expect(snoozeAgendaAlarm(defaultAlarm(15), 'k', NaN, T0).snoozedUntil).toBe(T0 + 5 * MIN);
    expect(snoozeAgendaAlarm(defaultAlarm(15), 'k', -3, T0).snoozedUntil).toBe(T0 + 5 * MIN);
  });
});
