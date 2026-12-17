// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsApply.test.ts — what the person is told happened, against what the
 * file actually holds.
 *
 * Only the STORE is faked here (the two `mutate*` functions and the file they
 * hold). Everything above it is the real arithmetic the MCP door runs, which
 * is the whole point of routing the chat through it: a test that mocked
 * `applyTodoOps` would be testing the mock.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyTodoData, type Task, type TodoData } from '../todo/todoShared';
import type { AgendaData } from '../agenda/agendaShared';
import type { ProposedChange } from './chatOpsPlan';

let todoData: TodoData;
let agendaData: AgendaData;
/** The disk refusing, with the store's own semantics: the value changed, the
 *  write did not land. */
let diskRefuses = false;
/** The store that has not read its file yet: the mutator never runs. */
let notLoaded = false;

vi.mock('../todo/todoStore', () => ({
  readTodos: () => todoData,
  mutateTodos: async (fn: (d: TodoData) => TodoData) => {
    if (notLoaded) return false;
    const next = fn(todoData);
    const changed = next !== todoData;
    if (changed && !diskRefuses) todoData = next;
    return changed && !diskRefuses;
  },
}));
vi.mock('../agenda/agendaStore', () => ({
  readAgenda: () => agendaData,
  mutateAgenda: async (fn: (d: AgendaData) => AgendaData) => {
    if (notLoaded) return false;
    const next = fn(agendaData);
    const changed = next !== agendaData;
    if (changed && !diskRefuses) agendaData = next;
    return changed && !diskRefuses;
  },
}));

const { applyChanges } = await import('./chatOpsApply');

const t = (key: string) =>
  ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

const task = (id: string, text: string, extra: Partial<Task> = {}): Task =>
  ({ id, text, completed: false, ...extra });

beforeEach(() => {
  todoData = { ...emptyTodoData(), wip: [task('t1', 'Appeler la banque'), task('t2', 'Finir le rapport')] };
  agendaData = { events: [{ id: 'e1', title: 'Dentiste', startAt: Date.now() + 86_400_000 } as never] };
  diskRefuses = false;
  notLoaded = false;
});

const tick = (key: string, id: string): ProposedChange =>
  ({ key, kind: 'todoOp', verb: 'complete', subject: id, op: { op: 'complete', task: id, done: true } });
const newTask = (key: string, text: string, list = 'En cours'): ProposedChange =>
  ({ key, kind: 'newTask', verb: 'newTask', subject: text, task: { text }, list });

describe('applyChanges', () => {
  it('writes nothing, and reports nothing, for an empty selection', async () => {
    const before = todoData;
    const report = await applyChanges([], t);
    expect(report).toEqual({ lines: [], applied: 0, failed: 0 });
    expect(todoData).toBe(before);
  });

  it('applies the approved ops and the file holds them', async () => {
    const report = await applyChanges([tick('c1', 't1')], t);
    expect(report.applied).toBe(1);
    expect(report.lines[0]).toMatchObject({ key: 'c1', ok: true, subject: 'Appeler la banque' });
    expect(todoData.wip.find(x => x.id === 't1')?.completed).toBe(true);
  });

  it('🚨 names the ONE that was refused instead of reporting the batch', async () => {
    // The id went stale between the draft and the press: the door refuses that
    // op and applies the rest.
    const report = await applyChanges([tick('c1', 't1'), tick('c2', 'gone'), tick('c3', 't2')], t);
    expect(report.lines.map(l => [l.key, l.ok, l.error ?? null])).toEqual([
      ['c1', true, null],
      ['c2', false, 'TASK_NOT_FOUND'],
      ['c3', true, null],
    ]);
    expect(report).toMatchObject({ applied: 2, failed: 1 });
  });

  it('🚨 a disk that refused is not a change that happened', async () => {
    diskRefuses = true;
    const report = await applyChanges([tick('c1', 't1')], t);
    expect(report.lines[0]).toMatchObject({ ok: false, error: 'WRITE_FAILED' });
    expect(todoData.wip.find(x => x.id === 't1')?.completed).toBe(false);
  });

  it('🎭 a store that never read its file has no per-op verdict to give', async () => {
    notLoaded = true;
    const report = await applyChanges([tick('c1', 't1'), tick('c2', 't2')], t);
    expect(report.lines.every(l => !l.ok && l.error === 'WRITE_FAILED')).toBe(true);
    expect(report.failed).toBe(2);
  });

  it('files new tasks into the list they name, creating it when it is new', async () => {
    const report = await applyChanges([newTask('c1', 'Relire le contrat', 'Contrats')], t);
    expect(report.applied).toBe(1);
    const created = Object.values(todoData.lists ?? {}).flat() as Task[];
    expect([...todoData.wip, ...todoData.perso, ...todoData.other, ...created]
      .some(x => x.text === 'Relire le contrat')).toBe(true);
  });

  it('🪤 two new tasks with the SAME text are both reported as filed', async () => {
    // A set of written titles held one of them, and the second line came back
    // "refused" for a failure that never happened.
    const report = await applyChanges([newTask('c1', 'Relancer'), newTask('c2', 'Relancer')], t);
    expect(report.lines.map(l => [l.key, l.ok])).toEqual([['c1', true], ['c2', true]]);
    expect(todoData.wip.filter(x => x.text === 'Relancer')).toHaveLength(2);
  });

  it('changes an appointment, and says which one', async () => {
    const report = await applyChanges([{
      key: 'c1', kind: 'agendaOp', verb: 'editEvent', subject: 'Dentiste',
      op: { op: 'edit', event: 'e1', title: 'Dentiste (reporté)' },
    }], t);
    expect(report.lines[0]).toMatchObject({ ok: true, subject: 'Dentiste (reporté)' });
    expect(agendaData.events[0]?.title).toBe('Dentiste (reporté)');
  });

  it('files a new appointment, and refuses one whose date the door cannot read', async () => {
    const report = await applyChanges([
      { key: 'c1', kind: 'newEvent', verb: 'newEvent', subject: 'Déjeuner', event: { title: 'Déjeuner', start: '2026-09-19 12:30' } },
      { key: 'c2', kind: 'newEvent', verb: 'newEvent', subject: 'Flou', event: { title: 'Flou', start: 'jeudi prochain' } },
    ], t);
    expect(report.lines.map(l => [l.key, l.ok])).toEqual([['c1', true], ['c2', false]]);
    expect(agendaData.events.some(e => e.title === 'Déjeuner')).toBe(true);
    expect(agendaData.events.some(e => e.title === 'Flou')).toBe(false);
  });

  it('keeps the four routes apart in one mixed batch', async () => {
    const report = await applyChanges([
      tick('c1', 't1'),
      newTask('c2', 'Nouvelle'),
      { key: 'c3', kind: 'agendaOp', verb: 'removeEvent', subject: 'Dentiste', destructive: true, op: { op: 'remove', event: 'e1' } },
      { key: 'c4', kind: 'newEvent', verb: 'newEvent', subject: 'Réunion', event: { title: 'Réunion', start: '2026-09-20 09:00' } },
    ], t);
    expect(report.applied).toBe(4);
    expect(report.lines.map(l => l.key).sort()).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(agendaData.events.some(e => e.title === 'Dentiste')).toBe(false);
  });
});

describe('applyChanges — origin (doc 170)', () => {
  it('a task the human confirmed in the chat is from a conversation, never waiting in triage', async () => {
    await applyChanges([newTask('k1', 'Relire le contrat')], t);
    const added = todoData.wip.find(x => x.text === 'Relire le contrat');
    expect(added?.origin).toEqual({ by: 'chat' });
    expect(added?.triage).toBeUndefined();
  });
});
