// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceTaskTarget.test.ts — a spoken task lands in the default list whatever
 * order the human gave their tabs, and the orb says which list.
 *
 * The bug: `catKeys(data)[0]` is the first tab in the human's ORDER. Drag
 * "Perso" to the front and every "ajoute une tâche" went to Perso, silently.
 */
import { describe, it, expect } from 'vitest';
import { spokenTaskTarget, spokenTaskAdded, TASK_ADDED_KEY } from './voiceTaskTarget';
import type { TodoData } from '../../widgets/todo/todoShared';

const EN: Record<string, string> = { 'todo.tabs.wip': 'WIP', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Other' };
const t = (key: string): string => EN[key] ?? key;

const empty = (over: Partial<TodoData> = {}): TodoData => ({ wip: [], perso: [], other: [], ...over });

describe('spokenTaskTarget — the default list, not the first tab', () => {
  it('targets the default list when the tabs are in their shipped order', () => {
    expect(spokenTaskTarget(empty(), t)).toEqual({ key: 'wip', label: 'WIP' });
  });

  it('🚨 still targets the default list when the human moved another tab first', () => {
    const data = empty({
      cats: [
        { key: 'perso', color: '#1' },
        { key: 'c-groceries', label: 'Groceries', color: '#2' },
        { key: 'wip', color: '#3' },
        { key: 'other', color: '#4' },
      ],
    });
    // catKeys(data)[0] here is 'perso' — the old target.
    expect(spokenTaskTarget(data, t).key).toBe('wip');
  });

  it('names the list as the tab strip shows it — a renamed default keeps its new name', () => {
    const data = empty({ cats: [{ key: 'wip', label: 'Backlog', color: '#1' }, { key: 'perso', color: '#2' }, { key: 'other', color: '#3' }] });
    expect(spokenTaskTarget(data, t)).toEqual({ key: 'wip', label: 'Backlog' });
  });

  it('a file whose category list somehow lacks the default still resolves it by key', () => {
    const data = empty({ cats: [{ key: 'perso', color: '#1' }] });
    expect(spokenTaskTarget(data, t)).toEqual({ key: 'wip', label: 'WIP' });
  });
});

describe('spokenTaskAdded — the confirmation names the list, in the caller\'s language', () => {
  const de = (key: string, params?: Record<string, string | number>): string =>
    key === TASK_ADDED_KEY ? `Aufgabe in ${params?.list} hinzugefügt: ${params?.task}` : key;

  it('uses the locale line with both placeholders filled', () => {
    expect(spokenTaskAdded(de, 'Brot kaufen', 'WIP', 'Task added: Brot kaufen'))
      .toBe('Aufgabe in WIP hinzugefügt: Brot kaufen');
  });

  it('a locale without the key echoes the path — that is never spoken, the fallback is', () => {
    const echo = (key: string): string => key;
    expect(spokenTaskAdded(echo, 'x', 'WIP', 'Task added: x')).toBe('Task added: x');
  });

  it('an empty translation falls back too, never a silent turn', () => {
    const blank = (): string => '';
    expect(spokenTaskAdded(blank, 'x', 'WIP', 'Tâche ajoutée : x')).toBe('Tâche ajoutée : x');
  });
});
