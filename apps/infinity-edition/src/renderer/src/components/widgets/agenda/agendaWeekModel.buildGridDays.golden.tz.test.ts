// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildGridDays, pinned before it is split (CONVENTIONS §4.3).
 *
 * The grid reads local time (day bounds, minutes of the day), so this file
 * pins its own zone: `Europe/Paris`, whose 2026-10-25 lasts 25 hours. A
 * `*.tz.test.ts` file runs in a forked process, where the pin takes; the
 * first test refuses to pass when it did not.
 *
 * Each scenario hands a list of appointments and tasks, built by hand, and
 * records every day the grid returns: all-day rows, timed blocks (cut at
 * midnight, laid out in columns, locked or not) and task marks.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { buildGridDays } from './agendaWeekModel';
import type { AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const ev = (id: string, extra: Partial<AgendaEvent>): AgendaEvent => ({ id, title: `title ${id}`, startAt: at(23, 10), ...extra });
const task = (id: string, extra: Partial<Task>): Task => ({ id, text: `task ${id}`, completed: false, ...extra }) as Task;

const WEEK = ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26'];

const EVENTS: AgendaEvent[] = [
  ev('timed', { startAt: at(23, 10), endAt: at(23, 11) }),
  ev('overlap', { startAt: at(23, 10, 30), endAt: at(23, 12) }),
  ev('later', { startAt: at(23, 12), endAt: at(23, 13) }),
  ev('long-first', { startAt: at(23, 10, 30), endAt: at(23, 15) }),
  ev('point-late', { startAt: at(23, 23, 50) }),
  ev('to-midnight', { startAt: at(23, 23), endAt: at(24, 0) }),
  ev('overnight', { startAt: at(24, 22), endAt: at(25, 2) }),
  ev('dst-fold', { startAt: Date.UTC(2026, 9, 25, 0, 40), endAt: Date.UTC(2026, 9, 25, 1, 0) }),
  ev('dst-point', { startAt: Date.UTC(2026, 9, 25, 0, 40) }),
  ev('zero', { startAt: at(26, 9), endAt: at(26, 9) }),
  ev('from-before', { startAt: at(21, 20), endAt: at(23, 3) }),
  ev('span', { allDay: true, startAt: at(24, 0), endAt: at(26, 0) }),
  ev('single-day', { allDay: true, startAt: at(23, 0) }),
  ev('early-day', { allDay: true, startAt: at(22, 0), endAt: at(23, 0) }),
  ev('weekly', { startAt: at(5, 8), endAt: at(5, 9), recurrence: { kind: 'weekly', weekdays: [] } }),
  ev('daily-point', { startAt: at(20, 7), recurrence: { kind: 'daily' } }),
  ev('outside', { startAt: at(28, 10), endAt: at(28, 11) }),
  ev('ics', { startAt: at(26, 14), endAt: at(26, 15), sourceId: 'ics:s1:abc' }),
  ev('google-ro', { startAt: at(26, 14), endAt: at(26, 16), sourceId: 'google:shared:x' }),
  ev('google-rw', { startAt: at(26, 15), endAt: at(26, 16), sourceId: 'google:primary:y' }),
];

const TASKS: Task[] = [
  task('late-in-day', { dueAt: at(24, 18) }),
  task('early-in-day', { dueAt: at(24, 9) }),
  task('done', { dueAt: at(24, 10), completed: true }),
  task('no-due', {}),
  task('nan-due', { dueAt: Number.NaN }),
  task('outside', { dueAt: at(28, 9) }),
  task('day-end', { dueAt: new Date(2026, 9, 26, 23, 59, 59, 999).getTime() }),
];

interface Scenario { name: string; events: AgendaEvent[]; tasks: Task[]; keys: string[]; readOnly?: Set<string> }

const SCENARIOS: Scenario[] = [
  { name: 'a week with everything', events: EVENTS, tasks: TASKS, keys: WEEK, readOnly: new Set(['google:shared:']) },
  { name: 'no read-only set', events: EVENTS, tasks: TASKS, keys: WEEK },
  { name: 'one bad key among the days', events: EVENTS, tasks: TASKS, keys: ['2026-10-24', 'not-a-day', '2026-02-31', '2026-10-25'] },
  { name: 'only bad keys', events: EVENTS, tasks: TASKS, keys: ['nope', '2026-13-01'] },
  { name: 'a single day, the 25-hour one', events: EVENTS, tasks: TASKS, keys: ['2026-10-25'] },
  { name: 'empty inputs', events: [], tasks: [], keys: WEEK },
];

const play = (s: Scenario): unknown => buildGridDays(s.events, s.tasks, s.keys, s.readOnly);

const GOLDEN = join(__dirname, 'agendaWeekModel.buildGridDays.golden.json');

describe('buildGridDays, pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
    expect(new Date(Date.UTC(2026, 11, 1, 12)).getHours()).toBe(13);
  });

  it('every scripted week is laid out exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
