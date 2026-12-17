// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * todoFarModel.test.ts — the far view's arithmetic, with the case that matters:
 * a rate over nothing is no rate, never 0 %.
 */
import { describe, it, expect } from 'vitest';
import {
  farScopeStats, farScopeCounts, farNextTask, resolveFarScope, FAR_ALL, litSegments, ARCADE_SEGMENTS,
} from './todoFarModel';
import type { Task } from './todoShared';

const task = (id: string, completed: boolean): Task => ({ id, text: id, completed });

const items = [
  { tab: 'wip', task: task('a', false) },
  { tab: 'wip', task: task('b', true) },
  { tab: 'wip', task: task('c', true) },
  { tab: 'perso', task: task('d', false) },
  { tab: 'perso', task: task('e', false) },
  { tab: 'c-x', task: task('f', true) },
];

describe('farScopeStats', () => {
  it('counts every list when the scope is all', () => {
    expect(farScopeStats(items, FAR_ALL)).toEqual({ open: 3, done: 3, total: 6, pct: 50 });
  });

  it('counts one list when asked for it, and the rate changes with it', () => {
    expect(farScopeStats(items, 'wip')).toEqual({ open: 1, done: 2, total: 3, pct: 67 });
    expect(farScopeStats(items, 'perso')).toEqual({ open: 2, done: 0, total: 2, pct: 0 });
    expect(farScopeStats(items, 'c-x')).toEqual({ open: 0, done: 1, total: 1, pct: 100 });
  });

  it('has no rate over nothing — null, not 0', () => {
    expect(farScopeStats([], FAR_ALL).pct).toBeNull();
    expect(farScopeStats(items, 'nope').pct).toBeNull();
  });
});

describe('resolveFarScope', () => {
  it('keeps a list that exists and falls back to all for one that is gone', () => {
    expect(resolveFarScope('wip', ['wip', 'perso'])).toBe('wip');
    expect(resolveFarScope('gone', ['wip', 'perso'])).toBe(FAR_ALL);
    expect(resolveFarScope(FAR_ALL, [])).toBe(FAR_ALL);
  });
});

describe('litSegments', () => {
  it('lights none at 0 and all at 100', () => {
    expect(litSegments(0)).toBe(0);
    expect(litSegments(100)).toBe(ARCADE_SEGMENTS);
  });

  it('never rounds a started or an unfinished backlog to either end', () => {
    // 3 % is not nothing, 99 % is not done.
    expect(litSegments(3)).toBe(1);
    expect(litSegments(99)).toBe(ARCADE_SEGMENTS - 1);
    expect(litSegments(50)).toBe(ARCADE_SEGMENTS / 2);
  });
});

describe('notes (doc 170)', () => {
  it('a note is in no count, open or done', () => {
    const note = (id: string, completed: boolean) => ({ tab: 'wip', task: { ...task(id, completed), kind: 'note' as const } });
    expect(farScopeStats([...items, note('n1', false), note('n2', true)], FAR_ALL)).toEqual(farScopeStats(items, FAR_ALL));
  });
});

describe('the archive (doc 170 §10)', () => {
  const archived = (id: string, cat: string, completed: boolean, extra: { reason?: 'dropped'; kind?: 'note' } = {}) => ({
    task: { ...task(id, completed), ...(extra.kind ? { kind: extra.kind } : {}) },
    cat,
    ...(extra.reason ? { reason: extra.reason } : {}),
  });

  it('counts a task tidied away DONE as done, in its own list only', () => {
    const archive = [archived('x', 'perso', true), archived('y', 'perso', true), archived('z', 'wip', true)];
    expect(farScopeStats(items, 'perso', archive)).toEqual({ open: 2, done: 2, total: 4, pct: 50 });
    expect(farScopeStats(items, FAR_ALL, archive)).toEqual({ open: 3, done: 6, total: 9, pct: 67 });
  });

  it('never counts a dropped task, an unfinished one or a note', () => {
    const archive = [
      archived('d', 'perso', true, { reason: 'dropped' }),
      archived('u', 'perso', false),
      archived('n', 'perso', true, { kind: 'note' }),
    ];
    expect(farScopeStats(items, 'perso', archive)).toEqual(farScopeStats(items, 'perso'));
  });

  it('a list whose only work went to the archive is done, not empty', () => {
    expect(farScopeStats([], 'gone', [archived('x', 'gone', true)])).toEqual({ open: 0, done: 1, total: 1, pct: 100 });
  });
});

describe('the far view\'s day (2026-10-23)', () => {
  const NOW = new Date(2026, 9, 23, 12, 0, 0).getTime();
  const DAY = 86_400_000;
  const mk = (tab: string, id: string, extra: Record<string, unknown> = {}) => ({ tab, task: { ...task(id, false), ...extra } });
  const day = [
    mk('wip', 'plain'),
    mk('wip', 'doing', { status: 'doing' }),
    mk('wip', 'late', { dueAt: NOW - 2 * DAY }),
    mk('wip', 'filed', { status: 'doing', triage: true }),
    mk('perso', 'due', { dueAt: NOW + 3_600_000 }),
    mk('perso', 'later', { status: 'someday', dueAt: NOW - DAY }),
  ];

  it('counts Today, late and triage in scope, triage outside Today', () => {
    expect(farScopeCounts(day, FAR_ALL, NOW)).toEqual({ today: 4, overdue: 2, triage: 1 });
    expect(farScopeCounts(day, 'wip', NOW)).toEqual({ today: 2, overdue: 1, triage: 1 });
  });

  it('picks the late task first, never one in triage or set aside', () => {
    expect(farNextTask(day, 'wip', NOW)?.task.id).toBe('late');
    // perso: the « someday » one is late too, and still not next.
    expect(farNextTask(day, 'perso', NOW)?.task.id).toBe('due');
  });

  it('falls back to the first plain task, and to nothing', () => {
    expect(farNextTask([mk('wip', 'a'), mk('wip', 'b')], FAR_ALL, NOW)?.task.id).toBe('a');
    expect(farNextTask([mk('wip', 'w', { status: 'waiting' }), mk('wip', 't', { triage: true })], FAR_ALL, NOW)).toBeNull();
  });
});
