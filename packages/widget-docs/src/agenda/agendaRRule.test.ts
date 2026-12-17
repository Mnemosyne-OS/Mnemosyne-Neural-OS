// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRRule.test.ts — RFC 5545 rules: reading, writing, and the dates they
 * produce (doc 168 lot 2). Every expected date below was worked out by hand
 * against a 2026 calendar.
 */
import { describe, it, expect } from 'vitest';
import { expandRRule, formatRRule, parseRRule, parseUntil } from './agendaRRule';
import { dayKey, normalizeEvent } from './agendaShared';
import { occurrencesInRange, nextOccurrence } from './agendaRecurrence';

const at = (y: number, m: number, d: number, h = 9, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0).getTime();
const keys = (list: number[]) => list.map(dayKey);
const expand = (start: number, rule: string, from: number, to: number, max = 50) =>
  keys(expandRRule(start, parseRRule(rule)!, from, to, { max, dayKeyOf: dayKey }));

describe('parseRRule / formatRRule', () => {
  it('reads and writes back the canonical form', () => {
    const rule = parseRRule('RRULE:freq=weekly;interval=2;byday=MO,WE')!;
    expect(rule).toMatchObject({ freq: 'WEEKLY', interval: 2, byDay: [{ weekday: 1 }, { weekday: 3 }] });
    expect(formatRRule(rule)).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE');
    expect(formatRRule(parseRRule('FREQ=MONTHLY;BYDAY=-1FR')!)).toBe('FREQ=MONTHLY;BYDAY=-1FR');
  });

  it('refuses what it does not understand rather than guess', () => {
    expect(parseRRule('FREQ=HOURLY')).toBeNull();
    expect(parseRRule('FREQ=DAILY;BYHOUR=9')).toBeNull();
    expect(parseRRule('FREQ=WEEKLY;BYDAY=2MO')).toBeNull(); // an ordinal needs a month or a year
    expect(parseRRule('FREQ=DAILY;COUNT=3;UNTIL=20261231')).toBeNull();
    expect(parseRRule('FREQ=DAILY;INTERVAL=0')).toBeNull();
    expect(parseRRule('FREQ=MONTHLY;BYMONTHDAY=32')).toBeNull();
    expect(parseRRule(42)).toBeNull();
  });

  it('reads the three spellings of UNTIL', () => {
    expect(parseUntil('20261231T235959Z')).toBe(Date.UTC(2026, 11, 31, 23, 59, 59));
    expect(parseUntil('20261231T120000')).toBe(at(2026, 12, 31, 12));
    expect(parseUntil('20261231')).toBe(new Date(2027, 0, 1).getTime() - 1);
    expect(parseUntil('2026-12-31')).toBeNull();
  });
});

describe('expandRRule', () => {
  it('every other week on Monday and Wednesday', () => {
    // 2026-10-05 is a Monday.
    expect(expand(at(2026, 10, 5), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', at(2026, 10, 1), at(2026, 11, 1)))
      .toEqual(['2026-10-05', '2026-10-07', '2026-10-19', '2026-10-21']);
  });

  it('the last Friday of every month', () => {
    expect(expand(at(2026, 10, 30), 'FREQ=MONTHLY;BYDAY=-1FR', at(2026, 10, 1), at(2027, 1, 31)))
      .toEqual(['2026-10-30', '2026-11-27', '2026-12-25', '2027-01-29']);
  });

  it('the second Tuesday of every month', () => {
    expect(expand(at(2026, 10, 13), 'FREQ=MONTHLY;BYDAY=2TU', at(2026, 10, 1), at(2026, 12, 31)))
      .toEqual(['2026-10-13', '2026-11-10', '2026-12-08']);
  });

  it('the last weekday of the month, through BYSETPOS', () => {
    expect(expand(at(2026, 10, 30), 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', at(2026, 10, 1), at(2027, 1, 31)))
      .toEqual(['2026-10-30', '2026-11-30', '2026-12-31', '2027-01-29']);
  });

  it('skips the months that lack the day, never clamps', () => {
    expect(expand(at(2026, 1, 31), 'FREQ=MONTHLY', at(2026, 1, 1), at(2026, 6, 30)))
      .toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });

  it('counts from the start of the series, even when the window starts later', () => {
    expect(expand(at(2026, 10, 1), 'FREQ=DAILY;COUNT=5', at(2026, 10, 4), at(2026, 10, 30)))
      .toEqual(['2026-10-04', '2026-10-05']);
  });

  it('stops at UNTIL, inclusive', () => {
    expect(expand(at(2026, 10, 1), 'FREQ=DAILY;UNTIL=20261003', at(2026, 10, 1), at(2026, 10, 30)))
      .toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);
  });

  it('a yearly birthday, and a yearly rule on months', () => {
    expect(expand(at(2024, 2, 29), 'FREQ=YEARLY', at(2024, 1, 1), at(2029, 1, 1))).toEqual(['2024-02-29', '2028-02-29']);
    expect(expand(at(2026, 1, 15), 'FREQ=YEARLY;BYMONTH=1,7', at(2026, 1, 1), at(2027, 1, 31)))
      .toEqual(['2026-01-15', '2026-07-15', '2027-01-15']);
  });

  it('skips far ahead without walking years of dates', () => {
    const out = expand(at(2000, 1, 3), 'FREQ=WEEKLY;BYDAY=MO', at(2026, 10, 1), at(2026, 10, 31));
    expect(out).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
  });

  it('keeps the wall-clock time of the first occurrence', () => {
    const list = expandRRule(at(2026, 10, 5, 14, 30), parseRRule('FREQ=WEEKLY')!, at(2026, 10, 1), at(2026, 10, 31), { max: 10, dayKeyOf: dayKey });
    expect(list.every(t => new Date(t).getHours() === 14 && new Date(t).getMinutes() === 30)).toBe(true);
  });

  it('excluded days are skipped but still count toward COUNT', () => {
    const list = expandRRule(at(2026, 10, 1), parseRRule('FREQ=DAILY;COUNT=3')!, at(2026, 10, 1), at(2026, 10, 30), {
      max: 10, excluded: new Set(['2026-10-02']), dayKeyOf: dayKey,
    });
    expect(keys(list)).toEqual(['2026-10-01', '2026-10-03']);
  });
});

describe('the event file and the walk', () => {
  it('keeps a readable rule and its exceptions, drops an unreadable one', () => {
    const kept = normalizeEvent({ id: 'a', title: 'x', startAt: at(2026, 10, 5), rrule: 'freq=weekly;byday=mo', exdates: ['2026-10-12', 'nope'] });
    expect(kept).toMatchObject({ rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: ['2026-10-12'] });
    const dropped = normalizeEvent({ id: 'b', title: 'x', startAt: at(2026, 10, 5), rrule: 'FREQ=HOURLY', exdates: ['2026-10-12'] });
    expect(dropped?.rrule).toBeUndefined();
    // No series left, so no exceptions either.
    expect(dropped?.exdates).toBeUndefined();
  });

  it('occurrencesInRange follows the rule and skips the exceptions', () => {
    const event = normalizeEvent({
      id: 's', title: 'x', startAt: at(2026, 10, 5), endAt: at(2026, 10, 5, 10),
      rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', exdates: ['2026-10-19'],
    })!;
    const list = occurrencesInRange(event, at(2026, 10, 1), at(2026, 11, 30));
    expect(list.map(o => dayKey(o.start))).toEqual(['2026-10-05', '2026-11-02', '2026-11-16', '2026-11-30']);
    expect(list[0]!.end! - list[0]!.start).toBe(3_600_000);
    expect(list[0]!.key).toBe('s:2026-10-05');
  });

  it('an exception on a simple kind is skipped, and the next occurrence is found past it', () => {
    const event = normalizeEvent({
      id: 'd', title: 'x', startAt: at(2026, 10, 1), recurrence: { kind: 'daily' },
      exdates: ['2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06'],
    })!;
    expect(dayKey(nextOccurrence(event, at(2026, 10, 1, 12))!.start)).toBe('2026-10-07');
  });
});
