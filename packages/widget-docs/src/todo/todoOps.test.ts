// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The rules that keep an agent from quietly losing someone's backlog.
 *
 * Every case here is a way the door could be wrong while looking right: a
 * removal that skipped the archive, a list deleted with its tasks inside, an
 * edit that emptied a task's text so the next boot dropped it, a batch that
 * half-applied. None of them would show up as a crash.
 */
import { describe, it, expect } from 'vitest';
import { applyTodoOps, appliedCount, MAX_TODO_OPS, type TodoOp } from './todoOps';
import { todoSnapshot } from './todoSnapshot';
import { emptyTodoData, catLabel, categoriesOf, listOf, type Task, type TodoData } from './todoShared';

const t = (key: string): string => key;

function task(id: string, text: string, extra: Partial<Task> = {}): Task {
  return { id, text, completed: false, ...extra };
}

function seed(): TodoData {
  return {
    ...emptyTodoData(),
    wip: [task('t1', 'Ship the thing'), task('t2', 'Call the bank')],
    perso: [task('t3', 'Buy bread')],
    other: [],
    cats: [
      { key: 'wip', color: '#111' },
      { key: 'perso', color: '#222' },
      { key: 'other', color: '#333' },
      { key: 'c-x', label: 'Courses', color: '#444' },
    ],
    lists: { 'c-x': [] },
  };
}

const run = (data: TodoData, ops: TodoOp[], now = 1_000): ReturnType<typeof applyTodoOps> =>
  applyTodoOps(data, ops, t, now);

describe('applyTodoOps — removal', () => {
  it('archives by default, keeping the list it came from', () => {
    const out = run(seed(), [{ op: 'remove', task: 't1' }]);
    expect(out.results[0]).toMatchObject({ ok: true, subject: 'Ship the thing', permanent: false });
    expect(out.data.wip.map(x => x.id)).toEqual(['t2']);
    expect(out.data.archive).toHaveLength(1);
    expect(out.data.archive?.[0]).toMatchObject({ cat: 'wip', at: 1_000 });
    expect(out.data.archive?.[0]?.task.text).toBe('Ship the thing');
  });

  it('deletes for good only when `permanent` is said out loud', () => {
    const out = run(seed(), [{ op: 'remove', task: 't1', permanent: true }]);
    expect(out.results[0]).toMatchObject({ ok: true, permanent: true });
    expect(out.data.wip).toHaveLength(1);
    expect(out.data.archive ?? []).toHaveLength(0);
  });

  it('drops the canvas pin on the way to the archive, and keeps the alarm', () => {
    const data = seed();
    data.wip[0] = task('t1', 'Ship the thing', {
      pin: { x: 1, y: 2, scale: 1, rot: 0, locked: false },
      alarm: {
        every: 2, unit: 'hour', anchor: 0, lastFiredAt: null, snoozedUntil: null,
        enabled: true, sound: true, ring: 'chime', volume: 0.7, ringSeconds: 4,
      },
    });
    const out = run(data, [{ op: 'remove', task: 't1' }]);
    expect(out.data.archive?.[0]?.task.pin).toBeUndefined();
    expect(out.data.archive?.[0]?.task.alarm?.every).toBe(2);
  });

  it('refuses an id that names nothing, and changes nothing', () => {
    const data = seed();
    const out = run(data, [{ op: 'remove', task: 'nope' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'TASK_NOT_FOUND' });
    expect(out.data).toBe(data);
  });

  it('🚨 never matches a task by its TITLE — a text passed as an id is refused', () => {
    // Two tasks can share a title, and an agent that guesses from a title it
    // read earlier would archive whichever came first. Only the id names one.
    const data = seed();
    for (const op of [
      { op: 'remove', task: 'Ship the thing' },
      { op: 'complete', task: 'Call the bank', done: true },
      { op: 'move', task: 'Buy bread', list: 'wip' },
    ] as TodoOp[]) {
      const out = run(data, [op]);
      expect(out.results[0]).toMatchObject({ ok: false, error: 'TASK_NOT_FOUND' });
      expect(out.data).toBe(data);
    }
  });
});

describe('applyTodoOps — editing', () => {
  it('refuses to empty a task text (the next read would drop the task)', () => {
    const data = seed();
    const out = run(data, [{ op: 'edit', task: 't1', text: '   ' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'TEXT_EMPTY', subject: 'Ship the thing' });
    expect(out.data).toBe(data);
  });

  it('leaves untouched fields alone and CLEARS the ones sent as null', () => {
    const data = seed();
    data.wip[0] = task('t1', 'Ship the thing', { description: 'the long one', color: '#f00', dueAt: 42 });
    const out = run(data, [{ op: 'edit', task: 't1', description: null }]);
    const edited = out.data.wip[0] as Task;
    expect(edited.description).toBeUndefined();
    expect(edited.color).toBe('#f00');
    expect(edited.dueAt).toBe(42);
    expect(edited.text).toBe('Ship the thing');
  });

  // 🚨 A due date nobody can read is a refusal, not "clear it". `"next week"`
  // fell into the `else delete` and an edit meant to SET a due date cleared
  // the one the task had, under `ok: true`.
  it('refuses an unreadable due date and leaves the one the task has', () => {
    const data = seed();
    data.wip[0] = task('t1', 'Ship the thing', { dueAt: 42 });
    for (const bad of ['next week', NaN, Infinity, true, {}, '2026-13-40'] as unknown[]) {
      const out = run(data, [{ op: 'edit', task: 't1', dueAt: bad as number }]);
      expect(out.results[0], `dueAt ${String(bad)}`).toMatchObject({ ok: false, error: 'BAD_DUE', subject: 'Ship the thing' });
      expect(out.data, `dueAt ${String(bad)} changed the file`).toBe(data);
      expect((out.data.wip[0] as Task).dueAt).toBe(42);
    }
  });

  it('reads a due date given as an ISO string the way the agenda door does, and null still clears', () => {
    const data = seed();
    data.wip[0] = task('t1', 'Ship the thing', { dueAt: 42 });
    const set = run(data, [{ op: 'edit', task: 't1', dueAt: '2026-09-10T09:30:00' }]);
    expect(set.results[0]).toMatchObject({ ok: true });
    expect((set.data.wip[0] as Task).dueAt).toBe(new Date(2026, 8, 10, 9, 30, 0, 0).getTime());
    const asNumber = run(data, [{ op: 'edit', task: 't1', dueAt: 7_000 }]);
    expect((asNumber.data.wip[0] as Task).dueAt).toBe(7_000);
    const cleared = run(data, [{ op: 'edit', task: 't1', dueAt: null }]);
    expect((cleared.data.wip[0] as Task).dueAt).toBeUndefined();
  });

  it('checking off records the tally; un-checking never takes it back', () => {
    const on = run(seed(), [{ op: 'complete', task: 't1', done: true }]);
    expect(on.data.stats?.completed).toBe(1);
    expect(on.data.wip[0]?.completedAt).toBe(1_000);

    const off = run(on.data, [{ op: 'complete', task: 't1', done: false }]);
    expect(off.data.stats?.completed).toBe(1);
    expect(off.data.wip[0]?.completed).toBe(false);
    expect(off.data.wip[0]?.completedAt).toBeUndefined();
  });

  it('a complete that changes nothing is NO_CHANGE, not a silent success', () => {
    const out = run(seed(), [{ op: 'complete', task: 't1', done: false }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'NO_CHANGE' });
  });
});

describe('applyTodoOps — moving', () => {
  it('accepts a list named by key or by displayed label', () => {
    const byKey = run(seed(), [{ op: 'move', task: 't1', list: 'perso' }]);
    expect(byKey.data.perso.map(x => x.id)).toEqual(['t3', 't1']);

    const byName = run(seed(), [{ op: 'move', task: 't1', list: 'courses' }]);
    expect(byName.results[0]).toMatchObject({ ok: true, list: 'Courses' });
    expect(byName.data.lists?.['c-x']?.map(x => x.id)).toEqual(['t1']);
  });

  it('refuses a destination that is not a list', () => {
    const data = seed();
    const out = run(data, [{ op: 'move', task: 't1', list: 'Archive' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'LIST_NOT_FOUND' });
    expect(out.data).toBe(data);
  });
});

describe('applyTodoOps — the lists themselves', () => {
  it('creates one, and refuses a name a list already has', () => {
    const out = run(seed(), [
      { op: 'list.create', name: 'Recettes' },
      { op: 'list.create', name: 'courses' },
    ]);
    expect(out.results[0]?.ok).toBe(true);
    expect(out.results[1]).toMatchObject({ ok: false, error: 'NAME_TAKEN' });
    expect(categoriesOf(out.data).filter(c => c.label === 'Recettes')).toHaveLength(1);
  });

  it('refuses to remove a list that still holds tasks, and says how many', () => {
    const data = seed();
    data.lists = { 'c-x': [task('t9', 'a'), task('t8', 'b')] };
    const out = run(data, [{ op: 'list.remove', list: 'Courses' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'LIST_NOT_EMPTY', count: 2, subject: 'Courses' });
    expect(out.data).toBe(data);
  });

  it('removes an empty one', () => {
    const out = run(seed(), [{ op: 'list.remove', list: 'c-x' }]);
    expect(out.results[0]?.ok).toBe(true);
    expect(categoriesOf(out.data).map(c => c.key)).toEqual(['wip', 'perso', 'other']);
    expect(out.data.lists?.['c-x']).toBeUndefined();
  });

  it('never removes one of the three originals', () => {
    const data = seed();
    const out = run(data, [{ op: 'list.remove', list: 'other' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'LIST_IS_BUILTIN' });
    expect(out.data).toBe(data);
  });

  it('renames, and gives an original back its localised default when emptied', () => {
    const named = run(seed(), [{ op: 'list.edit', list: 'wip', name: 'Boulot' }]);
    expect(catLabel(categoriesOf(named.data)[0]!, t)).toBe('Boulot');

    const cleared = run(named.data, [{ op: 'list.edit', list: 'Boulot', name: '' }]);
    expect(cleared.results[0]?.ok).toBe(true);
    expect(catLabel(categoriesOf(cleared.data)[0]!, t)).toBe('todo.tabs.wip');
  });

  it('refuses to leave a CUSTOM list nameless', () => {
    const data = seed();
    const out = run(data, [{ op: 'list.edit', list: 'c-x', name: '' }]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'NAME_EMPTY' });
    expect(out.data).toBe(data);
  });
});

describe('applyTodoOps — the batch', () => {
  it('applies in order, so a list created in the batch can receive a task', () => {
    const out = run(seed(), [
      { op: 'list.create', name: 'Sprint' },
      { op: 'move', task: 't1', list: 'Sprint' },
    ]);
    expect(appliedCount(out.results)).toBe(2);
    const sprint = categoriesOf(out.data).find(c => c.label === 'Sprint');
    expect(sprint).toBeDefined();
    expect(listOf(out.data, sprint!.key).map(x => x.id)).toEqual(['t1']);
  });

  it('one failing op does not sink the ones around it', () => {
    const out = run(seed(), [
      { op: 'remove', task: 't1' },
      { op: 'remove', task: 'ghost' },
      { op: 'remove', task: 't3' },
    ]);
    expect(out.results.map(r => r.ok)).toEqual([true, false, true]);
    expect(out.data.wip.map(x => x.id)).toEqual(['t2']);
    expect(out.data.perso).toHaveLength(0);
  });

  it('counts what it never looked at rather than cutting in silence', () => {
    const ops: TodoOp[] = Array.from({ length: MAX_TODO_OPS + 3 }, () => ({ op: 'remove', task: 'ghost' }));
    const out = run(seed(), ops);
    expect(out.results).toHaveLength(MAX_TODO_OPS);
    expect(out.truncated).toBe(3);
  });

  it('reports the lists that exist AFTER the batch', () => {
    const out = run(seed(), [{ op: 'list.create', name: 'Sprint' }]);
    expect(out.lists).toContain('Sprint');
  });

  it('an unknown op is refused, never applied as something else', () => {
    const data = seed();
    const out = run(data, [{ op: 'nuke' } as unknown as TodoOp]);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'BAD_OP' });
    expect(out.data).toBe(data);
  });
});

describe('todoSnapshot', () => {
  it('hands back the ids the ops need, with the list resolved to its name', () => {
    const view = todoSnapshot(seed(), t);
    expect(view.tasks.map(x => x.id)).toEqual(['t1', 't2', 't3']);
    expect(view.tasks[2]).toMatchObject({ list: 'todo.tabs.perso', listKey: 'perso' });
    expect(view.lists.find(l => l.key === 'wip')).toMatchObject({ open: 2, done: 0 });
  });

  it('leaves finished tasks out unless asked, and counts the archive without listing it', () => {
    const data = seed();
    data.wip[0]!.completed = true;
    data.archive = [{ task: task('old', 'gone'), cat: 'wip', at: 5 }];
    expect(todoSnapshot(data, t).tasks.map(x => x.id)).toEqual(['t2', 't3']);
    expect(todoSnapshot(data, t, { includeDone: true }).tasks).toHaveLength(3);
    expect(todoSnapshot(data, t).archived).toBe(1);
  });

  it('a named list that resolves to nothing returns NO tasks — never every list', () => {
    const view = todoSnapshot(seed(), t, { list: 'Nowhere' });
    expect(view.tasks).toHaveLength(0);
    expect(view.total).toBe(0);
    expect(view.lists).toHaveLength(4);
  });

  it('says how many matches it cut', () => {
    const view = todoSnapshot(seed(), t, { limit: 1 });
    expect(view.tasks).toHaveLength(1);
    expect(view.total).toBe(3);
    expect(view.truncated).toBe(2);
  });
});

/**
 * The list an op touched, as an ADDRESS. It is what lets a change notice send
 * the human to the tab where the task actually is — field report 2026-09-11,
 * "Open the backlog" landing on whatever tab was open.
 *
 * 🚨 Distinct from `list`, which is a LABEL for a sentence an agent reads
 * back: a label is localised and renameable, a key is what a tab is found by.
 */
describe('todoOps — the list each op names', () => {
  it('edit and complete name the list the task lives in', () => {
    const data = seed();
    const id = listOf(data, 'wip')[0]!.id;
    expect(applyTodoOps(data, [{ op: 'edit', task: id, text: 'Autre texte' }], t).results[0]?.listKey).toBe('wip');
    expect(applyTodoOps(data, [{ op: 'complete', task: id, done: true }], t).results[0]?.listKey).toBe('wip');
  });

  it('move names where it LANDED, not where it came from', () => {
    const data = seed();
    const id = listOf(data, 'wip')[0]!.id;
    const out = applyTodoOps(data, [{ op: 'move', task: id, list: 'perso' }], t);
    expect(out.results[0]?.ok).toBe(true);
    expect(out.results[0]?.listKey).toBe('perso');
  });

  it('remove names the list it was taken out of — still somewhere to look', () => {
    const data = seed();
    const id = listOf(data, 'wip')[0]!.id;
    expect(applyTodoOps(data, [{ op: 'remove', task: id }], t).results[0]?.listKey).toBe('wip');
  });

  it('a FAILED op names nowhere', () => {
    // 🎭 There is no list to go to, and a key here would send someone looking
    // for a change that never happened.
    const out = applyTodoOps(seed(), [{ op: 'complete', task: 'nope', done: true }], t);
    expect(out.results[0]?.ok).toBe(false);
    expect(out.results[0]?.listKey).toBeUndefined();
  });
});
