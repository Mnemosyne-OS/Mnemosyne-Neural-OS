// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 221 §3, through the real store and the file it writes: every door that
 * raises the open count meets the cap, the refusal is announced, and the doors
 * that correct a gesture (untick) are let through.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  addTask, addTaskChecked, duplicateTask, onCapRefused, restoreArchived, setCapRules, toggleComplete,
} from './todoActions';
import { loadTodos, readTodos, resetTodoStore } from './todoStore';
import { emptyTodoData, type Task, type TodoData } from './todoShared';

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, text: id, completed: false, createdAt: 1, ...extra });

async function seed(data: TodoData) {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
  await loadTodos();
  vi.mocked(window.mnemo.dialog.writeFile).mockClear();
}

function full(n: number, cap = { on: true, max: 3, grace: 1, unlockAt: 0 }): TodoData {
  return { ...emptyTodoData(), wip: Array.from({ length: n }, (_, i) => task(`t${i}`)), assist: { cap } };
}

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
});

describe('cap doors (doc 221)', () => {
  it('addTask in grace goes in and writes the lock when it reaches the ceiling', async () => {
    await seed(full(3));
    expect(await addTask('wip', { text: 'last one' })).toBe(true);
    expect(readTodos().assist?.cap?.locked).toBe(true);
  });

  it('addTask past the ceiling writes nothing, says cap, and is announced', async () => {
    await seed(full(4));
    const heard = vi.fn();
    const off = onCapRefused(heard);
    expect(await addTaskChecked('wip', { text: 'one more' })).toBe('cap');
    off();
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ phase: 'locked', open: 4 }));
  });

  it('a note still goes in at the ceiling: it is not work', async () => {
    await seed(full(4));
    expect(await addTaskChecked('wip', { text: 'a rule', kind: 'note' })).toBe('ok');
  });

  it('zero-count adds keep the lock: a note, a duplicated note, a done task restored', async () => {
    // Locked with 2 open: under the ceiling (4), above unlockAt (0).
    const data = full(2, { on: true, max: 3, grace: 1, unlockAt: 0 });
    data.assist = { cap: { on: true, max: 3, grace: 1, unlockAt: 0, locked: true } };
    data.wip.push(task('n', { kind: 'note' }));
    data.archive = [{ task: task('done', { completed: true }), cat: 'wip', at: 1 }];
    await seed(data);
    expect(await addTaskChecked('wip', { text: 'a rule', kind: 'note' })).toBe('ok');
    expect(readTodos().assist?.cap?.locked).toBe(true);
    expect(await duplicateTask('n')).toBe(true);
    expect(readTodos().assist?.cap?.locked).toBe(true);
    expect(await restoreArchived('done')).toBe(true);
    expect(readTodos().assist?.cap?.locked).toBe(true);
    expect(await addTaskChecked('wip', { text: 'work' })).toBe('cap');
  });

  it('duplicate is gated', async () => {
    await seed(full(4));
    expect(await duplicateTask('t0')).toBe(false);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('restoring an unfinished task is gated, a finished one is not', async () => {
    const data = full(4);
    data.archive = [
      { task: task('open'), cat: 'wip', at: 1, reason: 'dropped' },
      { task: task('done', { completed: true }), cat: 'wip', at: 1 },
    ];
    await seed(data);
    expect(await restoreArchived('open')).toBe(false);
    expect(await restoreArchived('done')).toBe(true);
  });

  it('unticking is never refused', async () => {
    const data = full(4);
    data.wip.push(task('d', { completed: true }));
    await seed(data);
    await toggleComplete('d', { celebrate: false });
    expect(readTodos().wip.find(x => x.id === 'd')?.completed).toBe(false);
  });

  it('switching the cap on over the ceiling locks at once', async () => {
    await seed({ ...emptyTodoData(), wip: Array.from({ length: 6 }, (_, i) => task(`t${i}`)) });
    await setCapRules({ on: true, max: 3, grace: 1, unlockAt: 0 });
    expect(readTodos().assist?.cap).toMatchObject({ on: true, locked: true });
  });
});
