// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoLists.test.ts — the lists a person makes, the archive, and what happens
 * to a pinned card when its task is finished.
 *
 * The three things under test all have the same failure mode: something the
 * user made quietly disappearing. So the cases are written around what must
 * NEVER happen — tasks stranded under a list nobody renders, a list deleted
 * with tasks inside it, a "tidy up" that was a delete, a card taken off the
 * board by a preference nobody set.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeCategories, normalizeTodoData, categoriesOf, catKeys, listOf,
  withList, allTasks, catLabel, isBuiltinKey, DEFAULT_CAT_COLORS,
  type TodoData,
} from './todoShared';
import { loadTodos, readTodos, resetTodoStore } from './todoStore';
import {
  addCategory, editCategory, deleteCategory, reorderCategory,
  archiveCompleted, archiveTask, restoreArchived, deleteArchived, clearArchive,
  moveTask, moveTaskNear, moveCategoryNear, toggleComplete, addTask, findTask,
  setPin, unpinCompleted, countCompletedPins, patchPin, deleteTask,
} from './todoActions';
import {
  readPinOnDone, writePinOnDone, readPinOffers, resetPinOffers,
} from './todoPinOffer';

const NOW = Date.parse('2026-08-31T09:00:00');

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

function file(data: unknown): { success: true; content: string } {
  return { success: true, content: JSON.stringify(data) };
}

/** A raw file as it sits on disk, before any reader has touched it. */
function onDisk(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    wip: [{ id: 'a', text: 'ship it', completed: false }],
    perso: [],
    other: [],
    ...over,
  };
}

// ── The readers ──────────────────────────────────────────────────────────────

describe('normalizeCategories', () => {
  it('a file with no strip still has the three original lists', () => {
    const cats = normalizeCategories(undefined, []);
    expect(cats.map(c => c.key)).toEqual(['wip', 'perso', 'other']);
    expect(cats[0]?.color).toBe(DEFAULT_CAT_COLORS.wip);
  });

  it('keeps the order the file gives, and the names the person chose', () => {
    const cats = normalizeCategories(
      [{ key: 'other', label: 'Someday', color: '#ff9900' }, { key: 'wip' }],
      [],
    );
    expect(cats.map(c => c.key)).toEqual(['other', 'wip', 'perso']);
    expect(cats[0]?.label).toBe('Someday');
  });

  it('🚨 a list that HOLDS TASKS is never left out of the strip', () => {
    // Otherwise those tasks are in the file, rewritten on every save, and
    // unreachable from every surface.
    const cats = normalizeCategories([], ['c-courses']);
    expect(cats.map(c => c.key)).toContain('c-courses');
  });

  it('drops entries with no key, and the second of a duplicate', () => {
    const cats = normalizeCategories(
      [{ color: '#fff' }, { key: 'c-1', label: 'One' }, { key: 'c-1', label: 'Again' }],
      [],
    );
    expect(cats.filter(c => c.key === 'c-1')).toHaveLength(1);
    expect(cats.find(c => c.key === 'c-1')?.label).toBe('One');
  });
});

describe('normalizeTodoData with lists of one\'s own', () => {
  it('reads the custom lists and their tasks', () => {
    const data = normalizeTodoData(onDisk({
      lists: { 'c-1': [{ id: 'x', text: 'buy milk', completed: false }] },
      cats: [{ key: 'wip' }, { key: 'perso' }, { key: 'other' }, { key: 'c-1', label: 'Courses', color: '#ff9900' }],
    }), NOW);
    expect(listOf(data!, 'c-1')).toHaveLength(1);
    expect(allTasks(data!).map(r => r.task.id)).toEqual(['a', 'x']);
  });

  it('🚨 an original stored under `lists` too hands its tasks to the field that is rendered', () => {
    const data = normalizeTodoData(onDisk({
      lists: { wip: [{ id: 'b', text: 'second', completed: false }] },
    }), NOW);
    expect(data!.wip.map(t => t.id)).toEqual(['a', 'b']);
    expect(data!.lists?.wip).toBeUndefined();
  });

  it('reads the archive, and keeps a missing date ABSENT', () => {
    const data = normalizeTodoData(onDisk({
      archive: [
        { task: { id: 'z', text: 'old', completed: true }, cat: 'wip', at: 5 },
        { task: { id: 'y', text: 'older', completed: true }, cat: 'gone' },
        { task: { id: 'no-text' }, cat: 'wip' },
        'not an entry',
      ],
    }), NOW);
    expect(data!.archive).toHaveLength(2);
    expect(data!.archive?.[0]?.at).toBe(5);
    // 🎭 A date nobody wrote is absent, never today.
    expect(data!.archive?.[1]?.at).toBeUndefined();
  });
});

describe('listOf / withList', () => {
  const data: TodoData = {
    wip: [], perso: [], other: [],
    lists: { 'c-1': [{ id: 'x', text: 'X', completed: false }] },
    cats: [{ key: 'wip', color: '#1' }, { key: 'c-1', label: 'Mine', color: '#2' }],
  };

  it('reaches both storages through one pair of accessors', () => {
    expect(listOf(data, 'wip')).toBe(data.wip);
    expect(listOf(data, 'c-1')).toHaveLength(1);
    expect(listOf(data, 'nowhere')).toHaveLength(0);
  });

  it('replacing one list leaves the others identical', () => {
    const next = withList(data, 'c-1', []);
    expect(next.wip).toBe(data.wip);
    expect(listOf(next, 'c-1')).toHaveLength(0);
  });

  it('names an original by its locale key and a custom list by its label', () => {
    const t = (key: string) => (key === 'todo.tabs.wip' ? 'WIP' : key);
    expect(catLabel({ key: 'wip', color: '' }, t)).toBe('WIP');
    expect(catLabel({ key: 'c-1', label: 'Mine', color: '' }, t)).toBe('Mine');
    expect(isBuiltinKey('c-1')).toBe(false);
  });
});

// ── The actions ──────────────────────────────────────────────────────────────

describe('the lists and the archive, through the store', () => {
  beforeEach(async () => {
    resetTodoStore();
    resetPinOffers();
    window.localStorage.clear();
    vi.clearAllMocks();
    mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
    mnemo().dialog.readFile.mockResolvedValue(file(onDisk()));
    mnemo().dialog.writeFile.mockResolvedValue({ success: true });
    await loadTodos();
  });

  afterEach(() => { resetTodoStore(); resetPinOffers(); });

  it('adds a list, renames it, and moves a task into it', async () => {
    await addCategory('Courses', '#ff9900');
    const key = catKeys(readTodos()).find(k => !isBuiltinKey(k));
    expect(key).toBeTruthy();
    expect(categoriesOf(readTodos()).find(c => c.key === key)?.label).toBe('Courses');

    await editCategory(key!, { label: 'Groceries' });
    expect(categoriesOf(readTodos()).find(c => c.key === key)?.label).toBe('Groceries');

    await moveTask('a', key!);
    expect(readTodos().wip).toHaveLength(0);
    expect(listOf(readTodos(), key!)).toHaveLength(1);
    // The id survives the move: its card and its reminder point at it.
    expect(findTask(readTodos(), 'a')?.tab).toBe(key);
  });

  it('a blank name gives an original its localised default back, and is refused on a custom list', async () => {
    await editCategory('wip', { label: 'Boulot' });
    expect(categoriesOf(readTodos()).find(c => c.key === 'wip')?.label).toBe('Boulot');
    await editCategory('wip', { label: '   ' });
    expect(categoriesOf(readTodos()).find(c => c.key === 'wip')?.label).toBeUndefined();

    await addCategory('Courses');
    const key = catKeys(readTodos()).find(k => !isBuiltinKey(k))!;
    await editCategory(key, { label: '' });
    // A tab with no name would show its own key.
    expect(categoriesOf(readTodos()).find(c => c.key === key)?.label).toBe('Courses');
  });

  it('🚨 refuses to delete a list that holds tasks, and says which refusal it is', async () => {
    expect(await deleteCategory('wip')).toBe('builtin');

    await addCategory('Courses');
    const key = catKeys(readTodos()).find(k => !isBuiltinKey(k))!;
    await addTask(key, { text: 'buy milk' });
    expect(await deleteCategory(key)).toBe('notEmpty');
    expect(catKeys(readTodos())).toContain(key);

    await moveTask(listOf(readTodos(), key)[0]!.id, 'wip');
    expect(await deleteCategory(key)).toBe('ok');
    expect(catKeys(readTodos())).not.toContain(key);
    expect(readTodos().wip).toHaveLength(2);
  });

  it('drops a task in the gap next to another one, above and below', async () => {
    await addTask('wip', { text: 'second' });
    await addTask('wip', { text: 'third' });
    const ids = () => readTodos().wip.map(x => x.text);
    expect(ids()).toEqual(['ship it', 'second', 'third']);

    const third = readTodos().wip[2]!.id;
    await moveTaskNear(third, 'a', true);
    expect(ids()).toEqual(['third', 'ship it', 'second']);

    await moveTaskNear(third, 'a', false);
    expect(ids()).toEqual(['ship it', 'third', 'second']);
  });

  it('🚨 the drop is expressed against a NEIGHBOUR, so a filtered list still lands right', async () => {
    // "Hide done" shows rows 1 and 3 of a list of three. An index counted from
    // what is on screen would put the task somewhere else entirely; the row the
    // pointer was over is the one thing both views agree on.
    await addTask('wip', { text: 'done one' });
    await addTask('wip', { text: 'last' });
    const doneId = readTodos().wip[1]!.id;
    await toggleComplete(doneId, { celebrate: false });
    const last = readTodos().wip[2]!.id;

    await moveTaskNear(last, 'a', false);
    expect(readTodos().wip.map(x => x.text)).toEqual(['ship it', 'last', 'done one']);
  });

  it('writes nothing when the drop changes no order', async () => {
    await addTask('wip', { text: 'second' });
    const second = readTodos().wip[1]!.id;
    // Dropped back into its own gap, from either side.
    expect(await moveTaskNear(second, 'a', false)).toBe(false);
    expect(await moveTaskNear('a', second, true)).toBe(false);
    expect(await moveTaskNear('a', 'a', true)).toBe(false);
    expect(await moveTaskNear('a', 'ghost', true)).toBe(false);
  });

  it('drops a list in the gap next to another one', async () => {
    await moveCategoryNear('other', 'wip', true);
    expect(catKeys(readTodos())).toEqual(['other', 'wip', 'perso']);
    await moveCategoryNear('other', 'perso', false);
    expect(catKeys(readTodos())).toEqual(['wip', 'perso', 'other']);
    expect(await moveCategoryNear('wip', 'wip', true)).toBe(false);
    expect(await moveCategoryNear('wip', 'ghost', true)).toBe(false);
  });

  it('reorders the strip', async () => {
    await reorderCategory('other', -1);
    expect(catKeys(readTodos())).toEqual(['wip', 'other', 'perso']);
    // Nothing to move past: nothing written.
    expect(await reorderCategory('wip', -1)).toBe(false);
  });

  it('archiving is not deleting: it moves the finished ones and they come back', async () => {
    await addTask('wip', { text: 'done thing' });
    const doneId = readTodos().wip[1]!.id;
    await toggleComplete(doneId, { celebrate: false });

    expect(await archiveCompleted('wip')).toBe(true);
    expect(readTodos().wip.map(t => t.id)).toEqual(['a']);
    expect(readTodos().archive?.[0]?.task.id).toBe(doneId);
    expect(readTodos().archive?.[0]?.cat).toBe('wip');

    // Nothing finished left: nothing written, and the caller can say so.
    expect(await archiveCompleted('wip')).toBe(false);

    await restoreArchived(doneId);
    expect(readTodos().wip).toHaveLength(2);
    expect(readTodos().archive).toHaveLength(0);
  });

  it('restores into the first list when the one it came from is gone', async () => {
    await addCategory('Courses');
    const key = catKeys(readTodos()).find(k => !isBuiltinKey(k))!;
    await addTask(key, { text: 'buy milk' });
    const id = listOf(readTodos(), key)[0]!.id;
    await archiveTask(id);
    expect(await deleteCategory(key)).toBe('ok');

    await restoreArchived(id);
    expect(readTodos().wip.map(t => t.id)).toContain(id);
  });

  it('a pinned task loses its CARD when it is archived, and nothing else', async () => {
    await addTask('wip', { text: 'pinned one' });
    const id = readTodos().wip[1]!.id;
    // Pinned FIRST, and proven pinned: a test that archives a task that never
    // had a card cannot tell a stripped pin from one that was never there.
    await setPin(id, { x: 5, y: 6, scale: 1, rot: 0, locked: false });
    expect(readTodos().wip[1]?.pin).toBeTruthy();
    await archiveTask(id);
    const entry = readTodos().archive?.[0];
    expect(entry?.task.pin).toBeUndefined();
    expect(entry?.task.text).toBe('pinned one');
  });

  it('🚨 a FROZEN card refuses geometry, and accepts its own unfreeze', async () => {
    await setPin('a', { x: 1, y: 2, scale: 1, rot: 0, locked: true });
    // Drag, scale and tilt all bounce off a locked card: nothing is written.
    expect(await patchPin('a', { x: 99, y: 99 })).toBe(false);
    expect(await patchPin('a', { scale: 3, rot: 45 })).toBe(false);
    expect(readTodos().wip[0]?.pin).toEqual({ x: 1, y: 2, scale: 1, rot: 0, locked: true });
    // The unfreeze itself goes through, and then the card moves again.
    expect(await patchPin('a', { locked: false })).toBe(true);
    expect(await patchPin('a', { x: 99 })).toBe(true);
    expect(readTodos().wip[0]?.pin?.x).toBe(99);
  });

  it('🚨 deleting a task drops the card question still standing about it', async () => {
    // The question "that one is done, keep its card?" about a task that no
    // longer exists would be answered against nothing.
    await setPin('a', { x: 1, y: 2, scale: 1, rot: 0, locked: false });
    writePinOnDone('ask');
    await toggleComplete('a', { celebrate: false });
    expect(readPinOffers().map(o => o.taskId)).toEqual(['a']);

    await deleteTask('a');
    expect(readTodos().wip).toHaveLength(0);
    expect(readPinOffers()).toHaveLength(0);
  });

  it('🚨 un-checking a task never takes the tally back', async () => {
    await toggleComplete('a', { celebrate: false });
    expect(readTodos().stats?.completed).toBe(1);
    await toggleComplete('a', { celebrate: false });
    expect(readTodos().wip[0]?.completed).toBe(false);
    // History does not run backwards because a task was reopened — and the
    // reopening does not count as a second completion either.
    expect(readTodos().stats?.completed).toBe(1);
  });

  it('🚨 sweeps the cards of tasks that are ALREADY done, and only those', async () => {
    // FIELD 2026-08-31: "remove the card quand elle est faite ne fonctionne
    // pas" — the standing choice only ever spoke about the NEXT completion, so
    // a board already full of finished cards did not change when it was set.
    await addTask('wip', { text: 'still open' });
    const openId = readTodos().wip[1]!.id;
    await setPin('a', { x: 1, y: 2, scale: 1, rot: 0, locked: false });
    await setPin(openId, { x: 3, y: 4, scale: 1, rot: 0, locked: false });
    writePinOnDone('never');
    await toggleComplete('a', { celebrate: false });
    expect(countCompletedPins(readTodos())).toBe(1);

    expect(await unpinCompleted()).toBe(true);
    expect(readTodos().wip[0]?.pin).toBeFalsy();
    // The task itself is untouched, and the open one keeps its card.
    expect(readTodos().wip[0]?.text).toBe('ship it');
    expect(readTodos().wip[1]?.pin).toBeTruthy();
    // Nothing left to sweep: nothing written.
    expect(await unpinCompleted()).toBe(false);
    expect(countCompletedPins(readTodos())).toBe(0);
  });

  it('emptying the history is the one thing that deletes, and only what is in it', async () => {
    await archiveTask('a');
    expect(readTodos().archive).toHaveLength(1);
    await deleteArchived('a');
    expect(readTodos().archive).toHaveLength(0);

    await addTask('wip', { text: 'again' });
    await archiveTask(readTodos().wip[0]!.id);
    await clearArchive();
    expect(readTodos().archive).toHaveLength(0);
    // Nothing to clear: no write.
    expect(await clearArchive()).toBe(false);
  });
});

// ── The card of a finished task ──────────────────────────────────────────────

describe('what happens to a pinned card when the task is done', () => {
  const PIN = { x: 10, y: 20, scale: 1, rot: 0, locked: false };

  beforeEach(async () => {
    resetTodoStore();
    resetPinOffers();
    window.localStorage.clear();
    vi.clearAllMocks();
    mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
    mnemo().dialog.readFile.mockResolvedValue(file(onDisk({
      wip: [{ id: 'a', text: 'ship it', completed: false, pin: PIN }],
    })));
    mnemo().dialog.writeFile.mockResolvedValue({ success: true });
    await loadTodos();
  });

  afterEach(() => { resetTodoStore(); resetPinOffers(); });

  it('asks by default, and takes nothing off the board on its own', async () => {
    expect(readPinOnDone()).toBe('ask');
    await toggleComplete('a', { celebrate: false });
    expect(readTodos().wip[0]?.pin).toEqual(PIN);
    expect(readPinOffers()).toHaveLength(1);
    expect(readPinOffers()[0]?.taskId).toBe('a');
  });

  it('removes the card without asking once the person said always', async () => {
    writePinOnDone('always');
    await toggleComplete('a', { celebrate: false });
    expect(readTodos().wip[0]?.pin).toBeFalsy();
    expect(readPinOffers()).toHaveLength(0);
  });

  it('never asks again, and keeps the card, when the person said never', async () => {
    writePinOnDone('never');
    await toggleComplete('a', { celebrate: false });
    expect(readTodos().wip[0]?.pin).toEqual(PIN);
    expect(readPinOffers()).toHaveLength(0);
  });

  it('🚨 reopening the task takes the question back: there is nothing to tidy away', async () => {
    await toggleComplete('a', { celebrate: false });
    expect(readPinOffers()).toHaveLength(1);
    await toggleComplete('a', { celebrate: false });
    expect(readPinOffers()).toHaveLength(0);
  });

  it('asks nothing about a task that was never on the board', async () => {
    await addTask('wip', { text: 'no card' });
    const id = readTodos().wip[1]!.id;
    await toggleComplete(id, { celebrate: false });
    expect(readPinOffers()).toHaveLength(0);
  });

  it('an unreadable stored preference is read as "ask", never as an action', () => {
    window.localStorage.setItem('mnemo_todo_pin_on_done', 'delete-everything');
    expect(readPinOnDone()).toBe('ask');
  });
});
