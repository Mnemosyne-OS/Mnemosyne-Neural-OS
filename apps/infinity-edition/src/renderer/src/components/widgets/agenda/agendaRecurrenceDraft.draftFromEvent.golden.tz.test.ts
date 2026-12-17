// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * draftFromEvent, pinned before it is split (CONVENTIONS §4.3).
 *
 * The draft reads the start's local weekday, day of the month and the end
 * day, so this file pins its zone (`Europe/Paris`; a `*.tz.test.ts` file runs
 * forked, where the pin takes, and the first test checks it did).
 *
 * Every rung of the ladder is hit, plus inputs where two rungs compete: an end
 * date AND a count (the date wins), a day of the month that is not the
 * start's with no weekday, a weekday that is both the 4th and the last.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { draftFromEvent } from './agendaRecurrenceDraft';
import type { AgendaEvent } from './agendaShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

type Ev = Pick<AgendaEvent, 'recurrence' | 'rrule' | 'startAt' | 'recurrenceUntil'>;

/** Thursday 22 October 2026, 18:00: the 4th Thursday, not the last. */
const THU4 = new Date(2026, 9, 22, 18, 0).getTime();
/** Thursday 29 October 2026: the 5th Thursday, and the last. */
const THU5 = new Date(2026, 9, 29, 18, 0).getTime();
/** Thursday 24 September 2026: the 4th Thursday AND the last (30 days). */
const THU_LAST4 = new Date(2026, 8, 24, 9, 0).getTime();
const UNTIL = new Date(2026, 11, 31, 23, 30).getTime();

interface Scenario { name: string; event: Ev }

const S = (name: string, event: Ev): Scenario => ({ name, event });

const SCENARIOS: Scenario[] = [
  S('no series', { startAt: THU4 }),
  S('unreadable rule, no simple kind', { startAt: THU4, rrule: 'FREQ=SOMETIMES' }),
  S('unreadable rule falls back to the simple kind', { startAt: THU4, rrule: 'nonsense', recurrence: { kind: 'monthly' } }),
  S('BYMONTH refused', { startAt: THU4, rrule: 'FREQ=YEARLY;BYMONTH=10' }),
  S('BYSETPOS refused', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=TH;BYSETPOS=2' }),
  S('WKST other than Monday refused', { startAt: THU4, rrule: 'FREQ=WEEKLY;WKST=SU' }),
  S('daily kind', { startAt: THU4, recurrence: { kind: 'daily' } }),
  S('daily every 3, count', { startAt: THU4, rrule: 'FREQ=DAILY;INTERVAL=3;COUNT=12' }),
  S('daily with a weekday refused', { startAt: THU4, rrule: 'FREQ=DAILY;BYDAY=MO' }),
  S('daily with a month day refused', { startAt: THU4, rrule: 'FREQ=DAILY;BYMONTHDAY=3' }),
  S('weekly kind, no weekdays', { startAt: THU4, recurrence: { kind: 'weekly', weekdays: [] } }),
  S('weekly kind, weekdays', { startAt: THU4, recurrence: { kind: 'weekly', weekdays: [5, 1, 3] } }),
  S('weekly rule, no BYDAY', { startAt: THU4, rrule: 'FREQ=WEEKLY;INTERVAL=2' }),
  S('weekly rule, BYDAY unsorted, until', { startAt: THU4, rrule: 'FREQ=WEEKLY;BYDAY=FR,MO,WE;UNTIL=20261231T225959Z' }),
  S('weekly with a month day refused', { startAt: THU4, rrule: 'FREQ=WEEKLY;BYMONTHDAY=3' }),
  S('monthly kind', { startAt: THU4, recurrence: { kind: 'monthly' } }),
  S('monthly, its own day of the month', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYMONTHDAY=22' }),
  S('monthly, another day of the month, no weekday', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYMONTHDAY=23' }),
  S('monthly, two days of the month', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYMONTHDAY=22,23' }),
  S('monthly, its day of the month AND a weekday', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYMONTHDAY=22;BYDAY=TH' }),
  S('monthly, the 4th Thursday', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=4TH' }),
  S('monthly, the last Thursday', { startAt: THU5, rrule: 'FREQ=MONTHLY;BYDAY=-1TH' }),
  S('monthly, the last Thursday on a 4th that is also the last', { startAt: THU_LAST4, rrule: 'FREQ=MONTHLY;BYDAY=-1TH' }),
  S('monthly, the 4th Thursday on a 4th that is also the last', { startAt: THU_LAST4, rrule: 'FREQ=MONTHLY;BYDAY=4TH' }),
  S('monthly, the 2nd Thursday (not the start)', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=2TH' }),
  S('monthly, another weekday', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=4FR' }),
  S('monthly, two weekdays', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=4TH,-1TH' }),
  S('monthly, a weekday without ordinal', { startAt: THU4, rrule: 'FREQ=MONTHLY;BYDAY=TH' }),
  S('yearly kind', { startAt: THU4, recurrence: { kind: 'yearly' } }),
  S('yearly with a weekday refused', { startAt: THU4, rrule: 'FREQ=YEARLY;BYDAY=1MO' }),
  S('yearly with a month day refused', { startAt: THU4, rrule: 'FREQ=YEARLY;BYMONTHDAY=1' }),
  S('series end date only', { startAt: THU4, recurrence: { kind: 'daily' }, recurrenceUntil: UNTIL }),
  S('end date AND count: the date wins', { startAt: THU4, rrule: 'FREQ=WEEKLY;COUNT=5', recurrenceUntil: UNTIL }),
  S('rule until and an earlier series end: the earlier wins', { startAt: THU4, rrule: 'FREQ=DAILY;UNTIL=20270115T000000Z', recurrenceUntil: UNTIL }),
  S('rule until earlier than the series end', { startAt: THU4, rrule: 'FREQ=DAILY;UNTIL=20261115T000000Z', recurrenceUntil: UNTIL }),
  S('count only', { startAt: THU4, rrule: 'FREQ=YEARLY;COUNT=3' }),
];

const play = (s: Scenario): unknown => draftFromEvent(s.event);

const GOLDEN = join(__dirname, 'agendaRecurrenceDraft.draftFromEvent.golden.json');

describe('draftFromEvent, pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted series opens the editor exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
