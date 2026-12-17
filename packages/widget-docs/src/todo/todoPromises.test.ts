// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPromises.test.ts — a promise on a task (doc 154 lot 2): stored, carried
 * by a plan, kept by an agent's edit, and read back for the person's sheet
 * and the morning briefing.
 */
import { describe, it, expect } from 'vitest';
import { emptyTodoData, normalizePromise, normalizeTask, withList, type Task, type TodoData } from './todoShared';
import { applyTaskPlan, cleanPlan } from './todoPlanCore';
import { applyTodoOps } from './todoOps';
import { openPromisesWith, promiseDeadline, promisesDueBefore } from './todoPromises';
import { samePerson } from './todoPeople';
import { todoSnapshot } from './todoSnapshot';

const t = (k: string) => k;
const NOW = Date.UTC(2026, 9, 14, 12);

function task(id: string, extra: Partial<Task> = {}): Task {
  return { id, text: `task ${id}`, completed: false, ...extra };
}

function dataWith(tasks: Task[]): TodoData {
  return withList(emptyTodoData(), 'wip', tasks);
}

describe('a stored promise', () => {
  it('keeps the direction, the person and the source it was written with', () => {
    expect(normalizePromise({
      direction: 'theirs',
      person: { name: '  Marie   Dupont ', email: ' Marie@Example.com ' },
      source: { recordingId: 'rec-1', at: NOW, title: 'Point devis' },
    })).toEqual({
      direction: 'theirs',
      person: { name: 'Marie Dupont', email: 'marie@example.com' },
      source: { recordingId: 'rec-1', at: NOW, title: 'Point devis' },
    });
  });

  it('is dropped WHOLE when it cannot say which way it goes', () => {
    expect(normalizePromise({ direction: 'both', person: { name: 'Marie' } })).toBeNull();
    expect(normalizePromise({ person: { name: 'Marie' } })).toBeNull();
  });

  it('leaves the person ABSENT when nobody was named, never an empty name', () => {
    expect(normalizePromise({ direction: 'mine', person: { name: '   ', email: 'not-an-email' } })).toEqual({ direction: 'mine' });
  });

  it('drops a source with no recording id instead of keeping half of it', () => {
    expect(normalizePromise({ direction: 'mine', source: { at: NOW, title: 'x' } })).toEqual({ direction: 'mine' });
  });

  it('survives a file read: normalizeTask keeps it, and drops a broken one', () => {
    const kept = normalizeTask({ id: 'a', text: 'Envoyer le devis', promise: { direction: 'mine', person: { name: 'Léa' } } }, NOW);
    expect(kept?.promise).toEqual({ direction: 'mine', person: { name: 'Léa' } });
    const broken = normalizeTask({ id: 'b', text: 'x', promise: { direction: 1 } }, NOW);
    expect(broken).not.toBeNull();
    expect(broken && 'promise' in broken).toBe(false);
  });
});

describe('a plan carries the deadline and the promise', () => {
  it('writes both on the filed task', () => {
    const out = applyTaskPlan(emptyTodoData(), {
      target: { kind: 'key', key: 'wip' },
      tasks: [{ text: 'Envoyer le devis', dueAt: NOW, promise: { direction: 'mine', person: { name: 'Léa' } } }],
    }, t, NOW);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const filed = out.data.wip[0]!;
    expect(filed.dueAt).toBe(NOW);
    expect(filed.promise).toEqual({ direction: 'mine', person: { name: 'Léa' } });
  });

  it('files NO deadline when none was given', () => {
    const { tasks } = cleanPlan([{ text: 'a', promise: { direction: 'theirs' } }]);
    expect('dueAt' in tasks[0]!).toBe(false);
    expect(cleanPlan([{ text: 'a', dueAt: Number.NaN }]).tasks[0]).toEqual({ text: 'a' });
  });

  it('refuses a promise the next boot would drop', () => {
    const bad = { direction: 'sideways' } as unknown as NonNullable<Parameters<typeof cleanPlan>[0][number]['promise']>;
    expect(cleanPlan([{ text: 'a', promise: bad }]).tasks[0]).toEqual({ text: 'a' });
  });
});

describe('an agent edit keeps the promise (lot 1: an agent write erased the attendees)', () => {
  it('rewrites the text and leaves the promise in place', () => {
    const promise = { direction: 'theirs' as const, person: { name: 'Marc' } };
    const data = dataWith([task('p1', { promise })]);
    const { data: next } = applyTodoOps(data, [{ op: 'edit', task: 'p1', text: 'Attendre le contrat' }], t);
    expect(next.wip[0]!.text).toBe('Attendre le contrat');
    expect(next.wip[0]!.promise).toEqual(promise);
  });
});

describe('reading the promises back', () => {
  const lea = { direction: 'mine' as const, person: { name: 'Léa Martin', email: 'lea@x.io' } };
  const marc = { direction: 'theirs' as const, person: { name: 'Marc' } };
  const data = dataWith([
    task('late', { dueAt: NOW - 86_400_000, promise: lea }),
    task('noDue', { promise: marc }),
    task('soon', { dueAt: NOW + 3_600_000, promise: marc }),
    task('far', { dueAt: NOW + 10 * 86_400_000, promise: lea }),
    task('done', { completed: true, dueAt: NOW, promise: lea }),
    task('plain', { dueAt: NOW }),
    task('somebody', { dueAt: NOW, promise: { direction: 'theirs' } }),
  ]);

  it('lists one person\'s OPEN promises both ways, soonest first, undated last', () => {
    expect(openPromisesWith(data, { name: 'lea martin' }).map(p => p.task.id)).toEqual(['late', 'far']);
    expect(openPromisesWith(data, { name: 'Marc' }).map(p => p.task.id)).toEqual(['soon', 'noDue']);
  });

  it('matches by email when both carry one, so a namesake is somebody else', () => {
    expect(openPromisesWith(data, { name: 'Léa Martin', email: 'other@x.io' })).toEqual([]);
    expect(samePerson({ email: 'LEA@x.io' }, { email: 'lea@x.io' })).toBe(true);
  });

  it('never gives « somebody » to a named person', () => {
    expect(openPromisesWith(data, { name: 'Marc' }).some(p => p.task.id === 'somebody')).toBe(false);
  });

  it('gives the briefing what is due before a moment, overdue included, undated never', () => {
    expect(promisesDueBefore(data, NOW + 86_400_000).map(p => p.task.id)).toEqual(['late', 'somebody', 'soon']);
  });

  it('treats the bound as exclusive', () => {
    expect(promisesDueBefore(data, NOW + 3_600_000).map(p => p.task.id)).toEqual(['late', 'somebody']);
  });
});

describe('the agent read (todoSnapshot) carries no promise (same decision as lot 1 attendees)', () => {
  it('leaves out the promise, its person and its email', () => {
    const data = dataWith([task('p1', { promise: { direction: 'mine', person: { name: 'Léa Martin', email: 'lea@x.io' } } })]);
    const json = JSON.stringify(todoSnapshot(data, t));
    expect(json).toContain('task p1');
    expect(json).not.toContain('promise');
    expect(json).not.toContain('lea@x.io');
    expect(json).not.toContain('Léa Martin');
  });
});

describe('a deadline said as a DAY', () => {
  const friday = new Date(2026, 9, 16).getTime();
  const dayPromise = { direction: 'mine' as const, allDay: true as const };

  it('is stored and read back', () => {
    expect(normalizePromise({ direction: 'mine', allDay: true })).toEqual(dayPromise);
    expect(normalizePromise({ direction: 'mine', allDay: 'yes' })).toEqual({ direction: 'mine' });
  });

  it('falls due at the END of that day: not late on the morning itself', () => {
    const data = dataWith([task('d', { dueAt: friday, promise: dayPromise })]);
    expect(promisesDueBefore(data, new Date(2026, 9, 16, 8).getTime())).toEqual([]);
    expect(promisesDueBefore(data, new Date(2026, 9, 17, 0, 0).getTime()).map(p => p.task.id)).toEqual(['d']);
    expect(promiseDeadline({ task: task('d', { dueAt: friday }), promise: dayPromise })).toBe(new Date(2026, 9, 17).getTime() - 1);
  });

  it('a timed deadline the same day stays at its hour, and sorts before the day', () => {
    const data = dataWith([
      task('day', { dueAt: friday, promise: dayPromise }),
      task('noon', { dueAt: new Date(2026, 9, 16, 12).getTime(), promise: { direction: 'mine' } }),
    ]);
    expect(promisesDueBefore(data, new Date(2026, 9, 16, 13).getTime()).map(p => p.task.id)).toEqual(['noon']);
    expect(promisesDueBefore(data, new Date(2026, 9, 18).getTime()).map(p => p.task.id)).toEqual(['noon', 'day']);
  });
});
