// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildJournal, pinned before it is split (CONVENTIONS §4.3).
 *
 * The journal reads local days and formats local times, so this file pins
 * its zone (`Europe/Paris`; a `*.tz.test.ts` file runs forked, where the pin
 * takes, and the first test checks it did).
 *
 * Every section in every state (read with items, read and empty, unread,
 * absent), the promises born, kept, and both, a declined appointment, the
 * recordings with and without a name or a note, and the cap. `t` echoes its
 * key and its parameters, so every sentence asked for is in the record.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { buildJournal, type JournalInput, type JournalRecording } from './journalModel';
import type { AgendaEvent } from './agendaShared';
import type { Task, TodoData } from '../todo/todoShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const t = (key: string, p?: Record<string, string | number>) => (p ? `${key} ${JSON.stringify(p)}` : key);
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const NOW = at(15, 21, 30);

const ev = (id: string, extra: Partial<AgendaEvent>): AgendaEvent => ({ id, title: `RDV ${id}`, startAt: at(15, 11), ...extra });
const task = (id: string, extra: Partial<Task>): Task => ({ id, text: `task ${id}`, completed: false, ...extra }) as Task;
const iso = (ms: number) => new Date(ms).toISOString();

const EVENTS: AgendaEvent[] = [
  ev('afternoon', { startAt: at(15, 14), endAt: at(15, 15) }),
  ev('morning', { startAt: at(15, 9), endAt: at(15, 10), attendees: [{ name: 'Ana', response: 'accepted' }, { email: 'g@example.com' }, { self: true, response: 'accepted' }] }),
  ev('declined', { startAt: at(15, 12), attendees: [{ name: 'Bo' }, { self: true, response: 'declined' }] }),
  ev('not-yet', { startAt: at(15, 22) }),
  ev('all-day', { allDay: true, startAt: at(15, 0) }),
  ev('yesterday', { startAt: at(14, 9) }),
  ev('daily', { startAt: at(1, 7), recurrence: { kind: 'daily' } }),
];

const TODO: TodoData = {
  wip: [
    task('done-late', { completed: true, completedAt: at(15, 20) }),
    task('done-early', { completed: true, completedAt: at(15, 8) }),
    task('done-yesterday', { completed: true, completedAt: at(14, 20) }),
    task('done-no-date', { completed: true }),
    task('open', {}),
    task('promise-born-kept', { completed: true, createdAt: at(15, 9), completedAt: at(15, 10), promise: { direction: 'mine' } }),
    task('promise-born', { createdAt: at(15, 9), promise: { direction: 'theirs' } }),
    task('promise-kept', { completed: true, createdAt: at(10, 9), completedAt: at(15, 11), promise: { direction: 'mine' } }),
    task('promise-old', { createdAt: at(10, 9), promise: { direction: 'mine' } }),
  ],
  perso: [task('done-perso', { completed: true, completedAt: at(15, 12) })],
  other: [],
};

const RECS: JournalRecording[] = [
  { id: 'r2', startedAt: iso(at(15, 16)), title: '  ', summary: 'Talked about the plan' },
  { id: 'r1', startedAt: iso(at(15, 10)), title: 'Standup' },
  { id: 'r0', startedAt: iso(at(14, 10)), title: 'Yesterday' },
  { id: 'rx', startedAt: 'not a date', title: 'Broken' },
];

const BASE: JournalInput = { now: NOW, lang: 'fr', agenda: { status: 'absent' }, todo: { status: 'absent' }, recordings: { status: 'absent' }, agents: [] };

interface Scenario { name: string; input: JournalInput }

const SCENARIOS: Scenario[] = [
  { name: 'every section full', input: { ...BASE, agenda: { status: 'ready', data: EVENTS }, todo: { status: 'ready', data: TODO }, recordings: { status: 'ready', data: RECS }, agents: ['Agent A', 'Agent B'] } },
  { name: 'every source unread', input: { ...BASE, agenda: { status: 'unread' }, todo: { status: 'unread' }, recordings: { status: 'unread' } } },
  { name: 'everything absent: empty', input: BASE },
  { name: 'read but empty', input: { ...BASE, agenda: { status: 'ready', data: [] }, todo: { status: 'ready', data: { wip: [], perso: [], other: [] } }, recordings: { status: 'ready', data: [] } } },
  { name: 'only the agents, capped', input: { ...BASE, agents: Array.from({ length: 33 }, (_, i) => `A${i}`) } },
  { name: 'english, early morning', input: { ...BASE, now: at(15, 9, 30), lang: 'en', agenda: { status: 'ready', data: EVENTS }, todo: { status: 'ready', data: TODO }, recordings: { status: 'ready', data: RECS } } },
];

const play = (s: Scenario): unknown => buildJournal(s.input, t);

const GOLDEN = join(__dirname, 'journalModel.buildJournal.golden.json');

describe('buildJournal, pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted evening is journaled exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
