// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * todoPlan.test.ts — a plan lands as one write, in order, under its steps, and
 * never in a list nobody asked for.
 */
import { describe, it, expect } from 'vitest';
import { applyTaskPlan, cleanPlan, cleanPlannedTasks, groupHeaderBefore, MAX_PLAN_TASKS } from './todoPlan';
import { emptyTodoData, listOf, categoriesOf, type Task, type TodoData } from './todoShared';

const t = (key: string) => ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

function seeded(): TodoData {
  const data = emptyTodoData();
  data.wip = [{ id: 'w1', text: 'Existing', completed: false }];
  data.cats = [
    { key: 'wip', color: 'var(--accent)' },
    { key: 'perso', color: '#00e5ff' },
    { key: 'other', color: '#a855f7' },
    { key: 'c-site', label: 'Site web', color: '#ff9900' },
  ];
  data.lists = { 'c-site': [] };
  return data;
}

const plan = [
  { text: 'Wireframe', group: 'Étape 1 · Maquette' },
  { text: 'Palette', group: 'Étape 1 · Maquette' },
  { text: 'Intégration', group: 'Étape 2 · Build' },
];

describe('cleanPlannedTasks', () => {
  it('trims, drops the empties, keeps the order and caps the count', () => {
    const out = cleanPlannedTasks([
      { text: '  a  ', group: ' s ' }, { text: '   ' }, { text: 'b' },
    ]);
    expect(out).toEqual([{ text: 'a', group: 's' }, { text: 'b' }]);
    const many = cleanPlannedTasks(Array.from({ length: MAX_PLAN_TASKS + 20 }, (_, i) => ({ text: `t${i}` })));
    expect(many.length).toBe(MAX_PLAN_TASKS);
  });

  it('counts what it dropped — empties and the overflow past the cap — instead of losing them in silence', () => {
    const raw = [
      { text: '   ' },
      ...Array.from({ length: MAX_PLAN_TASKS + 20 }, (_, i) => ({ text: `t${i}` })),
      { text: '' },
    ];
    const { tasks, dropped } = cleanPlan(raw);
    expect(tasks.length).toBe(MAX_PLAN_TASKS);
    expect(dropped).toEqual({ empty: 2, overflow: 20, clipped: 0 });
    // Nothing lost = both zeros, so a caller can add them and get "nothing to say".
    expect(cleanPlan([{ text: 'a' }]).dropped).toEqual({ empty: 0, overflow: 0, clipped: 0 });
  });
});

describe('applyTaskPlan', () => {
  it('appends to an existing list by key, in order, after what was there', () => {
    const out = applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks: plan }, t, 1000);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const texts = listOf(out.data, 'wip').map(x => x.text);
    expect(texts).toEqual(['Existing', 'Wireframe', 'Palette', 'Intégration']);
    expect(listOf(out.data, 'wip')[1]?.group).toBe('Étape 1 · Maquette');
    expect(out.added).toBe(3);
    expect(out.created).toBe(false);
    expect(out.label).toBe('En cours');
    expect(out.dropped).toEqual({ empty: 0, overflow: 0, clipped: 0 });
  });

  it('carries what the plan lost to the door that answers', () => {
    const tasks = [{ text: ' ' }, ...Array.from({ length: MAX_PLAN_TASKS + 3 }, (_, i) => ({ text: `t${i}` }))];
    const out = applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks }, t, 1000);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.added).toBe(MAX_PLAN_TASKS);
    expect(out.dropped).toEqual({ empty: 1, overflow: 3, clipped: 0 });
  });

  /**
   * The notice that names a filing reads these, and a human checks the names
   * against the list. So they must be what was WRITTEN, never what was asked
   * for: an empty line and everything past the cap are not in the list, and
   * naming them would send someone looking for a task that is not there.
   */
  it('reports the text of the tasks it actually wrote', () => {
    const out = applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks: plan }, t, 1000);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.titles).toEqual(['Wireframe', 'Palette', 'Intégration']);
    // The same list the store now holds, minus what was already there.
    expect(listOf(out.data, 'wip').slice(1).map(x => x.text)).toEqual(out.titles);
  });

  it('never names what it dropped', () => {
    const tasks = [{ text: ' ' }, ...Array.from({ length: MAX_PLAN_TASKS + 3 }, (_, i) => ({ text: `t${i}` }))];
    const out = applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks }, t, 1000);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.titles).toHaveLength(MAX_PLAN_TASKS);
    expect(out.titles).not.toContain(' ');
    // The three past the cap are absent, by name and not merely by count.
    expect(out.titles).not.toContain(`t${MAX_PLAN_TASKS}`);
    expect(out.titles[out.titles.length - 1]).toBe(`t${MAX_PLAN_TASKS - 1}`);
  });

  it('finds a list by its displayed name, the localised originals included', () => {
    const byLabel = applyTaskPlan(seeded(), { target: { kind: 'name', name: 'site WEB', create: false }, tasks: plan }, t);
    expect(byLabel.ok && byLabel.key).toBe('c-site');
    const builtin = applyTaskPlan(seeded(), { target: { kind: 'name', name: 'en cours', create: false }, tasks: plan }, t);
    expect(builtin.ok && builtin.key).toBe('wip');
  });

  it('refuses an unknown name and says which lists exist — never a silent default', () => {
    const out = applyTaskPlan(seeded(), { target: { kind: 'name', name: 'Courses', create: false }, tasks: plan }, t);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.error).toBe('LIST_NOT_FOUND');
    expect(out.lists).toEqual(['En cours', 'Perso', 'Autre', 'Site web']);
  });

  it('creates the list when asked to, with the colour given or the next swatch', () => {
    const out = applyTaskPlan(seeded(), { target: { kind: 'name', name: 'Courses', create: true, color: '#4ade80' }, tasks: plan }, t);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.created).toBe(true);
    const cat = categoriesOf(out.data).find(c => c.key === out.key);
    expect(cat?.label).toBe('Courses');
    expect(cat?.color).toBe('#4ade80');
    expect(listOf(out.data, out.key).length).toBe(3);
  });

  it('refuses an empty plan and an empty name', () => {
    expect(applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks: [{ text: '  ' }] }, t)).toMatchObject({ ok: false, error: 'EMPTY_PLAN' });
    expect(applyTaskPlan(seeded(), { target: { kind: 'name', name: ' ', create: true }, tasks: plan }, t)).toMatchObject({ ok: false, error: 'LIST_NAME_EMPTY' });
    expect(applyTaskPlan(seeded(), { target: { kind: 'key', key: 'gone' }, tasks: plan }, t)).toMatchObject({ ok: false, error: 'LIST_NOT_FOUND' });
  });

  it('does not touch the file it was given', () => {
    const before = seeded();
    const snapshot = JSON.stringify(before);
    applyTaskPlan(before, { target: { kind: 'name', name: 'Courses', create: true }, tasks: plan }, t);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('mints distinct ids for tasks planned in the same millisecond', () => {
    const out = applyTaskPlan(seeded(), { target: { kind: 'key', key: 'wip' }, tasks: plan }, t, 5000);
    if (!out.ok) throw new Error('expected ok');
    const ids = listOf(out.data, 'wip').map(x => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('groupHeaderBefore', () => {
  const tasks: Task[] = [
    { id: '1', text: 'a', completed: false, group: 'S1' },
    { id: '2', text: 'b', completed: false, group: 'S1' },
    { id: '3', text: 'c', completed: false, group: 'S2' },
    { id: '4', text: 'd', completed: false },
  ];
  it('puts a header where the group starts and nowhere else', () => {
    expect(tasks.map((_, i) => groupHeaderBefore(tasks, i))).toEqual(['S1', null, 'S2', null]);
  });
});
