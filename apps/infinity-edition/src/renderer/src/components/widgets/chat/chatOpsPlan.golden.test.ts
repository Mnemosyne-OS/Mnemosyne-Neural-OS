// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Characterization of parseOpsPlan: model answers covering every verb, every
 * reason to drop a proposal, the cap and the older field names must read
 * exactly as they did on 2026-12-10 (chatOpsPlan.golden.json), change keys
 * and order included. Written before parseOpsPlan was split; a deliberate
 * change regenerates the file with MNEMO_WRITE_GOLDEN=1 and says why in its
 * commit.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseOpsPlan } from './chatOpsPlan';
import type { OpsState } from './chatOpsState';

const state: OpsState = {
  block: '',
  tasks: new Map([
    ['t1', { id: 't1', text: 'Appeler la banque', list: 'En cours', listKey: 'wip', done: false }],
    ['t2', { id: 't2', text: 'Finir le rapport', list: 'En cours', listKey: 'wip', done: false }],
    ['t9', { id: 't9', text: 'Déjà faite', list: 'Perso', listKey: 'perso', done: true }],
  ]),
  events: new Map([
    ['e1', { id: 'e1', title: 'Dentiste', startAt: 0 }],
    ['e2', { id: 'e2', title: 'Réunion', startAt: 1 }],
  ]),
  readable: true,
};

const many = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));

const ANSWERS: Array<[string, unknown]> = [
  ['not json', 'I cannot do that.'],
  ['a list', '[1,2]'],
  ['a number', '42'],
  ['empty object', {}],
  ['fenced', '```json\n{"newTasks":["Acheter du pain"]}\n```'],
  ['after prose', 'Here you go: {"newTasks":[{"text":"Pain"}]}'],
  // Tasks that exist.
  ['complete', { taskOps: [{ op: 'complete', task: 't1', done: true }] }],
  ['complete no done', { taskOps: [{ op: 'complete', task: 't1' }] }],
  ['uncomplete', { taskOps: [{ op: 'complete', task: 't9', done: false }] }],
  ['complete already done', { taskOps: [{ op: 'complete', task: 't9', done: true }] }],
  ['uncomplete already open', { taskOps: [{ op: 'complete', task: 't1', done: false }] }],
  ['move', { taskOps: [{ op: 'move', task: 't1', list: '  Perso  ' }] }],
  ['move no list', { taskOps: [{ op: 'move', task: 't1' }] }],
  ['edit text', { taskOps: [{ op: 'edit', task: 't2', text: '  Finir   le rapport annuel ' }] }],
  ['edit due', { taskOps: [{ op: 'edit', task: 't2', dueAt: '2026-12-11 09:00' }] }],
  ['edit due epoch', { taskOps: [{ op: 'edit', task: 't2', dueAt: 1_800_000_000_000 }] }],
  ['edit due null', { taskOps: [{ op: 'edit', task: 't2', dueAt: null }] }],
  ['edit due empty', { taskOps: [{ op: 'edit', task: 't2', dueAt: '' }] }],
  ['edit due NaN', { taskOps: [{ op: 'edit', task: 't2', dueAt: Number.NaN }] }],
  ['edit group', { taskOps: [{ op: 'edit', task: 't2', group: 'Étape 1' }] }],
  ['edit group null', { taskOps: [{ op: 'edit', task: 't2', group: null }] }],
  ['edit group empty', { taskOps: [{ op: 'edit', task: 't2', group: '' }] }],
  ['edit description', { taskOps: [{ op: 'edit', task: 't2', description: 'Les chiffres de 2026' }] }],
  ['edit description null', { taskOps: [{ op: 'edit', task: 't2', description: null }] }],
  ['edit all', { taskOps: [{ op: 'edit', task: 't2', text: 'Rapport', dueAt: '2026-12-12', group: 'G', description: 'D' }] }],
  ['edit nothing', { taskOps: [{ op: 'edit', task: 't2' }] }],
  ['edit text blank', { taskOps: [{ op: 'edit', task: 't2', text: '   ' }] }],
  ['remove', { taskOps: [{ op: 'remove', task: 't1' }] }],
  ['remove permanent', { taskOps: [{ op: 'remove', task: 't1', permanent: true }] }],
  ['remove permanent string', { taskOps: [{ op: 'remove', task: 't1', permanent: 'true' }] }],
  ['list create', { taskOps: [{ op: 'list.create', name: 'Courses' }] }],
  ['list create no name', { taskOps: [{ op: 'list.create' }] }],
  ['list edit', { taskOps: [{ op: 'list.edit', list: 'Perso', name: 'Maison' }] }],
  ['list edit no name', { taskOps: [{ op: 'list.edit', list: 'Perso' }] }],
  ['list remove', { taskOps: [{ op: 'list.remove', list: 'Perso' }] }],
  ['list remove no list', { taskOps: [{ op: 'list.remove' }] }],
  ['list op with a task id', { taskOps: [{ op: 'list.create', task: 'nope', name: 'X' }] }],
  ['unknown task id', { taskOps: [{ op: 'complete', task: 'ghost', done: true }] }],
  ['no task id', { taskOps: [{ op: 'complete', done: true }] }],
  ['unknown verb', { taskOps: [{ op: 'snooze', task: 't1' }] }],
  ['task op not an object', { taskOps: ['complete t1', null, 3] }],
  ['taskOps not a list', { taskOps: { op: 'complete', task: 't1' } }],
  ['todoOps alias', { todoOps: [{ op: 'remove', task: 't2' }] }],
  ['taskOps wins over todoOps', { taskOps: [{ op: 'remove', task: 't1' }], todoOps: [{ op: 'remove', task: 't2' }] }],
  // Appointments that exist.
  ['event remove', { eventOps: [{ op: 'remove', event: 'e1' }] }],
  ['event edit title', { eventOps: [{ op: 'edit', event: 'e1', title: 'Dentiste (Dr Martin)' }] }],
  ['event edit start', { eventOps: [{ op: 'edit', event: 'e1', start: '2026-12-15 10:00' }] }],
  ['event edit end null', { eventOps: [{ op: 'edit', event: 'e1', end: null }] }],
  ['event edit end', { eventOps: [{ op: 'edit', event: 'e1', end: '2026-12-15 11:00' }] }],
  ['event edit end empty', { eventOps: [{ op: 'edit', event: 'e1', end: '' }] }],
  ['event edit allDay', { eventOps: [{ op: 'edit', event: 'e1', allDay: true }] }],
  ['event edit allDay string', { eventOps: [{ op: 'edit', event: 'e1', allDay: 'yes' }] }],
  ['event edit location', { eventOps: [{ op: 'edit', event: 'e1', location: 'Cabinet' }] }],
  ['event edit location null', { eventOps: [{ op: 'edit', event: 'e1', location: null }] }],
  ['event edit all', { eventOps: [{ op: 'edit', event: 'e2', title: 'R', start: 1_800_000_000_000, end: 1_800_000_360_000, allDay: false, location: 'Salle' }] }],
  ['event edit nothing', { eventOps: [{ op: 'edit', event: 'e1' }] }],
  ['event unknown id', { eventOps: [{ op: 'remove', event: 'ghost' }] }],
  ['event unknown verb', { eventOps: [{ op: 'move', event: 'e1' }] }],
  ['event op not an object', { eventOps: [null, 'remove e1'] }],
  ['agendaOps alias', { agendaOps: [{ op: 'remove', event: 'e2' }] }],
  // What does not exist yet.
  ['new task string', { newTasks: ['  Acheter   du lait '] }],
  ['new task object', { newTasks: [{ text: 'Relire', list: 'Perso', group: 'Étape 2' }] }],
  ['new task blank', { newTasks: ['', { text: '  ' }, null, 4] }],
  ['tasks alias', { tasks: ['Pain'] }],
  ['new event', { newEvents: [{ title: 'Déjeuner', start: '2026-12-19 12:30' }] }],
  ['new event full', { newEvents: [{ title: 'Yoga', start: '2026-12-19 18:00', end: '2026-12-19 19:00', allDay: true, location: 'Salle', recurrence: 'weekly' }] }],
  ['new event recurrence none', { newEvents: [{ title: 'Yoga', start: 1_800_000_000_000, recurrence: 'none' }] }],
  ['new event allDay false', { newEvents: [{ title: 'Yoga', start: '2026-12-19', allDay: false }] }],
  ['new event no start', { newEvents: [{ title: 'Yoga' }] }],
  ['new event no title', { newEvents: [{ start: '2026-12-19' }] }],
  ['new event not an object', { newEvents: ['Yoga demain', null] }],
  ['events alias', { events: [{ title: 'Ciné', start: '2026-12-20 20:00' }] }],
  // Several kinds at once: keys run c1, c2… in reading order, drops are counted across them.
  ['mixed', {
    newEvents: [{ title: 'Déjeuner', start: '2026-12-19 12:30' }],
    newTasks: ['Pain', ''],
    eventOps: [{ op: 'remove', event: 'e1' }, { op: 'edit', event: 'ghost' }],
    taskOps: [{ op: 'complete', task: 't1' }, { op: 'list.create', name: 'Courses' }, { op: 'complete', task: 't9' }],
  }],
  ['cap on task ops', { taskOps: many(30, (i) => ({ op: 'list.create', name: `L${i}` })) }],
  ['cap across kinds', {
    taskOps: many(20, (i) => ({ op: 'list.create', name: `L${i}` })),
    eventOps: [{ op: 'remove', event: 'e1' }, { op: 'remove', event: 'e2' }, { op: 'edit', event: 'e1', title: 'X' }],
    newTasks: ['A', 'B', 'C'],
    newEvents: [{ title: 'Z', start: '2026-12-19' }, { title: 'Y' }],
  }],
  ['cap then an unknown id', { taskOps: [...many(25, (i) => ({ op: 'list.create', name: `L${i}` })), { op: 'complete', task: 'ghost' }, { op: 'complete', task: 't1' }] }],
];

const GOLDEN = path.join(__dirname, 'chatOpsPlan.golden.json');

describe('parseOpsPlan characterization', () => {
  it('reads every answer exactly as it did when the golden file was written', () => {
    const actual: Record<string, unknown> = {};
    for (const [name, answer] of ANSWERS) actual[name] = parseOpsPlan(typeof answer === 'string' ? answer : JSON.stringify(answer), state);
    if (process.env.MNEMO_WRITE_GOLDEN === '1') fs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 1)}\n`);
    const expected = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(actual).length).toBe(Object.keys(expected).length);
    // Through JSON, like the file: a key set to undefined reads as absent on both sides.
    expect(JSON.parse(JSON.stringify(actual))).toEqual(expected);
  });
});
