// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Taking back a tick (field report 2026-10-23: two tasks ticked by mistake,
 * then archived while looking for the way back). Through the real store and
 * the file it writes: undo puts the task back exactly where and how it was,
 * the confirmation waits for its answer, and a « don't ask again » only sticks
 * on YES.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { toggleComplete, archiveCompleted, archiveTask } from './todoActions';
import { loadTodos, resetTodoStore } from './todoStore';
import { emptyTodoData, type Task, type TodoData } from './todoShared';
import { undoLast, peekUndo, resetUndo, pushUndo, UNDO_MAX_AGE_MS } from './todoUndo';
import {
  useDoneQuestionHost, answerDone, readDoneQuestion, readConfirmDone, resetConfirmDone, writeConfirmDone,
} from './todoUndo';

function onDisk(data: TodoData) {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) } as never);
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

function written(): TodoData {
  const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
  return JSON.parse(calls[calls.length - 1]![1] as string) as TodoData;
}

const task = (id: string, text: string, extra: Partial<Task> = {}): Task => ({ id, text, completed: false, createdAt: 1, ...extra });

async function seed(wip: Task[]) {
  const data = emptyTodoData();
  data.wip = wip;
  onDisk(data);
  await loadTodos();
  vi.mocked(window.mnemo.dialog.writeFile).mockClear();
}

const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  resetTodoStore();
  resetUndo();
  resetConfirmDone();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('todoUndo', () => {
  it('a tick is taken back: the task is open again, at its place, without a completion date', async () => {
    await seed([task('a', 'A'), task('b', 'B'), task('c', 'C')]);
    await toggleComplete('b', { celebrate: false });
    expect(written().wip.find(t => t.id === 'b')?.completed).toBe(true);
    expect(await undoLast()).toBe(true);
    const wip = written().wip;
    expect(wip.map(t => t.id)).toEqual(['a', 'b', 'c']);
    expect(wip[1]?.completed).toBe(false);
    expect(wip[1]?.completedAt).toBeUndefined();
    expect(peekUndo()).toBeNull();
  });

  it('tick then « archive the done ones »: two undos bring it back open, archive empty', async () => {
    await seed([task('a', 'A'), task('b', 'B')]);
    await toggleComplete('a', { celebrate: false });
    await archiveCompleted('wip');
    expect(written().archive?.map(e => e.task.id)).toEqual(['a']);
    await undoLast();
    let data = written();
    expect(data.archive ?? []).toEqual([]);
    expect(data.wip.map(t => [t.id, t.completed])).toEqual([['a', true], ['b', false]]);
    await undoLast();
    data = written();
    expect(data.wip.map(t => [t.id, t.completed])).toEqual([['a', false], ['b', false]]);
  });

  it('archiving one task is taken back to its index', async () => {
    await seed([task('a', 'A'), task('b', 'B'), task('c', 'C')]);
    await archiveTask('b');
    expect(written().wip.map(t => t.id)).toEqual(['a', 'c']);
    await undoLast();
    expect(written().wip.map(t => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('an entry older than the age limit is out of reach', () => {
    pushUndo('complete', [{ taskId: 'x', tab: 'wip', index: 0, prev: task('x', 'X') }], 1_000);
    expect(peekUndo(1_000 + UNDO_MAX_AGE_MS)).not.toBeNull();
    expect(peekUndo(1_001 + UNDO_MAX_AGE_MS)).toBeNull();
  });
});

describe('todoConfirmDone', () => {
  it('with no dialog host, a tick goes straight through (never waits on nothing)', async () => {
    await seed([task('a', 'A')]);
    await toggleComplete('a', { celebrate: false });
    expect(written().wip[0]?.completed).toBe(true);
  });

  it('with a host, the tick waits; NO writes nothing and never stores « don\'t ask »', async () => {
    await seed([task('a', 'A')]);
    renderHook(() => useDoneQuestionHost());
    const pending = toggleComplete('a', { celebrate: false });
    await flush();
    const q = readDoneQuestion();
    expect(q?.taskId).toBe('a');
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    act(() => answerDone(q!.id, false, true));
    await pending;
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(readConfirmDone()).toBe(true);
    expect(peekUndo()).toBeNull();
  });

  it('YES with the box ticks the task and stops asking', async () => {
    await seed([task('a', 'A'), task('b', 'B')]);
    renderHook(() => useDoneQuestionHost());
    const pending = toggleComplete('a', { celebrate: false });
    await flush();
    act(() => answerDone(readDoneQuestion()!.id, true, true));
    await pending;
    expect(written().wip[0]?.completed).toBe(true);
    expect(readConfirmDone()).toBe(false);
    // Asked no more: the next tick lands without a question.
    await toggleComplete('b', { celebrate: false });
    expect(written().wip[1]?.completed).toBe(true);
    writeConfirmDone(true);
    expect(readConfirmDone()).toBe(true);
  });

  it('a voice / agent tick (confirm: false) never opens the question', async () => {
    await seed([task('a', 'A')]);
    renderHook(() => useDoneQuestionHost());
    await toggleComplete('a', { celebrate: false, confirm: false });
    expect(readDoneQuestion()).toBeNull();
    expect(written().wip[0]?.completed).toBe(true);
  });

  it('un-ticking never asks', async () => {
    await seed([task('a', 'A', { completed: true, completedAt: 5 })]);
    renderHook(() => useDoneQuestionHost());
    await toggleComplete('a', { celebrate: false });
    expect(readDoneQuestion()).toBeNull();
    expect(written().wip[0]?.completed).toBe(false);
  });
});
