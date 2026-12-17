// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The rules of the human's actions in doc 170, through the real store and the
 * file it writes: who a hand-typed task is from, that a note is never ticked,
 * that a gesture on a task waiting in « À trier » takes it out, and that the
 * archive keeps no triage flag.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { addTask, dropTask, setPin, toggleComplete, updateTaskFields } from './todoActions';
import { loadTodos, resetTodoStore } from './todoStore';
import { emptyTodoData, type Task, type TodoData } from './todoShared';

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

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
});

describe('todoActions — doc 170', () => {
  it('a task typed in the widget is recorded as the human\'s', async () => {
    await seed([]);
    await addTask('wip', { text: 'Typed by hand' });
    expect(written().wip[0]).toMatchObject({ text: 'Typed by hand', origin: { by: 'human' } });
    expect(written().wip[0]?.triage).toBeUndefined();
  });

  it('a note is never ticked: nothing is written', async () => {
    await seed([task('n', 'A rule', { kind: 'note' })]);
    await toggleComplete('n', { celebrate: false });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('the editor turning a finished task into a note unticks it and drops its date', async () => {
    await seed([task('a', 'Done thing', { completed: true, completedAt: 5 })]);
    await updateTaskFields('a', {
      text: 'Done thing', description: '', color: '', group: '', status: null, priority: null, dueAt: null, note: true,
    });
    const a = written().wip[0]!;
    expect(a).toMatchObject({ kind: 'note', completed: false });
    expect(a.completedAt).toBeUndefined();
  });

  it('putting a task waiting in triage on the board is looking at it', async () => {
    await seed([task('a', 'Agent filed', { triage: true })]);
    await setPin('a', { x: 1, y: 2, scale: 1, rot: 0, locked: false });
    expect(written().wip[0]?.triage).toBeUndefined();
  });

  it('dropping a task waiting in triage archives it without the flag', async () => {
    await seed([task('a', 'Agent filed', { triage: true })]);
    await dropTask('a');
    const entry = written().archive?.[0];
    expect(entry).toMatchObject({ reason: 'dropped', task: { id: 'a' } });
    expect(entry?.task.triage).toBeUndefined();
  });
});
