// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildBriefing, pinned before it is split (CONVENTIONS §4.3).
 *
 * The briefing reads local days and formats local times, so this file pins
 * its zone (`Europe/Paris`; a `*.tz.test.ts` file runs forked, where the pin
 * takes, and the first test checks it did).
 *
 * Every section in every state: read with items, read and empty, unread,
 * absent; the capped lists; mail with and without its read hour, with names
 * and subjects missing; MnemoClima dated and not. `t` echoes its key and its
 * parameters, so every sentence the briefing asks for is in the record.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
process.env['TZ'] = 'Europe/Paris';

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { buildBriefing, type BriefingInput } from './briefingModel';
import type { AgendaEvent } from './agendaShared';
import type { Task, TodoData } from '../todo/todoShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const t = (key: string, p?: Record<string, string | number>) => (p ? `${key} ${JSON.stringify(p)}` : key);
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const NOW = at(15, 9, 30);

const ev = (id: string, extra: Partial<AgendaEvent>): AgendaEvent => ({ id, title: `RDV ${id}`, startAt: at(15, 11), ...extra });
const task = (id: string, extra: Partial<Task>): Task => ({ id, text: `task ${id}`, completed: false, ...extra }) as Task;

const EVENTS: AgendaEvent[] = [
  ev('later', { startAt: at(15, 14), endAt: at(15, 15) }),
  ev('soon', { startAt: at(15, 10), endAt: at(15, 11), attendees: [
    { name: 'Ana', response: 'accepted' }, { name: 'Bo' }, { name: 'Cy' }, { name: 'Di' },
    { email: 'guest@example.com' }, { name: 'No', response: 'declined' }, { self: true },
  ] }),
  ev('over', { startAt: at(15, 7), endAt: at(15, 8) }),
  ev('no-end-running', { startAt: at(15, 9) }),
  ev('all-day', { allDay: true, startAt: at(15, 0) }),
  ev('tomorrow', { startAt: at(16, 9) }),
  ev('daily', { startAt: at(1, 18), endAt: at(1, 19), recurrence: { kind: 'daily' }, attendees: [{ email: 'x@example.com' }] }),
];

const TODO: TodoData = {
  wip: [
    task('due-today', { dueAt: at(15, 18) }),
    task('late', { dueAt: at(12, 9) }),
    task('done', { dueAt: at(15, 8), completed: true }),
    task('no-due', {}),
    task('tomorrow', { dueAt: at(16, 9) }),
    task('promise-late', { dueAt: at(14, 9), promise: { direction: 'mine' } }),
    task('promise-today', { dueAt: at(15, 20), promise: { direction: 'mine' } }),
  ],
  perso: [task('first', { dueAt: at(10, 9) })],
  other: [],
};
const MANY: TodoData = { wip: Array.from({ length: 11 }, (_, i) => task(`m${i}`, { dueAt: at(15, 1 + i) })), perso: [], other: [] };

const BASE: BriefingInput = { now: NOW, lang: 'fr', agenda: { status: 'absent' }, todo: { status: 'absent' }, agents: [], clima: null };

interface Scenario { name: string; input: BriefingInput }

const SCENARIOS: Scenario[] = [
  { name: 'every section full', input: {
    ...BASE,
    agenda: { status: 'ready', data: EVENTS },
    todo: { status: 'ready', data: TODO },
    agents: [{ title: 'Agent A', state: 'waiting' }, { title: 'Agent B', state: 'blocked' }],
    mail: { status: 'ready', data: { recent: [{ fromName: 'Eve', subject: 'Hello' }, { fromName: '  ', subject: '  ' }, { fromName: null, subject: 'Re: x' }], readAt: new Date(at(15, 9, 12)).toISOString() } },
    clima: { status: 'Sunny, 18°', seenAt: new Date(at(14, 20)).toISOString() },
  } },
  { name: 'every source unread', input: { ...BASE, agenda: { status: 'unread' }, todo: { status: 'unread' }, mail: { status: 'unread' } } },
  { name: 'everything absent: empty', input: BASE },
  { name: 'read but empty', input: { ...BASE, agenda: { status: 'ready', data: [] }, todo: { status: 'ready', data: { wip: [], perso: [], other: [] } }, mail: { status: 'ready', data: { recent: [] } } } },
  { name: 'mail without its read hour, clima undated', input: {
    ...BASE,
    mail: { status: 'ready', data: { recent: [{ fromName: 'Eve', subject: 'Hi' }], readAt: 'not a date' } },
    clima: { status: 'Rain', seenAt: null },
  } },
  { name: 'mail absent, null, clima with a bad date', input: { ...BASE, mail: null, clima: { status: 'Fog', seenAt: 'garbage' } } },
  { name: 'capped lists', input: {
    ...BASE,
    agenda: { status: 'ready', data: Array.from({ length: 10 }, (_, i) => ev(`c${i}`, { startAt: at(15, 10 + i), endAt: at(15, 10 + i, 30) })) },
    todo: { status: 'ready', data: MANY },
    agents: Array.from({ length: 9 }, (_, i) => ({ title: `A${i}`, state: 'waiting' as const })),
  } },
  { name: 'english, late evening', input: { ...BASE, now: at(15, 23, 50), lang: 'en', agenda: { status: 'ready', data: EVENTS }, todo: { status: 'ready', data: TODO } } },
];

const play = (s: Scenario): unknown => buildBriefing(s.input, t);

const GOLDEN = join(__dirname, 'briefingModel.buildBriefing.golden.json');

describe('buildBriefing, pinned (golden)', () => {
  it('the zone pin took: this file proves nothing on a UTC clock', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getHours()).toBe(14);
  });

  it('every scripted morning is briefed exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
