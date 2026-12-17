// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaSeries.test.ts — the spelling a series is saved in, « this time only »
 * and « the whole series » (doc 168 lot 2), plus the editor's draft ↔ rule.
 */
import { describe, it, expect } from 'vitest';
import { detachOccurrence, ruleOf, seriesFields, shiftSeries, simpleRecurrenceOf } from './agendaSeries';
import { draftFromEvent, ruleFromDraft, defaultRecurrenceDraft, weekdayPosition } from './agendaRecurrenceDraft';
import { formatRRule, parseRRule } from './agendaRRule';
import { recurrenceText } from './agendaRecurrenceText';
import { defaultAlarm, type AgendaEvent } from './agendaShared';

const at = (y: number, m: number, d: number, h = 9, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0).getTime();
const rule = (s: string) => parseRRule(s)!;
const t = (key: string, p?: Record<string, string | number>) => (p ? `${key}(${Object.values(p).join(',')})` : key);

describe('the spelling a series is saved in', () => {
  it('a rule the simple kinds say exactly is saved as the simple kind', () => {
    expect(simpleRecurrenceOf(rule('FREQ=DAILY'), at(2026, 10, 5))).toEqual({ kind: 'daily' });
    expect(simpleRecurrenceOf(rule('FREQ=WEEKLY;BYDAY=WE,MO'), at(2026, 10, 5))).toEqual({ kind: 'weekly', weekdays: [1, 3] });
    expect(simpleRecurrenceOf(rule('FREQ=MONTHLY'), at(2026, 10, 5))).toEqual({ kind: 'monthly' });
  });

  it('what they cannot say stays a rule', () => {
    expect(simpleRecurrenceOf(rule('FREQ=WEEKLY;INTERVAL=2'), at(2026, 10, 5))).toBeNull();
    expect(simpleRecurrenceOf(rule('FREQ=MONTHLY;BYDAY=-1FR'), at(2026, 10, 30))).toBeNull();
    // The simple kind clamps the 31st to short months, a rule skips them.
    expect(simpleRecurrenceOf(rule('FREQ=MONTHLY'), at(2026, 1, 31))).toBeNull();
    expect(simpleRecurrenceOf(rule('FREQ=YEARLY'), at(2028, 2, 29))).toBeNull();
  });

  it('an end goes to recurrenceUntil when the rest is simple', () => {
    const until = at(2026, 12, 31, 23, 59);
    expect(seriesFields({ ...rule('FREQ=DAILY'), until }, at(2026, 10, 5)))
      .toEqual({ recurrence: { kind: 'daily' }, rrule: null, recurrenceUntil: until });
    expect(seriesFields(rule('FREQ=DAILY;COUNT=3'), at(2026, 10, 5)))
      .toEqual({ recurrence: null, rrule: 'FREQ=DAILY;COUNT=3', recurrenceUntil: null });
  });

  it('ruleOf reads both spellings', () => {
    expect(formatRRule(ruleOf({ startAt: at(2026, 10, 5), recurrence: { kind: 'weekly', weekdays: [] } })!)).toBe('FREQ=WEEKLY;BYDAY=MO');
    expect(ruleOf({ startAt: 0, rrule: 'FREQ=YEARLY' })?.freq).toBe('YEARLY');
    expect(ruleOf({ startAt: 0 })).toBeNull();
  });
});

describe('this time only', () => {
  it('the occurrence leaves the series and comes back as a one-off', () => {
    const series: AgendaEvent = {
      id: 's', title: 'Yoga', startAt: at(2026, 10, 5, 18), endAt: at(2026, 10, 5, 19),
      recurrence: { kind: 'weekly', weekdays: [1] }, linkedTaskIds: ['t'],
      alarm: { ...defaultAlarm(15), lastFiredKey: 's:2026-10-12' }, location: 'Studio',
    };
    const { series: s2, single } = detachOccurrence(series, at(2026, 10, 12, 18), { startAt: at(2026, 10, 13, 19), endAt: at(2026, 10, 13, 20) });
    expect(s2.exdates).toEqual(['2026-10-12']);
    expect(single).toMatchObject({ title: 'Yoga', location: 'Studio', startAt: at(2026, 10, 13, 19), endAt: at(2026, 10, 13, 20), seriesId: 's' });
    expect(single.recurrence).toBeUndefined();
    expect(single.linkedTaskIds).toBeUndefined();
    expect(single.alarm?.lastFiredKey).toBeNull();
    expect(single.id).not.toBe('s');
  });

  // The series' done marks are about OTHER days: a one-off moved onto one of
  // those days would show as done before it happened.
  it('the one-off does not inherit the days the series was marked done', () => {
    const series: AgendaEvent = {
      id: 's', title: 'Yoga', startAt: at(2026, 10, 5, 18), recurrence: { kind: 'daily' }, doneDays: ['2026-10-13'],
    };
    const { series: s2, single } = detachOccurrence(series, at(2026, 10, 12, 18), { startAt: at(2026, 10, 13, 19), endAt: null });
    expect(single.doneDays).toBeUndefined();
    expect(s2.doneDays).toEqual(['2026-10-13']);
  });
});

describe('the whole series', () => {
  const weekly: AgendaEvent = {
    id: 's', title: 'Yoga', startAt: at(2026, 10, 5, 18), endAt: at(2026, 10, 5, 19),
    recurrence: { kind: 'weekly', weekdays: [1, 3] }, exdates: ['2026-10-12'],
  };

  it('a time change moves the anchor and keeps the exceptions', () => {
    const out = shiftSeries(weekly, at(2026, 10, 19, 18), { startAt: at(2026, 10, 19, 19, 30), endAt: at(2026, 10, 19, 20, 30) })!;
    expect(out.startAt).toBe(at(2026, 10, 5, 19, 30));
    expect(out.endAt).toBe(at(2026, 10, 5, 20, 30));
    expect(out.exdates).toEqual(['2026-10-12']);
    expect(out.recurrence).toEqual({ kind: 'weekly', weekdays: [1, 3] });
  });

  it('a day change turns the weekdays and drops the exceptions', () => {
    const out = shiftSeries(weekly, at(2026, 10, 19, 18), { startAt: at(2026, 10, 20, 18), endAt: at(2026, 10, 20, 19) })!;
    expect(out.startAt).toBe(at(2026, 10, 6, 18));
    expect(out.recurrence).toEqual({ kind: 'weekly', weekdays: [2, 4] });
    expect(out.exdates).toBeUndefined();
  });

  it('a series pinned to « the 2nd Tuesday » cannot change day', () => {
    const pinned: AgendaEvent = { id: 'p', title: 'x', startAt: at(2026, 10, 13), rrule: 'FREQ=MONTHLY;BYDAY=2TU' };
    expect(shiftSeries(pinned, at(2026, 10, 13), { startAt: at(2026, 10, 14), endAt: null })).toBeNull();
    expect(shiftSeries(pinned, at(2026, 10, 13), { startAt: at(2026, 10, 13, 11), endAt: null })).not.toBeNull();
  });

  it('a rule with weekdays turns them', () => {
    const r: AgendaEvent = { id: 'r', title: 'x', startAt: at(2026, 10, 5), rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO' };
    expect(shiftSeries(r, at(2026, 10, 5), { startAt: at(2026, 10, 6), endAt: null })?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU');
  });
});

describe('the editor draft', () => {
  it('« the last Friday » and « every 2 weeks on Mon, Wed until 31 Dec »', () => {
    const start = at(2026, 10, 30); // the last Friday of October
    expect(weekdayPosition(start)).toEqual({ weekday: 5, nth: 5, isLast: true });
    const last = ruleFromDraft({ ...defaultRecurrenceDraft(start, 'MONTHLY'), monthMode: 'last' }, start);
    expect(formatRRule(last)).toBe('FREQ=MONTHLY;BYDAY=-1FR');
    const two = ruleFromDraft({ ...defaultRecurrenceDraft(at(2026, 10, 5), 'WEEKLY'), interval: 2, weekdays: [3, 1], end: 'until', until: '2026-12-31' }, at(2026, 10, 5));
    expect(two).toMatchObject({ freq: 'WEEKLY', interval: 2, byDay: [{ weekday: 1 }, { weekday: 3 }], until: new Date(2027, 0, 1).getTime() - 1 });
  });

  it('a stored series reads back into the same draft, and what it cannot show is null', () => {
    const ev = { startAt: at(2026, 10, 13), rrule: 'FREQ=MONTHLY;BYDAY=2TU;COUNT=6' };
    expect(draftFromEvent(ev)).toMatchObject({ freq: 'MONTHLY', monthMode: 'nth', end: 'count', count: 6 });
    expect(draftFromEvent({ startAt: at(2026, 10, 13), rrule: 'FREQ=YEARLY;BYMONTH=1,7' })).toBeNull();
  });

  it('says the series in words', () => {
    expect(recurrenceText({ startAt: at(2026, 10, 5), rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE' }, 'en', t))
      .toBe('agenda.rrule.everyN.week(2) · Mon, Wed');
    expect(recurrenceText({ startAt: at(2026, 10, 5), recurrence: { kind: 'daily' } }, 'en', t)).toBe('agenda.recurrence.daily');
    expect(recurrenceText({ startAt: 0 }, 'en', t)).toBeNull();
  });
});
