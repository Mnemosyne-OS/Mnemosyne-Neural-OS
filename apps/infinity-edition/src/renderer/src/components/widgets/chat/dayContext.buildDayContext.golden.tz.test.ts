// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildDayContext, pinned before it is split (CONVENTIONS §4.3).
 *
 * The block stamps local dates and times, so this file pins its zone
 * (`Europe/Paris`; a `*.tz.test.ts` file runs forked, where the pin takes,
 * and the first test checks it did).
 *
 * Every pair of store states (read, not read), a question about the day and
 * one that is not, a backlog past the title cap, appointments past theirs,
 * series of both spellings, lists that are empty of open tasks. The whole
 * block, its decision and its `detailed` flag are recorded.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { buildDayContext, type DayStores } from './dayContext';
import type { AgendaData, AgendaEvent } from '../agenda/agendaShared';
import type { Task, TodoData } from '../todo/todoShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const t = (key: string) => `<${key}>`;
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const NOW = at(15, 9, 30);

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, text: `task ${id}`, completed: false, ...extra }) as Task;
const ev = (id: string, extra: Partial<AgendaEvent>): AgendaEvent => ({ id, title: `RDV ${id}`, startAt: at(15, 11), ...extra });

const TODO: TodoData = {
  wip: [
    task('due-later-today', { dueAt: at(15, 18) }),
    task('overdue', { dueAt: at(12, 9), group: 'Step 1' }),
    task('tomorrow', { dueAt: at(16, 9) }),
    task('done', { completed: true, dueAt: at(14, 9) }),
    task('note', { kind: 'note', dueAt: at(14, 9) } as Partial<Task>),
    task('plain'),
  ],
  perso: [],
  other: [task('other-1')],
  lists: { garden: [task('g1'), task('g2', { completed: true })], empty: [task('e1', { completed: true })] },
  cats: [
    { key: 'wip' }, { key: 'perso', label: 'Mine' }, { key: 'other' }, { key: 'garden', label: '  ' }, { key: 'empty', label: 'Empty list' },
  ] as TodoData['cats'],
};
const ONE: TodoData = { wip: [task('only')], perso: [], other: [], cats: [{ key: 'wip' }] as TodoData['cats'] };
const BIG: TodoData = {
  wip: Array.from({ length: 25 }, (_, i) => task(`w${i}`)),
  perso: Array.from({ length: 10 }, (_, i) => task(`p${i}`)),
  other: Array.from({ length: 4 }, (_, i) => task(`o${i}`)),
};
const ALL_DONE: TodoData = { wip: [task('x', { completed: true })], perso: [], other: [] };

const AGENDA: AgendaData = { events: [
  ev('today', { startAt: at(15, 11), location: 'Room 4' }),
  ev('tomorrow', { startAt: at(16, 10) }),
  ev('weekly', { startAt: at(1, 8), recurrence: { kind: 'weekly', weekdays: [] } }),
  ev('rrule', { startAt: at(1, 19), rrule: 'FREQ=DAILY;INTERVAL=3' }),
  ev('next-month', { startAt: at(15, 10) + 40 * 86_400_000 }),
  ev('past', { startAt: at(10, 10) }),
] };
const FAR: AgendaData = { events: [ev('far', { startAt: at(15, 10) + 30 * 86_400_000 })] };
const MANY: AgendaData = { events: Array.from({ length: 23 }, (_, i) => ev(`m${i}`, { startAt: at(15, 10) + i * 3_600_000 })) };

const S = (todo: TodoData | null, todoReady: boolean, agenda: AgendaData | null, agendaReady: boolean): DayStores => ({ todo, todoReady, agenda, agendaReady });

interface Scenario { name: string; stores: DayStores; question: string; now?: number }

const SCENARIOS: Scenario[] = [
  { name: 'neither read', stores: S(TODO, false, AGENDA, false), question: 'what about today' },
  { name: 'both read, not about the day', stores: S(TODO, true, AGENDA, true), question: 'explain Bayes theorem' },
  { name: 'both read, about the day', stores: S(TODO, true, AGENDA, true), question: "Qu'est-ce que j'ai à faire aujourd'hui ?" },
  { name: 'todo only, about the day', stores: S(TODO, true, null, true), question: 'my tasks' },
  { name: 'agenda only, about the day', stores: S(null, false, AGENDA, true), question: 'my calendar' },
  { name: 'agenda read but null, todo read', stores: S(ONE, true, null, true), question: 'hoy' },
  { name: 'empty question', stores: S(ONE, true, FAR, true), question: '   ' },
  { name: 'one task, nothing this week', stores: S(ONE, true, FAR, true), question: 'this week' },
  { name: 'past the title cap and the event cap', stores: S(BIG, true, MANY, true), question: 'schedule' },
  { name: 'every list empty of open tasks, no appointment at all', stores: S(ALL_DONE, true, { events: [] }, true), question: 'tasks' },
  { name: 'late evening', stores: S(TODO, true, AGENDA, true), question: 'tomorrow', now: at(15, 23, 59) },
];

const play = (s: Scenario): unknown => buildDayContext(s.stores, s.question, t, s.now ?? NOW);

const GOLDEN = join(__dirname, 'dayContext.buildDayContext.golden.json');

describe('buildDayContext, pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted turn gets exactly the block it got before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
