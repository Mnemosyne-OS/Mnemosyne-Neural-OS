// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoStage.test.ts — "stage clear" is decided from the file before the write,
 * recorded in the same write, and carried by the cheer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { stageClearAfter, recordClear, STAGE_MIN_TASKS } from './todoStage';
import { emptyTodoData, emptyStats, type TodoData } from './todoShared';
import { toggleComplete } from './todoActions';
import { resetTodoStore, loadTodos, readTodos } from './todoStore';
import { readPendingCheer, resetCheerHistory } from './todoCheer';

function seeded(): TodoData {
  const data = emptyTodoData();
  data.wip = [
    { id: 'a', text: 'A', completed: true },
    { id: 'b', text: 'B', completed: false },
    { id: 'c', text: 'C', completed: false },
  ];
  data.perso = [{ id: 'solo', text: 'Solo', completed: false }];
  return data;
}

describe('stageClearAfter', () => {
  it('is a clear only when the ticked task is the last open one', () => {
    const data = seeded();
    expect(stageClearAfter(data, 'wip', 'b')).toEqual({ cleared: false, total: 3 });
    data.wip[1]!.completed = true;
    expect(stageClearAfter(data, 'wip', 'c')).toEqual({ cleared: true, total: 3 });
  });

  it('never clears a list of one, nor a task that is already done', () => {
    const data = seeded();
    expect(STAGE_MIN_TASKS).toBe(2);
    expect(stageClearAfter(data, 'perso', 'solo').cleared).toBe(false);
    expect(stageClearAfter(data, 'wip', 'a').cleared).toBe(false);
    expect(stageClearAfter(data, 'wip', 'ghost').cleared).toBe(false);
  });
});

describe('recordClear', () => {
  it('counts from an absent field, never from a fabricated zero on disk', () => {
    expect(recordClear(emptyStats()).cleared).toBe(1);
    expect(recordClear({ ...emptyStats(), cleared: 4 }).cleared).toBe(5);
    expect(emptyStats()).not.toHaveProperty('cleared');
  });
});

describe('toggleComplete — the stage travels with the write and the cheer', () => {
  beforeEach(async () => {
    resetTodoStore();
    resetCheerHistory();
    vi.clearAllMocks();
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
    vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(seeded()) } as never);
    vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
    await loadTodos();
  });

  it('a tick that leaves the list open is an ordinary cheer and no cleared count', async () => {
    await toggleComplete('b');
    expect(readPendingCheer()?.stage).toBeUndefined();
    expect(readTodos().stats?.cleared).toBeUndefined();
  });

  it('the last tick clears the stage: the cheer names the list, the file counts it, in ONE write', async () => {
    await toggleComplete('b');
    vi.mocked(window.mnemo.dialog.writeFile).mockClear();
    await toggleComplete('c');
    const cheer = readPendingCheer();
    expect(cheer?.stage).toEqual({ listKey: 'wip', color: 'var(--accent)', count: 3 });
    expect(cheer?.kind).toBe('fireworks');
    expect(readTodos().stats?.cleared).toBe(1);
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledTimes(1);
    const written = JSON.parse(vi.mocked(window.mnemo.dialog.writeFile).mock.calls[0]![1] as string);
    expect(written.stats.cleared).toBe(1);
  });

  it('a list of one task is finished, not cleared', async () => {
    await toggleComplete('solo');
    expect(readPendingCheer()?.stage).toBeUndefined();
    expect(readTodos().stats?.cleared).toBeUndefined();
  });
});

describe('notes are not stages (doc 170)', () => {
  it('a note neither makes a list long enough to clear nor holds it open', () => {
    const one = emptyTodoData();
    one.wip = [{ id: 'a', text: 'A', completed: false }, { id: 'n', text: 'N', completed: false, kind: 'note' }];
    expect(stageClearAfter(one, 'wip', 'a')).toEqual({ cleared: false, total: 1 });
    const two = emptyTodoData();
    two.wip = [
      { id: 'a', text: 'A', completed: true },
      { id: 'b', text: 'B', completed: false },
      { id: 'n', text: 'N', completed: false, kind: 'note' },
    ];
    expect(stageClearAfter(two, 'wip', 'b')).toEqual({ cleared: true, total: 2 });
  });
});
