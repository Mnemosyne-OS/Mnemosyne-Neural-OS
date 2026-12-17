// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import {
  capState, gateAdd, withCapAfterAdd, withCapSettings, withPickSettings, pickTasks, scoreTask, countOpen,
} from './todoAssist';
import { applyTaskPlan } from './todoPlanCore';
import { emptyTodoData, normalizeTodoData, type Task, type TodoData } from './todoShared';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const t = (k: string): string => k;

function task(id: string, extra: Partial<Task> = {}): Task {
  return { id, text: id, completed: false, ...extra };
}

function withOpen(n: number, extra: Partial<TodoData> = {}): TodoData {
  const wip = Array.from({ length: n }, (_, i) => task(`t${i}`));
  return { ...emptyTodoData(), wip, ...extra };
}

function capped(n: number, cap: { max: number; grace: number; unlockAt: number; locked?: true }): TodoData {
  return withOpen(n, { assist: { cap: { on: true, ...cap } } });
}

describe('cap (doc 221 §3)', () => {
  it('is off by default and never refuses', () => {
    const d = withOpen(500);
    expect(capState(d).phase).toBe('off');
    expect(gateAdd(d, 10).ok).toBe(true);
  });

  it('counts open tasks across lists, notes and done excluded', () => {
    const d: TodoData = {
      ...emptyTodoData(),
      wip: [task('a'), task('b', { completed: true }), task('c', { kind: 'note' })],
      lists: { x: [task('d')] },
      cats: [{ key: 'wip', color: '' }, { key: 'perso', color: '' }, { key: 'other', color: '' }, { key: 'x', label: 'X', color: '' }],
    };
    expect(countOpen(d)).toBe(2);
  });

  it('free below max, grace from max, locked at max + grace', () => {
    const cap = { max: 5, grace: 2, unlockAt: 0 };
    expect(capState(capped(4, cap)).phase).toBe('free');
    expect(capState(capped(5, cap)).phase).toBe('grace');
    expect(gateAdd(capped(6, cap), 1).ok).toBe(true);
    expect(capState(capped(7, cap)).phase).toBe('locked');
    expect(gateAdd(capped(7, cap), 1).ok).toBe(false);
  });

  it('refuses a batch bigger than the room left, whole', () => {
    const r = gateAdd(capped(5, { max: 5, grace: 2, unlockAt: 0 }), 3);
    expect(r.ok).toBe(false);
    expect(r.state.room).toBe(2);
  });

  it('the add that reaches the ceiling writes the lock, and it holds after draining one', () => {
    const before = capped(6, { max: 5, grace: 2, unlockAt: 2 });
    const after = withCapAfterAdd({ ...before, wip: [...before.wip, task('new')] });
    expect(after.assist?.cap?.locked).toBe(true);
    // Drained to 4: still above unlockAt 2, still locked although under max.
    const drained = { ...after, wip: after.wip.slice(0, 4) };
    expect(capState(drained).phase).toBe('locked');
    expect(gateAdd(drained, 1).ok).toBe(false);
  });

  it('reopens at unlockAt, and the next add clears the lock', () => {
    const locked = capped(2, { max: 5, grace: 2, unlockAt: 2, locked: true });
    expect(capState(locked).phase).toBe('free');
    expect(gateAdd(locked, 1).ok).toBe(true);
    const next = withCapAfterAdd({ ...locked, wip: [...locked.wip, task('n')] });
    expect(next.assist?.cap?.locked).toBeUndefined();
  });

  it('switching the rule on over the ceiling locks at once', () => {
    const d = withCapSettings(withOpen(20), { on: true, max: 10, grace: 3, unlockAt: 0 });
    expect(d.assist?.cap?.locked).toBe(true);
    // Draining to 12 (under the ceiling) does not reopen: it must reach 0.
    const drained = { ...d, wip: d.wip.slice(0, 12) };
    expect(capState(drained).phase).toBe('locked');
  });

  it('raising the cap re-judges the lock: 13 open, max 10 → 50 reopens adding', () => {
    const locked = withCapSettings(withOpen(13), { on: true, max: 10, grace: 3, unlockAt: 0 });
    expect(capState(locked).phase).toBe('locked');
    const raised = withCapSettings(locked, { max: 50 });
    expect(raised.assist?.cap?.locked).toBeUndefined();
    expect(capState(raised).phase).toBe('free');
  });

  it('a settings patch that changes nothing keeps the lock and the file', () => {
    const d = capped(5, { max: 5, grace: 2, unlockAt: 0, locked: true });
    expect(withCapSettings(d, { max: 5 })).toBe(d);
  });

  it('clamps unlockAt below max', () => {
    const d = withCapSettings(withOpen(0), { on: true, max: 4, grace: 0, unlockAt: 9 });
    expect(d.assist?.cap?.unlockAt).toBe(3);
  });

  it('survives a read of the file', () => {
    const d = capped(3, { max: 5, grace: 2, unlockAt: 1, locked: true });
    const back = normalizeTodoData(JSON.parse(JSON.stringify(d)), NOW);
    expect(back?.assist?.cap).toEqual({ on: true, max: 5, grace: 2, unlockAt: 1, locked: true });
  });
});

describe('plan door honours the cap', () => {
  it('refuses the whole plan with the room left', () => {
    const d = capped(5, { max: 5, grace: 1, unlockAt: 0 });
    const out = applyTaskPlan(d, { target: { kind: 'key', key: 'wip' }, tasks: [{ text: 'a' }, { text: 'b' }] }, t, NOW);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.error).toBe('CAP_REACHED');
      expect(out.cap?.room).toBe(1);
    }
  });

  it('notes do not count against the cap', () => {
    const d = capped(6, { max: 5, grace: 1, unlockAt: 0 });
    const out = applyTaskPlan(d, { target: { kind: 'key', key: 'wip' }, tasks: [{ text: 'rule', kind: 'note' }] }, t, NOW);
    expect(out.ok).toBe(true);
  });

  it('a notes-only plan does not reopen a locked backlog', () => {
    // Locked, 4 open: under the ceiling, above unlockAt 0.
    const d = capped(4, { max: 5, grace: 2, unlockAt: 0, locked: true });
    const out = applyTaskPlan(d, { target: { kind: 'key', key: 'wip' }, tasks: [{ text: 'rule', kind: 'note' }] }, t, NOW);
    expect(out.ok && out.data.assist?.cap?.locked).toBe(true);
  });

  it('a plan that fills the room writes the lock in the same file', () => {
    const d = capped(5, { max: 5, grace: 1, unlockAt: 0 });
    const out = applyTaskPlan(d, { target: { kind: 'key', key: 'wip' }, tasks: [{ text: 'a' }] }, t, NOW);
    expect(out.ok && out.data.assist?.cap?.locked).toBe(true);
  });
});

describe('pick (doc 221 §4)', () => {
  const pickOn = (mode: 'random' | 'smart', count = 1) => ({ pick: { on: true, mode, count, horizonDays: 3 } });

  it('puts the overdue task first, then the one due soon', () => {
    const d: TodoData = {
      ...emptyTodoData(),
      wip: [
        task('plain', { createdAt: NOW - DAY }),
        task('soon', { dueAt: NOW + DAY }),
        task('late', { dueAt: NOW - 2 * DAY }),
      ],
      assist: pickOn('smart', 3),
    };
    const out = pickTasks(d, NOW);
    expect(out.map(p => p.task.id)).toEqual(['late', 'soon', 'plain']);
    expect(out[0]?.reason).toBe('overdue');
    expect(out[1]?.reason).toBe('dueSoon');
  });

  it('skips notes, triage, waiting, someday, done and set-aside tasks', () => {
    const d: TodoData = {
      ...emptyTodoData(),
      wip: [
        task('note', { kind: 'note' }), task('tri', { triage: true }), task('wait', { status: 'waiting' }),
        task('some', { status: 'someday' }), task('done', { completed: true }), task('skip'), task('ok'),
      ],
      assist: pickOn('smart', 3),
    };
    expect(pickTasks(d, NOW, Math.random, new Set(['skip'])).map(p => p.task.id)).toEqual(['ok']);
  });

  it('absent dates add nothing, never a made-up age', () => {
    expect(scoreTask(task('x'), NOW, 3)).toEqual({ score: 0, reason: 'none' });
  });

  it('random mode draws with the injected source', () => {
    const d: TodoData = { ...emptyTodoData(), wip: [task('a'), task('b'), task('c')], assist: pickOn('random') };
    expect(pickTasks(d, NOW, () => 0.99)[0]?.task.id).toBe('c');
    expect(pickTasks(d, NOW, () => 0)[0]?.task.id).toBe('a');
  });

  it('clamps count to 1..3', () => {
    expect(withPickSettings(emptyTodoData(), { on: true, count: 9 }).assist?.pick?.count).toBe(3);
  });
});
