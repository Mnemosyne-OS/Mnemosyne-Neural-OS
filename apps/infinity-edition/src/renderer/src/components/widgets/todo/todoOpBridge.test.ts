// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoOpBridge.test.ts — the CABLE, not the pieces.
 *
 * `todoOps` is tested on its own and `todoStore` is tested on its own, and on
 * 2026-08-31 exactly that arrangement produced a field report saying "does not
 * work" while every suite was green: nobody had exercised the wiring between
 * them. So this drives the real bridge against the real store, with only the
 * disk faked, the way main drives it.
 *
 * The rules it is here for:
 *  - a request that lands before the first read WAITS for it, instead of
 *    answering WRITE_FAILED for the first call of every session.
 *  - a batch where every op was refused writes NOTHING and is still `ok` — it
 *    was served, and each refusal is named.
 *  - a read of a store that could not load says so, and never hands back the
 *    empty backlog as though it were the answer.
 *  - a change puts a card on the shell; a batch that changed nothing does not.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answerExternalOp } from './todoOpBridge';
import { resetTodoStore, readTodoState, readTodos } from './todoStore';
import { emptyTodoData, type TodoData } from './todoShared';
import { readArrivals, resetArrivals } from './todoArrivalStore';

const t = (key: string) =>
  ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

const mockFn = (f: unknown) => f as ReturnType<typeof vi.fn>;

function fileOnDisk(data: unknown, opts: { write?: boolean } = {}) {
  mockFn(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
  mockFn(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(data) });
  mockFn(window.mnemo.dialog.writeFile).mockResolvedValue({ success: opts.write !== false });
}

function seeded(): TodoData {
  return {
    ...emptyTodoData(),
    wip: [
      { id: 't1', text: 'Ship it', completed: false },
      { id: 't2', text: 'Call the bank', completed: false },
    ],
  };
}

const written = (): TodoData =>
  JSON.parse(mockFn(window.mnemo.dialog.writeFile).mock.calls[0]![1] as string) as TodoData;

beforeEach(() => {
  resetTodoStore();
  resetArrivals();
  vi.clearAllMocks();
});

describe('answerExternalOp — writing', () => {
  it('WAITS for the first read instead of failing the first call of a session', async () => {
    fileOnDisk(seeded());
    expect(readTodoState().status).toBe('idle');
    const res = await answerExternalOp({ requestId: 'r1', ops: [{ op: 'remove', task: 't1' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ requestId: 'r1', ok: true, applied: 1 });
    expect(readTodoState().status).toBe('ready');
  });

  it('archives through the real store, and the file on disk shows it', async () => {
    fileOnDisk(seeded());
    await answerExternalOp({ requestId: 'r1', ops: [{ op: 'remove', task: 't1' }], source: 'mcp' }, t);
    expect(mockFn(window.mnemo.dialog.writeFile)).toHaveBeenCalledTimes(1);
    const file = written();
    expect(file.wip.map(x => x.id)).toEqual(['t2']);
    expect(file.archive).toHaveLength(1);
    // The in-memory copy the widget draws agrees with what was written.
    expect(readTodos().wip.map(x => x.id)).toEqual(['t2']);
  });

  it('applies a whole batch as ONE write', async () => {
    fileOnDisk(seeded());
    const res = await answerExternalOp({
      requestId: 'r1', source: 'mcp',
      ops: [
        { op: 'list.create', name: 'Sprint' },
        { op: 'move', task: 't1', list: 'Sprint' },
        { op: 'complete', task: 't2', done: true },
      ],
    }, t);
    expect(res).toMatchObject({ ok: true, applied: 3 });
    expect(mockFn(window.mnemo.dialog.writeFile)).toHaveBeenCalledTimes(1);
  });

  it('a batch of stale ids is SERVED, writes nothing, and names each refusal', async () => {
    fileOnDisk(seeded());
    const res = await answerExternalOp({
      requestId: 'r1', source: 'mcp',
      ops: [{ op: 'remove', task: 'ghost' }, { op: 'edit', task: 'nope', text: 'x' }],
    }, t) as { ok: boolean; applied: number; results: Array<{ error?: string }> };
    expect(res.ok).toBe(true);
    expect(res.applied).toBe(0);
    expect(res.results.map(r => r.error)).toEqual(['TASK_NOT_FOUND', 'TASK_NOT_FOUND']);
    expect(mockFn(window.mnemo.dialog.writeFile)).not.toHaveBeenCalled();
  });

  it('a disk that refuses the write is NOT reported as applied', async () => {
    fileOnDisk(seeded(), { write: false });
    const res = await answerExternalOp({ requestId: 'r1', ops: [{ op: 'remove', task: 't1' }], source: 'mcp' }, t);
    expect(res).toMatchObject({ ok: false, error: 'WRITE_FAILED' });
  });

  it('an empty batch is refused before anything is touched', async () => {
    fileOnDisk(seeded());
    const res = await answerExternalOp({ requestId: 'r1', ops: [], source: 'mcp' }, t);
    expect(res).toMatchObject({ ok: false, error: 'EMPTY_PLAN' });
    expect(mockFn(window.mnemo.dialog.writeFile)).not.toHaveBeenCalled();
  });

  it('resolves a list by the name the FRENCH tab strip shows', async () => {
    fileOnDisk(seeded());
    const res = await answerExternalOp({
      requestId: 'r1', source: 'mcp',
      ops: [{ op: 'move', task: 't1', list: 'Perso' }],
    }, t) as { results: Array<{ ok: boolean; list?: string }> };
    expect(res.results[0]).toMatchObject({ ok: true, list: 'Perso' });
    expect(written().perso.map(x => x.id)).toEqual(['t1']);
  });
});

describe('answerExternalOp — reading', () => {
  it('hands back the ids and the list names, resolved for display', async () => {
    fileOnDisk(seeded());
    const res = await answerExternalOp({ requestId: 'r1', read: {} }, t) as {
      ok: boolean; view: { tasks: Array<{ id: string; list: string }>; lists: Array<{ name: string }> };
    };
    expect(res.ok).toBe(true);
    expect(res.view.tasks.map(x => x.id)).toEqual(['t1', 't2']);
    expect(res.view.tasks[0]?.list).toBe('En cours');
    expect(res.view.lists.map(l => l.name)).toEqual(['En cours', 'Perso', 'Autre']);
  });

  // 🎭 "You have no tasks" and "I could not look" are different sentences, and
  // only one of them is a reason to stop asking.
  it('a store that could not read its file says so, never "no tasks"', async () => {
    mockFn(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
    mockFn(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: '{ not json' });
    const res = await answerExternalOp({ requestId: 'r1', read: {} }, t);
    expect(res).toMatchObject({ ok: false, error: 'FILE_ERROR' });
    expect('view' in res).toBe(false);
  });

  it('a machine with no workspace says NOVAULT rather than an empty backlog', async () => {
    mockFn(window.mnemo.vault.getConfig).mockResolvedValue(null);
    const res = await answerExternalOp({ requestId: 'r1', read: {} }, t);
    expect(res).toMatchObject({ ok: false, error: 'FILE_NOVAULT' });
  });

  it('a read writes nothing', async () => {
    fileOnDisk(seeded());
    await answerExternalOp({ requestId: 'r1', read: {} }, t);
    expect(mockFn(window.mnemo.dialog.writeFile)).not.toHaveBeenCalled();
  });
});

describe('answerExternalOp — what the human sees', () => {
  it('puts a card on the shell naming the app and counting the removals', async () => {
    fileOnDisk(seeded());
    await answerExternalOp({
      requestId: 'r1', source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server',
      ops: [{ op: 'remove', task: 't1' }, { op: 'edit', task: 't2', text: 'Call them back' }],
    }, t);
    const cards = readArrivals();
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind: 'changed', source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server',
      changed: 2, removed: 1,
    });
  });

  // 🚨 A batch that changed nothing is not an event, and a card about it would
  // be the interface inventing one.
  it('puts NO card up for a batch where every op was refused', async () => {
    fileOnDisk(seeded());
    await answerExternalOp({ requestId: 'r1', source: 'mcp', ops: [{ op: 'remove', task: 'ghost' }] }, t);
    expect(readArrivals()).toHaveLength(0);
  });

  it('puts no card up for a READ — looking is not an act on the backlog', async () => {
    fileOnDisk(seeded());
    await answerExternalOp({ requestId: 'r1', read: {} }, t);
    expect(readArrivals()).toHaveLength(0);
  });

  // Verification pass 2026-09-28: the write door said WRITE_FAILED for a file
  // the store could not read, while the read door said FILE_ERROR.
  it('names an unreadable file FILE_ERROR on a change too, like the read does', async () => {
    mockFn(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
    mockFn(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: '{ not json' });
    const res = await answerExternalOp({ requestId: 'r9', ops: [{ op: 'complete', id: 't1' }] as never }, t);
    expect(res).toMatchObject({ requestId: 'r9', ok: false, error: 'FILE_ERROR' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});
