// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * todoOverviewModel.test.ts — the overview's arithmetic (doc 170 §10): what a
 * tile says comes next, what it counts, and which projects fold away.
 */
import { describe, it, expect } from 'vitest';
import {
  overviewModel, overviewTile, nextReason, isFinishedProject, splitWidths, NEXT_PER_TILE,
} from './todoOverviewModel';
import { emptyTodoData, type Task, type TodoData } from './todoShared';

const DAY = 86_400_000;
const NOW = new Date(2026, 9, 23, 12, 0, 0).getTime();

function task(id: string, extra: Partial<Task> = {}): Task {
  return { id, text: id, completed: false, createdAt: NOW - DAY, ...extra };
}

function withList(tasks: Task[], more: Partial<TodoData> = {}): TodoData {
  const data = emptyTodoData();
  data.wip = tasks;
  return { ...data, ...more };
}

describe('nextReason', () => {
  it('leaves out what nobody has said they want: triage, notes, done', () => {
    expect(nextReason(task('a', { triage: true }), NOW)).toBeNull();
    expect(nextReason(task('b', { kind: 'note' }), NOW)).toBeNull();
    expect(nextReason(task('c', { completed: true }), NOW)).toBeNull();
  });

  it('names the status of what is not for today', () => {
    expect(nextReason(task('a'), NOW)).toBe('todo');
    expect(nextReason(task('b', { status: 'waiting' }), NOW)).toBe('waiting');
    expect(nextReason(task('c', { status: 'someday' }), NOW)).toBe('someday');
  });
});

describe('overviewTile', () => {
  it('ranks late, then due, then in progress, then important, then the rest', () => {
    const data = withList([
      task('later', { status: 'someday' }),
      task('plain'),
      task('waits', { status: 'waiting' }),
      task('high', { priority: 'high' }),
      task('doing', { status: 'doing' }),
      task('due', { dueAt: NOW + 3_600_000 }),
      task('late', { dueAt: NOW - 3 * DAY }),
    ]);
    const tile = overviewTile(data, 'wip', NOW);
    expect(tile.next.map(n => n.task.id)).toEqual(['late', 'due', 'doing']);
    expect(tile.next).toHaveLength(NEXT_PER_TILE);
    // Everything else open, outside triage, is counted rather than drawn.
    expect(tile.moreOpen).toBe(4);
    expect(tile.overdue).toBe(1);
  });

  it('keeps the list order inside one rank', () => {
    const tile = overviewTile(withList([task('a'), task('b'), task('c'), task('d')]), 'wip', NOW);
    expect(tile.next.map(n => n.task.id)).toEqual(['a', 'b', 'c']);
  });

  it('splits the work by status, notes in none of it', () => {
    const tile = overviewTile(withList([
      task('a', { completed: true }),
      task('b', { status: 'doing' }),
      task('c'),
      task('d', { status: 'waiting' }),
      task('e', { status: 'someday' }),
      task('n', { kind: 'note' }),
    ]), 'wip', NOW);
    expect(tile.split).toEqual({ done: 1, doing: 1, todo: 1, waiting: 1, someday: 1 });
  });

  it('draws only the NAMED steps, in the plan\'s order', () => {
    const tile = overviewTile(withList([
      task('a', { group: 'Step 1', completed: true }),
      task('b', { group: 'Step 2' }),
      task('loose'),
      task('c', { group: 'Step 1' }),
    ]), 'wip', NOW);
    expect(tile.steps).toEqual([
      { name: 'Step 1', open: 1, done: 1 },
      { name: 'Step 2', open: 1, done: 0 },
    ]);
  });
});

describe('overviewModel', () => {
  it('counts Today the way Today does, and leaves triage out of it', () => {
    const data = withList([
      task('late', { dueAt: NOW - 2 * DAY }),
      task('doing', { status: 'doing' }),
      task('triaged-doing', { status: 'doing', triage: true }),
      task('plain'),
    ]);
    const { counts } = overviewModel(data, NOW);
    expect(counts.today).toBe(2);
    expect(counts.overdue).toBe(1);
    expect(counts.triage).toBe(1);
    expect(counts.open).toBe(4);
  });

  it('folds finished projects away, never an empty one', () => {
    const data = withList([task('a', { completed: true })]);
    data.perso = [task('b')];
    const model = overviewModel(data, NOW);
    expect(model.finished.map(t => t.key)).toEqual(['wip']);
    // perso has work, other has nothing yet: both stay in front.
    expect(model.active.map(t => t.key)).toEqual(['perso', 'other']);
  });
});

describe('isFinishedProject', () => {
  it('is work done and nothing left — not nothing at all', () => {
    const base = { key: 'wip', pct: null, notes: 0, stale: 0, triage: 0, doing: 0, lastAt: null } as const;
    expect(isFinishedProject({ ...base, open: 0, done: 2 })).toBe(true);
    expect(isFinishedProject({ ...base, open: 0, done: 0 })).toBe(false);
    expect(isFinishedProject({ ...base, open: 1, done: 2 })).toBe(false);
  });
});

describe('splitWidths', () => {
  it('has no widths over nothing, and shares sum to 100 otherwise', () => {
    expect(splitWidths({ done: 0, doing: 0, todo: 0, waiting: 0, someday: 0 })).toBeNull();
    const w = splitWidths({ done: 1, doing: 1, todo: 2, waiting: 0, someday: 0 })!;
    expect(w.done + w.doing + w.todo + w.waiting + w.someday).toBeCloseTo(100);
    expect(w.todo).toBeCloseTo(50);
  });
});

describe('progress counts the archive', () => {
  it('a done task tidied into the archive is still progress; a dropped one is not', () => {
    const data = withList([task('a'), task('b')], {
      archive: [
        { task: task('x', { completed: true }), cat: 'wip' },
        { task: task('y', { completed: true }), cat: 'wip' },
        { task: task('z'), cat: 'wip', reason: 'dropped' },
        { task: task('w', { completed: true }), cat: 'perso' },
      ],
    });
    const tile = overviewTile(data, 'wip', NOW);
    expect(tile.archivedDone).toBe(2);
    expect(tile.split.done).toBe(2);
    expect(tile.pct).toBe(50);
  });

  it('a list whose only done work went to the archive is finished, not empty', () => {
    const data = withList([], { archive: [{ task: task('x', { completed: true }), cat: 'wip' }] });
    const model = overviewModel(data, NOW);
    expect(model.finished.map(t => t.key)).toEqual(['wip']);
  });
});
