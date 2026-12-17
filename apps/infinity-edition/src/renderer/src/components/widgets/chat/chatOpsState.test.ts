// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chatOpsState.test.ts — the block a proposal is made against.
 *
 * Every case here is a way the model would be led to propose something that
 * cannot be applied: an id it was never shown, a file it was told was empty
 * when nobody managed to read it, a list cut without a word.
 */
import { describe, it, expect } from 'vitest';
import { buildOpsState, localStamp, MAX_STATE_TASKS, type OpsStateStores } from './chatOpsState';
import { emptyTodoData, type Task, type TodoData } from '../todo/todoShared';
import type { AgendaData, AgendaEvent } from '../agenda/agendaShared';

const NOW = new Date(2026, 8, 16, 11, 20, 0).getTime();
const DAY = 86_400_000;

const t = (key: string) =>
  ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

function task(id: string, text: string, extra: Partial<Task> = {}): Task {
  return { id, text, completed: false, ...extra };
}

function todo(over: Partial<TodoData> = {}): TodoData {
  return {
    ...emptyTodoData(),
    wip: [task('t1', 'Appeler la banque'), task('t2', 'Finir le rapport', { dueAt: NOW + DAY })],
    perso: [task('t3', 'Acheter du pain', { completed: true })],
    ...over,
  };
}

function event(id: string, title: string, at: number): AgendaEvent {
  return { id, title, startAt: at } as AgendaEvent;
}

const agenda = (events: AgendaEvent[] = []): AgendaData => ({ events });

const stores = (over: Partial<OpsStateStores> = {}): OpsStateStores => ({
  todo: todo(), todoReady: true, agenda: agenda([event('e1', 'Dentiste', NOW + 2 * DAY)]), agendaReady: true, ...over,
});

const build = (over: Partial<OpsStateStores> = {}) => buildOpsState(stores(over), t, NOW);

describe('buildOpsState', () => {
  it('hands over the ids, which is the only thing an operation can name', () => {
    const state = build();
    expect(state.block).toContain('id=t1');
    expect(state.block).toContain('id=e1');
    expect([...state.tasks.keys()]).toEqual(['t1', 't2']);   // the done one is not open
    expect([...state.events.keys()]).toEqual(['e1']);
    expect(state.tasks.get('t1')?.text).toBe('Appeler la banque');
    expect(state.events.get('e1')?.title).toBe('Dentiste');
  });

  it('names the lists a new task can be filed into, as they are displayed', () => {
    const state = build();
    expect(state.block).toContain('"En cours"');
  });

  it('writes dates on the person\'s own clock, the format the door parses back', () => {
    expect(localStamp(NOW)).toBe('2026-09-16 11:20');
    expect(build().block).toContain('Now: 2026-09-16 11:20 (Wednesday)');
  });

  it('🎭 says it could not read a file instead of describing it as empty', () => {
    const state = build({ todo: null, todoReady: false });
    expect(state.readable).toBe(true);
    expect(state.block).toContain('TASKS: could not be read');
    // And nothing about tasks is offered as a target.
    expect(state.tasks.size).toBe(0);
  });

  it('🎭 neither file read is an empty block, not a description of an empty life', () => {
    const state = buildOpsState(
      { todo: null, todoReady: false, agenda: null, agendaReady: false }, t, NOW);
    expect(state).toMatchObject({ block: '', readable: false });
    expect(state.tasks.size).toBe(0);
  });

  it('an empty list says so, and it is not the same sentence as an unread one', () => {
    const state = build({ todo: emptyTodoData(), agenda: agenda() });
    expect(state.block).toContain('OPEN TASKS');
    expect(state.block).toContain('- (none)');
    expect(state.block).not.toContain('could not be read');
  });

  it('announces its own cut, and tells the model not to guess the rest', () => {
    const many = Array.from({ length: MAX_STATE_TASKS + 5 }, (_, i) => task(`t${i}`, `Tâche ${i}`));
    const state = build({ todo: { ...emptyTodoData(), wip: many } });
    expect(state.tasks.size).toBe(MAX_STATE_TASKS);
    expect(state.block).toContain('5 more open task(s)');
    expect(state.block).toContain('Do not guess their ids');
  });
});
