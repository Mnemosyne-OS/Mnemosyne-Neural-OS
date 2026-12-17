// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoBridge.test.ts — an agent's plan goes through the store, waits for the
 * first read, and comes back as the store's own verdict.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answerExternalAdd, externalTarget, DEFAULT_EXTERNAL_LIST } from './todoBridge';
import { resetTodoStore, readTodoState, loadTodos } from './todoStore';
import { emptyTodoData } from './todoShared';

const t = (key: string) => ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

function fileOnDisk(data: unknown) {
  (window.mnemo.vault.getConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ rootPath: 'C:/vault' });
  (window.mnemo.dialog.readFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true, content: JSON.stringify(data) });
  (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
}

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
});

describe('externalTarget', () => {
  it('goes to the first original list when no name is given, and creates only when told', () => {
    expect(externalTarget({})).toEqual({ kind: 'key', key: DEFAULT_EXTERNAL_LIST });
    expect(externalTarget({ list: ' Site ', createList: true, color: '#ff9900' })).toEqual({ kind: 'name', name: 'Site', create: true, color: '#ff9900' });
    expect(externalTarget({ list: 'Site' })).toEqual({ kind: 'name', name: 'Site', create: false });
  });
});

describe('answerExternalAdd', () => {
  it('waits for the first read, then files the tasks and answers with the store verdict', async () => {
    fileOnDisk(emptyTodoData());
    expect(readTodoState().status).toBe('idle');
    const res = await answerExternalAdd({ requestId: 'r1', tasks: [{ text: 'a', group: 'S1' }, { text: 'b' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r1', ok: true, listKey: 'wip', listLabel: 'En cours', added: 2, created: false });
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledTimes(1);
    const written = JSON.parse((window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0]![1]);
    expect(written.wip.map((x: { text: string; group?: string }) => [x.text, x.group ?? null])).toEqual([['a', 'S1'], ['b', null]]);
    expect(readTodoState().status).toBe('ready');
    // Nothing was lost, so nothing is said: no `dropped` field on a clean plan.
    expect('dropped' in res).toBe(false);
  });

  it('files an agent plan in triage, with its origin, numbered, kinds and attachments kept (doc 170)', async () => {
    fileOnDisk(emptyTodoData());
    await answerExternalAdd({
      requestId: 'r9',
      tasks: [
        { text: 'Write the doc', priority: 'high', attachments: [{ path: 'C:/Users/me/Specs', kind: 'dir' }] },
        { text: 'Never trust 3 %', kind: 'note' },
      ],
      source: 'mnemosyne-mcp',
      sourceName: 'Claude Code',
    }, t);
    const written = JSON.parse((window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0]![1]);
    const [doc, note] = written.wip;
    expect(doc).toMatchObject({
      triage: true, priority: 'high', num: 1,
      origin: { by: 'agent', name: 'Claude Code', source: 'mnemosyne-mcp' },
      attachments: [expect.objectContaining({ kind: 'dir', path: 'C:/Users/me/Specs', addedBy: 'agent' })],
    });
    // A note waits for nobody.
    expect(note).toMatchObject({ kind: 'note', num: 2 });
    expect(note.triage).toBeUndefined();
  });

  it('tells the agent what its plan LOST — empty lines and the overflow past the cap', async () => {
    fileOnDisk(emptyTodoData());
    const tasks = [{ text: '' }, ...Array.from({ length: 203 }, (_, i) => ({ text: `t${i}` }))];
    const res = await answerExternalAdd({ requestId: 'r2', tasks, source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r2', ok: true, added: 200, dropped: { empty: 1, overflow: 3 } });
  });

  it('refuses an unknown list and returns the names that exist — nothing written', async () => {
    fileOnDisk(emptyTodoData());
    await loadTodos();
    const res = await answerExternalAdd({ requestId: 'r2', list: 'Courses', tasks: [{ text: 'a' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r2', ok: false, error: 'LIST_NOT_FOUND', lists: ['En cours', 'Perso', 'Autre'] });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('creates the list when asked and says so', async () => {
    fileOnDisk(emptyTodoData());
    const res = await answerExternalAdd({ requestId: 'r3', list: 'Courses', createList: true, tasks: [{ text: 'Lait' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ ok: true, listLabel: 'Courses', added: 1, created: true });
  });

  it('answers WRITE_FAILED, never ok, when the disk refuses', async () => {
    fileOnDisk(emptyTodoData());
    await loadTodos();
    (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'EACCES' });
    const res = await answerExternalAdd({ requestId: 'r4', tasks: [{ text: 'a' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r4', ok: false, error: 'WRITE_FAILED' });
  });

  // Verification pass 2026-09-28: four real agent tasks of 323-383 characters
  // were filed cut mid-word at 300 under an answer that said nothing was lost.
  it('says how many tasks were filed SHORTENED, and writes the text at the cap', async () => {
    fileOnDisk(emptyTodoData());
    const long = 'x'.repeat(383);
    const res = await answerExternalAdd({ requestId: 'r5', tasks: [{ text: long }, { text: 'short' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ ok: true, added: 2, dropped: { empty: 0, overflow: 0, clipped: 1 } });
    const written = JSON.parse((window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0]![1]);
    expect(written.wip[0].text).toHaveLength(300);
  });

  // Same pass: six descriptions an agent sent were dropped without a word.
  it('files the description an agent sends with the task', async () => {
    fileOnDisk(emptyTodoData());
    const res = await answerExternalAdd({ requestId: 'r6', tasks: [{ text: 'Read Cognee', description: '871 stars. A list kept by Cognee.' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ ok: true, added: 1 });
    expect('dropped' in res).toBe(false);
    const written = JSON.parse((window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0]![1]);
    expect(written.wip[0].description).toBe('871 stars. A list kept by Cognee.');
  });

  // Same pass: a store that could not read its file answered WRITE_FAILED,
  // which reads "retry" when the next step is "go look at the file".
  it('names an unreadable file FILE_ERROR, never WRITE_FAILED', async () => {
    (window.mnemo.vault.getConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ rootPath: 'C:/vault' });
    (window.mnemo.dialog.readFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'EBUSY' });
    const res = await answerExternalAdd({ requestId: 'r7', tasks: [{ text: 'a' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r7', ok: false, error: 'FILE_ERROR' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});
