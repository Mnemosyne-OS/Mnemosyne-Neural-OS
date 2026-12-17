// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoStore.test.ts — the two refusals that protect the file.
 *
 *  1. A mutation before the first load writes NOTHING. The in-memory value
 *     starts empty, and persisting it would turn "the vault answered slowly"
 *     into "all my tasks are gone".
 *  2. Readable JSON that is not a todo file is LEFT ALONE. The previous build
 *     wrote its defaults over anything that failed to parse, which is a
 *     document eaten in silence if the root ever resolves somewhere else.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  loadTodos, reloadTodos, mutateTodos, readTodos, readTodoState, resetTodoStore, patchTask,
} from './todoStore';
import { emptyTodoData, type TodoData } from './todoShared';

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

function file(data: unknown): { success: true; content: string } {
  return { success: true, content: JSON.stringify(data) };
}

const SAMPLE: TodoData = {
  wip: [{ id: 'a', text: 'ship it', completed: false }],
  perso: [],
  other: [],
};

beforeEach(() => {
  resetTodoStore();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.readFile.mockResolvedValue(file(SAMPLE));
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

// The 'saved' badge clears itself on a 1.5s timer. The last case in this file
// would otherwise leave that timer pending after the file is done, which is the
// shape of a stray timer firing into another file's run.
afterEach(() => resetTodoStore());

describe('loadTodos', () => {
  it('reads the file next to the vault root', async () => {
    await loadTodos();
    expect(mnemo().dialog.readFile).toHaveBeenCalledWith('C:/memory/todo_widget.json');
    expect(readTodoState().status).toBe('ready');
    expect(readTodos().wip).toHaveLength(1);
  });

  it('reports "no workspace" instead of an empty backlog', async () => {
    // The difference matters: an empty list looks like a fresh start, and the
    // user would start typing into a widget with nowhere to write.
    mnemo().vault.getConfig.mockResolvedValue(null);
    await loadTodos();
    expect(readTodoState().status).toBe('noVault');
    expect(mnemo().dialog.readFile).not.toHaveBeenCalled();
  });

  it('creates an empty file on the first run', async () => {
    // The exact sentence `dialog:readFile` answers for a missing file.
    mnemo().dialog.readFile.mockResolvedValue({ success: false, error: 'File does not exist' });
    await loadTodos();
    expect(mnemo().dialog.writeFile).toHaveBeenCalledTimes(1);
    expect(readTodoState().status).toBe('ready');
  });

  // 🚨 A file that EXISTS and cannot be read is not a first run. Every
  // non-success used to take the first-run branch, which wrote an empty
  // backlog over a locked (EBUSY) or protected (EPERM) file full of tasks.
  it('does NOT overwrite a file it could not read — a locked file is an error, not a first run', async () => {
    mnemo().dialog.readFile.mockResolvedValue({ success: false, error: 'Error: EBUSY: resource busy or locked' });
    await loadTodos();
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
    expect(readTodoState().status).toBe('error');
    expect(readTodoState().error).toContain('EBUSY');
    // And nothing can be written on top of it afterwards either.
    expect(await mutateTodos(d => ({ ...d, wip: [] }))).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('leaves a file it cannot parse ALONE and says so', async () => {
    mnemo().dialog.readFile.mockResolvedValue({ success: true, content: '{ not json' });
    await loadTodos();
    expect(readTodoState().status).toBe('error');
    expect(readTodoState().error).toBe('PARSE');
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('leaves a file that is not a todo file ALONE and says so', async () => {
    mnemo().dialog.readFile.mockResolvedValue(file({ chapters: ['a novel'] }));
    await loadTodos();
    expect(readTodoState().status).toBe('error');
    expect(readTodoState().error).toBe('SHAPE');
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('shares one read between concurrent callers', async () => {
    // The widget and the canvas layer both mount at boot; two reads racing to
    // create a missing file is exactly the kind of thing that ships.
    await Promise.all([loadTodos(), loadTodos(), loadTodos()]);
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(1);
  });

  it('reloadTodos goes back to disk', async () => {
    await loadTodos();
    await reloadTodos();
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(2);
  });
});

// Ported from agendaStore.reload.test.ts (58bfdef22): the sibling store had
// this exact race and this exact fix; todoStore shared the shape but not the
// guard until now — see the `generation` counter in todoStore.ts.
describe('reloadTodos while a read is already running', () => {
  it("shows the reload's answer, even when the older read finishes after it", async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });

    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return file({ ...SAMPLE, wip: [{ id: 'stale', text: 'STALE', completed: false }] }); })
      .mockImplementationOnce(async () => file({ ...SAMPLE, wip: [{ id: 'fresh', text: 'FRESH', completed: false }] }));

    const first = loadTodos();
    const second = reloadTodos();
    await second;
    expect(readTodos().wip[0]?.text).toBe('FRESH');

    // Now the slow one answers. It must not speak.
    releaseOld(null);
    await first;
    expect(readTodos().wip[0]?.text).toBe('FRESH');
    expect(readTodoState().status).toBe('ready');
  });

  it('a superseded read cannot drag the widget back into "loading" either', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });
    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return { success: false, error: 'ENOENT' }; })
      .mockImplementationOnce(async () => file({ ...SAMPLE, wip: [{ id: 'fresh', text: 'FRESH', completed: false }] }));

    const first = loadTodos();
    await reloadTodos();
    releaseOld(null);
    await first;
    // The older read fell into the "absent file, create it" branch; letting
    // it publish would have replaced the file just read with an empty one.
    expect(readTodos().wip[0]?.text).toBe('FRESH');
  });

  it('the superseded read does not free the slot the newer one is using', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });
    let releaseNew: (v: unknown) => void = () => {};
    const fresh = new Promise(resolve => { releaseNew = resolve; });

    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return file({ ...SAMPLE, wip: [{ id: 'stale', text: 'STALE', completed: false }] }); })
      .mockImplementationOnce(async () => { await fresh; return file({ ...SAMPLE, wip: [{ id: 'fresh', text: 'FRESH', completed: false }] }); });

    const first = loadTodos();
    const second = reloadTodos();
    releaseOld(null);
    await first;

    // Still one read outstanding: a caller now must JOIN it, never start a third.
    void loadTodos();
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(2);

    releaseNew(null);
    await second;
    expect(readTodos().wip[0]?.text).toBe('FRESH');
  });
});

describe('mutateTodos', () => {
  it('REFUSES before the file has been read, and writes nothing', async () => {
    const ok = await mutateTodos(() => ({ ...emptyTodoData(), wip: [] }));
    expect(ok).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('writes the new value and reports saved', async () => {
    await loadTodos();
    const ok = await mutateTodos(d => ({ ...d, other: [{ id: 'z', text: 'Z', completed: false }] }));
    expect(ok).toBe(true);
    expect(mnemo().dialog.writeFile).toHaveBeenCalledTimes(1);
    expect(readTodos().other).toHaveLength(1);
    expect(readTodoState().save).toBe('saved');
  });

  it('writes nothing when the change is a no-op', async () => {
    await loadTodos();
    const ok = await mutateTodos(d => d);
    expect(ok).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('keeps what the user typed when the write fails, and flags the error', async () => {
    await loadTodos();
    mnemo().dialog.writeFile.mockResolvedValue({ success: false, error: 'EACCES' });
    const ok = await mutateTodos(d => ({ ...d, other: [{ id: 'z', text: 'Z', completed: false }] }));
    expect(ok).toBe(false);
    // Rolling back would delete what they just wrote; the disagreement with the
    // disk is shown instead.
    expect(readTodos().other).toHaveLength(1);
    expect(readTodoState().save).toBe('error');
  });
});

describe('patchTask', () => {
  it('returns the SAME object when nothing matched, so nothing re-renders', () => {
    const data = { ...SAMPLE };
    expect(patchTask(data, 'missing', t => ({ ...t, text: 'x' }))).toBe(data);
  });

  it('leaves the untouched lists identical', () => {
    const data: TodoData = { ...SAMPLE, perso: [{ id: 'p', text: 'P', completed: false }] };
    const next = patchTask(data, 'a', t => ({ ...t, completed: true }));
    expect(next).not.toBe(data);
    expect(next.perso).toBe(data.perso);
    expect(next.wip[0]?.completed).toBe(true);
  });
});
