// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The widget's own vault: the document it writes, and the guard that stops it
 * writing one per checkbox tick.
 *
 * The rules that matter here are all about restraint. It must be OFF unless
 * someone said otherwise, it must not write when it has nothing new to say, it
 * must not remember a write that failed, and it must never describe a backlog
 * it has not actually read.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderTodoMirror, todoMirrorDocument, MAX_ARCHIVE_LINES } from './todoVaultMirror';
import {
  syncTodoMirror, resetMirrorMemory, readMirrorEnabled, writeMirrorEnabled,
  TODO_APP_ID, MIRROR_FILENAME,
} from './todoVaultSync';
import { emptyTodoData, type ArchivedTask, type Task, type TodoData } from './todoShared';

const t = (key: string) =>
  ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

const AT = Date.UTC(2026, 5, 15, 10, 0, 0);

function task(id: string, text: string, extra: Partial<Task> = {}): Task {
  return { id, text, completed: false, ...extra };
}

function data(over: Partial<TodoData> = {}): TodoData {
  return {
    ...emptyTodoData(),
    wip: [task('t1', 'Appeler la banque'), task('t2', 'Finir le rapport')],
    ...over,
  };
}

const mockFn = (f: unknown) => f as ReturnType<typeof vi.fn>;

function hostSaysOk() {
  mockFn(window.mnemo.vault.ensureAppSandbox).mockResolvedValue({ success: true, vault: 'APP-TODO-WIDGET' });
  mockFn(window.mnemo.capability.run).mockResolvedValue({
    success: true, data: { path: 'C:/vault/app-todo-widget/todo.md', watched: true },
  });
}

beforeEach(() => {
  resetMirrorMemory();
  vi.clearAllMocks();
  try { window.localStorage.clear(); } catch { /* jsdom always has it */ }
});

describe('renderTodoMirror', () => {
  it('writes the open tasks as sentences under their list names', () => {
    const out = renderTodoMirror(data(), t);
    expect(out).toMatch(/### En cours/);
    expect(out).toMatch(/- Appeler la banque/);
  });

  it('carries the archive with its DATES — the half the live block cannot have', () => {
    const archive: ArchivedTask[] = [
      { task: task('old', 'Envoyer la facture', { completed: true }), cat: 'wip', at: AT },
    ];
    const out = renderTodoMirror(data({ archive }), t);
    expect(out).toMatch(/## Finished and tidied away/);
    expect(out).toMatch(/- 2026-06-15 — Envoyer la facture \(En cours\)/);
  });

  // 🎭 A record that does not say WHEN says nothing about when. It never
  // borrows the day the file happened to be written.
  it('an archived entry with no date carries no date', () => {
    const archive: ArchivedTask[] = [{ task: task('old', 'sans date'), cat: 'wip' }];
    const out = renderTodoMirror(data({ archive }), t);
    expect(out).toMatch(/- sans date \(En cours\)/);
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2} — sans date/);
  });

  it('an archived entry from a list that is gone keeps its key, never another name', () => {
    const archive: ArchivedTask[] = [{ task: task('old', 'orpheline'), cat: 'c-vanished', at: AT }];
    expect(renderTodoMirror(data({ archive }), t)).toMatch(/orpheline \(c-vanished\)/);
  });

  it('separates finished-in-place from tidied-away — they are different states', () => {
    const out = renderTodoMirror(
      data({ perso: [task('p1', 'Acheter du pain', { completed: true, completedAt: AT })] }), t);
    expect(out).toMatch(/## Finished, still in their list/);
    expect(out).toMatch(/- Acheter du pain — Perso, finished 2026-06-15/);
  });

  it('says when it cut the archive rather than letting it read as the whole history', () => {
    const archive: ArchivedTask[] = Array.from({ length: MAX_ARCHIVE_LINES + 3 }, (_, i) => ({
      task: task(`a${i}`, `fini ${i}`), cat: 'wip', at: AT,
    }));
    const out = renderTodoMirror(data({ archive }), t);
    expect(out).toMatch(/3 older finished tasks are in the widget's archive and not in this document/);
  });

  it('an empty backlog says so instead of writing an empty section', () => {
    expect(renderTodoMirror(emptyTodoData(), t)).toMatch(/Nothing open in any list/);
  });

  /**
   * 🚨 The churn control depends on this and on nothing else.
   *
   * 🪤 The clock has to MOVE between the two renders. The first version of this
   * case rendered twice in a row, and a mutant that put `Date.now()` straight
   * into the body SURVIVED it: two calls in the same millisecond return the
   * same number, so the test could not see the very thing it was named after.
   */
  it('is DETERMINISTIC: the same backlog renders the same bytes, an hour apart', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(AT));
      const first = renderTodoMirror(data(), t);
      vi.setSystemTime(new Date(AT + 3_600_000));
      expect(renderTodoMirror(data(), t)).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the only timestamp OUT of the body, in the front matter', () => {
    const a = todoMirrorDocument(data(), t, AT);
    const b = todoMirrorDocument(data(), t, AT + 60_000);
    expect(a).not.toBe(b);
    // ...and the difference is the front matter alone.
    expect(a.split('---\n\n')[1]).toBe(b.split('---\n\n')[1]);
  });
});

describe('the switch', () => {
  it('is OFF until someone says otherwise', () => {
    expect(readMirrorEnabled()).toBe(false);
  });

  it('remembers a yes and a no', () => {
    writeMirrorEnabled(true);
    expect(readMirrorEnabled()).toBe(true);
    writeMirrorEnabled(false);
    expect(readMirrorEnabled()).toBe(false);
  });

  // 🎭 localStorage is writable by another build and by anyone with the
  // devtools open. A value we do not understand cannot mean "write files into
  // this person's vault".
  it('reads anything it does not understand as OFF', () => {
    window.localStorage.setItem('mnemo_todo_vault_mirror', 'yes please');
    expect(readMirrorEnabled()).toBe(false);
  });
});

describe('syncTodoMirror', () => {
  it('asks for the widget\'s own sandbox and writes ONE named file into it', async () => {
    hostSaysOk();
    const out = await syncTodoMirror(data(), t, AT);
    expect(out).toMatchObject({ ok: true, wrote: true, watched: true });
    expect(window.mnemo.vault.ensureAppSandbox).toHaveBeenCalledWith(TODO_APP_ID);
    const [cap, args] = mockFn(window.mnemo.capability.run).mock.calls[0] as [string, Record<string, unknown>];
    expect(cap).toBe('write_note_to_vault');
    expect(args.vaultId).toBe('APP-TODO-WIDGET');
    expect(args.filename).toBe(MIRROR_FILENAME);
    expect(String(args.content)).toMatch(/Appeler la banque/);
  });

  // 🚨 The whole reason the renderer is deterministic: every checkbox tick
  // rewrites todo_widget.json, and mirroring each one would re-embed a document
  // per tick.
  it('writes NOTHING when the backlog would say the same thing', async () => {
    hostSaysOk();
    await syncTodoMirror(data(), t, AT);
    const again = await syncTodoMirror(data(), t, AT + 60_000);
    expect(again).toEqual({ ok: true, wrote: false, reason: 'unchanged' });
    expect(window.mnemo.capability.run).toHaveBeenCalledTimes(1);
  });

  it('writes again as soon as the backlog actually changes', async () => {
    hostSaysOk();
    await syncTodoMirror(data(), t, AT);
    await syncTodoMirror(data({ wip: [task('t1', 'Appeler la banque')] }), t, AT);
    expect(window.mnemo.capability.run).toHaveBeenCalledTimes(2);
  });

  // A failed write that was remembered would silence every retry until the
  // backlog happened to change again.
  it('does not remember a write that failed', async () => {
    mockFn(window.mnemo.vault.ensureAppSandbox).mockResolvedValue({ success: true, vault: 'APP-TODO-WIDGET' });
    mockFn(window.mnemo.capability.run).mockResolvedValue({ success: false, error: 'DISK_FULL' });
    expect(await syncTodoMirror(data(), t, AT)).toMatchObject({ ok: false, error: 'DISK_FULL' });

    hostSaysOk();
    expect(await syncTodoMirror(data(), t, AT)).toMatchObject({ ok: true, wrote: true });
  });

  it('reports a sandbox it could not get rather than writing anywhere else', async () => {
    mockFn(window.mnemo.vault.ensureAppSandbox).mockResolvedValue({ success: false, error: 'VAULT_DIR_CONFLICT' });
    expect(await syncTodoMirror(data(), t, AT)).toMatchObject({ ok: false, error: 'VAULT_DIR_CONFLICT' });
    expect(window.mnemo.capability.run).not.toHaveBeenCalled();
  });

  // The file is on disk either way; only a WATCHED one ever becomes memory, so
  // the difference is reported instead of swallowed.
  it('says when the folder is not being watched', async () => {
    mockFn(window.mnemo.vault.ensureAppSandbox).mockResolvedValue({ success: true, vault: 'APP-TODO-WIDGET' });
    mockFn(window.mnemo.capability.run).mockResolvedValue({
      success: true, data: { path: 'C:/vault/app-todo-widget/todo.md', watched: false },
    });
    expect(await syncTodoMirror(data(), t, AT)).toMatchObject({ ok: true, wrote: true, watched: false });
  });
});
