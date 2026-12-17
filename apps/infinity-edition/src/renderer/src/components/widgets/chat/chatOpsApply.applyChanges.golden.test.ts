// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * applyChanges, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every door it calls is faked and journals its call, in order, with its
 * arguments: the two stores' `mutate*`, the two op appliers, the two plan
 * importers, the default-list read and the ops log. Each scenario scripts
 * what the doors answer (a store not loaded, a disk that refuses, a refused
 * op, an import that wrote only some lines), and the record is the report plus
 * that journal. Moving one write before another changes the journal.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import type { ProposedChange } from './chatOpsPlan';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface Script {
  todoLoaded: boolean;
  todoWrote: boolean;
  todoResults: Array<{ op: string; ok: boolean; error?: string; subject?: string }>;
  agendaLoaded: boolean;
  agendaWrote: boolean;
  agendaResults: Array<{ op: string; ok: boolean; error?: string; title?: string }>;
  /** One answer per importTaskPlan call, in order. */
  taskImports: Array<{ ok: true; titles: string[] } | { ok: false; error: string; lists: string[] }>;
  eventImport: { ok: true; filed: Array<{ title: string }> } | { ok: false; error: string };
  categories: Array<{ key: string }>;
}

const journal: unknown[][] = [];
let script: Script;
let taskImportIndex = 0;

vi.mock('../todo/todoStore', () => ({
  readTodos: () => { journal.push(['readTodos']); return { todo: 'file' }; },
  mutateTodos: async (fn: (d: unknown) => unknown) => {
    journal.push(['mutateTodos']);
    if (!script.todoLoaded) return false;
    journal.push(['mutateTodos returned', plain(fn({ todo: 'file' }))]);
    return script.todoWrote;
  },
}));
vi.mock('../agenda/agendaStore', () => ({
  mutateAgenda: async (fn: (d: unknown) => unknown) => {
    journal.push(['mutateAgenda']);
    if (!script.agendaLoaded) return false;
    journal.push(['mutateAgenda returned', plain(fn({ agenda: 'file' }))]);
    return script.agendaWrote;
  },
}));
vi.mock('../todo/todoOps', () => ({
  applyTodoOps: (data: unknown, ops: unknown, t: (k: string) => string) => {
    journal.push(['applyTodoOps', plain(data), plain(ops), t('probe')]);
    return { data: { todo: 'next' }, results: script.todoResults, truncated: 0, lists: [] };
  },
  appliedCount: (results: Array<{ ok: boolean }>) => results.filter(r => r.ok).length,
}));
vi.mock('../agenda/agendaOps', () => ({
  applyAgendaOps: (data: unknown, ops: unknown) => {
    journal.push(['applyAgendaOps', plain(data), plain(ops)]);
    return { data: { agenda: 'next' }, results: script.agendaResults };
  },
  appliedCount: (results: Array<{ ok: boolean }>) => results.filter(r => r.ok).length,
}));
vi.mock('../todo/todoPlan', () => ({
  importTaskPlan: async (plan: unknown, t: (k: string) => string) => {
    journal.push(['importTaskPlan', plain(plan), t('probe')]);
    return script.taskImports[taskImportIndex++] ?? { ok: false, error: 'NO_SCRIPT', lists: [] };
  },
}));
vi.mock('../agenda/agendaPlan', () => ({
  importAgendaPlan: async (plan: unknown) => {
    journal.push(['importAgendaPlan', plain(plan)]);
    return script.eventImport;
  },
}));
vi.mock('../todo/todoShared', () => ({
  categoriesOf: (data: unknown) => { journal.push(['categoriesOf', plain(data)]); return script.categories; },
}));
vi.mock('./chatOpsLog', () => ({
  opsLog: (line: string) => { journal.push(['opsLog', line]); },
}));

const { applyChanges } = await import('./chatOpsApply');

const t = (key: string) => `t:${key}`;

const BASE: Script = {
  todoLoaded: true, todoWrote: true, todoResults: [],
  agendaLoaded: true, agendaWrote: true, agendaResults: [],
  taskImports: [], eventImport: { ok: true, filed: [] }, categories: [{ key: 'wip' }],
};

const tick = (key: string, id: string): ProposedChange =>
  ({ key, kind: 'todoOp', verb: 'complete', subject: id, op: { op: 'complete', task: id, done: true } } as ProposedChange);
const move = (key: string, id: string): ProposedChange =>
  ({ key, kind: 'agendaOp', verb: 'move', subject: id, op: { op: 'move', event: id, startAt: 1 } } as unknown as ProposedChange);
const newTask = (key: string, text: string, list: string): ProposedChange =>
  ({ key, kind: 'newTask', verb: 'newTask', subject: `S ${text}`, task: { text }, list } as ProposedChange);
const newEvent = (key: string, title: string): ProposedChange =>
  ({ key, kind: 'newEvent', verb: 'newEvent', subject: title, event: { title, start: '2026-12-12 10:00' } } as unknown as ProposedChange);

interface Scenario { name: string; changes: ProposedChange[]; script?: Partial<Script> }

const MIXED: ProposedChange[] = [
  newEvent('e1', 'Dentist'),
  tick('c1', 't1'),
  newTask('n1', 'Buy milk', 'Groceries'),
  move('a1', 'ev1'),
  tick('c2', 't2'),
  newTask('n2', 'Call Bob', ''),
  newTask('n3', 'Buy eggs', 'Groceries'),
  newEvent('e2', 'Gym'),
  move('a2', 'ev2'),
];

const SCENARIOS: Scenario[] = [
  { name: 'an empty selection writes nothing', changes: [] },
  {
    name: 'every kind, every door says yes',
    changes: MIXED,
    script: {
      todoResults: [{ op: 'complete', ok: true, subject: 'Task one' }, { op: 'complete', ok: true }],
      agendaResults: [{ op: 'move', ok: true, title: 'Event one' }, { op: 'move', ok: true }],
      taskImports: [{ ok: true, titles: ['Buy milk', 'Buy eggs'] }, { ok: true, titles: ['Call Bob'] }],
      eventImport: { ok: true, filed: [{ title: 'Dentist' }, { title: 'Gym' }] },
    },
  },
  {
    name: 'stores not loaded: the mutators never run',
    changes: MIXED,
    script: {
      todoLoaded: false, agendaLoaded: false,
      taskImports: [{ ok: false, error: 'WRITE_FAILED', lists: ['wip'] }, { ok: false, error: 'LIST_NOT_FOUND', lists: [] }],
      eventImport: { ok: false, error: 'WRITE_FAILED' },
    },
  },
  {
    name: 'the disk refuses what changed',
    changes: MIXED,
    script: {
      todoWrote: false, agendaWrote: false,
      todoResults: [{ op: 'complete', ok: true }, { op: 'complete', ok: false, error: 'TASK_NOT_FOUND' }],
      agendaResults: [{ op: 'move', ok: false, error: 'EVENT_NOT_FOUND', title: 'Gone' }, { op: 'move', ok: true }],
      taskImports: [{ ok: true, titles: ['Buy milk'] }, { ok: true, titles: [] }],
      eventImport: { ok: true, filed: [{ title: 'Gym' }] },
    },
  },
  {
    name: 'nothing changed and no write: each refusal keeps its own code',
    changes: [tick('c1', 't1'), tick('c2', 't2'), move('a1', 'ev1'), move('a2', 'ev2')],
    script: {
      todoWrote: false, agendaWrote: false,
      todoResults: [{ op: 'complete', ok: false, error: 'TASK_NOT_FOUND' }, { op: 'complete', ok: false }],
      agendaResults: [{ op: 'move', ok: false }, { op: 'move', ok: false, error: 'BAD_START', title: 'Late' }],
    },
  },
  {
    name: 'more results than ops',
    changes: [tick('c1', 't1'), tick('c2', 't2'), move('a1', 'ev1'), move('a2', 'ev2')],
    script: {
      todoResults: [{ op: 'complete', ok: true }, { op: 'complete', ok: true }, { op: 'complete', ok: false }],
      agendaResults: [{ op: 'move', ok: true }, { op: 'move', ok: true }, { op: 'move', ok: true }],
    },
  },
  {
    name: 'no list named and no list to default to',
    changes: [newTask('n1', 'Orphan', ''), newTask('n2', 'Other orphan', ''), newTask('n3', 'Named', 'Home')],
    script: { categories: [], taskImports: [{ ok: true, titles: ['Named'] }] },
  },
  {
    name: 'a first category with no record',
    changes: [newTask('n1', 'Orphan', '')],
    script: { categories: [undefined as never, { key: 'perso' }] },
  },
  {
    name: 'two lines with the same text, the door wrote one',
    changes: [newTask('n1', 'Same', 'L'), newTask('n2', 'Same', 'L'), newEvent('e1', 'Twice'), newEvent('e2', 'Twice')],
    script: { taskImports: [{ ok: true, titles: ['Same'] }], eventImport: { ok: true, filed: [{ title: 'Twice' }] } },
  },
  {
    name: 'refusals with no subject',
    changes: [
      { key: 'z1', kind: 'newEvent', verb: 'newEvent', subject: '', event: { title: '' } } as unknown as ProposedChange,
    ],
    script: { eventImport: { ok: false, error: '' } },
  },
  {
    name: 'only appointments',
    changes: [move('a1', 'ev1'), newEvent('e1', 'Alone')],
    script: { agendaResults: [{ op: 'move', ok: true, title: 'Moved' }], eventImport: { ok: true, filed: [{ title: 'Alone' }] } },
  },
  {
    name: 'a refusal the door gives no reason for',
    changes: [newEvent('e1', 'Lost'), newEvent('e2', 'Also lost')],
    script: { eventImport: { ok: false } as unknown as Script['eventImport'] },
  },
];

async function play(s: Scenario): Promise<unknown> {
  script = { ...BASE, ...s.script };
  taskImportIndex = 0;
  journal.length = 0;
  const report = await applyChanges(s.changes, t);
  return { report, journal: [...journal] };
}

const GOLDEN = join(__dirname, 'chatOpsApply.applyChanges.golden.json');

describe('applyChanges, pinned (golden)', () => {
  it('every scripted press reports and writes exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
