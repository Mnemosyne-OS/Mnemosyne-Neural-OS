// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoStore — the one place `todo_widget.json` is read and written.
 *
 * The widget used to own the file alone. It cannot any more: a pinned task is a
 * card on the CANVAS, and its alarm has to ring whether or not the widget is
 * open — so two surfaces now need the same tasks at the same instant. Two copies
 * would drift the moment one of them renamed a task, so there is one: a module
 * singleton with the subscribe idiom the canvas already uses everywhere
 * (useOrnaments, canvasPan, ornamentSelection) — a custom event plus a hook.
 *
 * 🚨 A MUTATION BEFORE THE FIRST LOAD IS REFUSED. The in-memory value starts
 * empty, and writing that empty value to disk would be the shortest possible
 * path from "the vault was slow to answer" to "all my tasks are gone". Callers
 * get `false` and nothing is written.
 *
 * 🚨 A FILE WE CANNOT READ AS A TODO FILE IS LEFT ALONE. The old widget wrote
 * defaults over anything that failed to parse. If the vault root ever resolves
 * somewhere unexpected, that is a document eaten in silence — so a parse failure
 * is now an ERROR the widget shows, and the bytes stay where they are.
 */
import { useState, useEffect } from 'react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import {
  emptyTodoData, normalizeTodoData, emptyStats, catKeys, listOf, withList, ensureNumbers,
  type TodoData,
} from './todoShared';

const FILE_NAME = 'todo_widget.json';
const CHANGE_EVENT = 'mnemo:todo-changed';
/** Safety net over the IPC round-trip (project rule 9). */
const IO_TIMEOUT_MS = 15_000;
/**
 * The one refusal `dialog:readFile` answers for a file that is not there
 * (main/ipc/displayHandlers.ts). Every OTHER refusal — locked (EBUSY), denied
 * (EPERM/EACCES), too large, path outside the home — is a file that EXISTS and
 * could not be read, and the bytes stay where they are.
 */
const ABSENT_FILE_ERROR = 'File does not exist';

/** What the store can be in — every one of them is renderable. */
export type TodoStatus =
  /** Nothing has asked for the file yet. */
  | 'idle'
  /** The read is in flight. */
  | 'loading'
  /** The file is loaded (possibly empty, which is a perfectly good answer). */
  | 'ready'
  /** No workspace is configured yet — there is no file to have. */
  | 'noVault'
  /** The path resolved but the bytes could not be read or understood. */
  | 'error';

export type SaveState = null | 'saving' | 'saved' | 'error';

interface StoreState {
  data: TodoData;
  status: TodoStatus;
  error: string | null;
  save: SaveState;
  path: string | null;
}

let state: StoreState = {
  data: emptyTodoData(),
  status: 'idle',
  error: null,
  save: null,
  path: null,
};

let inFlight: Promise<void> | null = null;
let savedTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Which read is allowed to speak.
 *
 * 🚨 `reloadTodos` drops `inFlight` on purpose so its own read is not
 * deduplicated away — which means a reload that arrives while a boot read is
 * still out (the headless bridge's `onExternalReload`, or the widget's own
 * button) leaves TWO reads racing, and whichever answers LAST wins. Without
 * this counter that is the older one often enough to matter: a window told
 * "main wrote the file while you were starting, re-read" could end up
 * showing the file as it was BEFORE that re-read — the one thing the call
 * exists not to do. Ported from agendaStore's identical fix (58bfdef22);
 * every publish below is gated on still being the newest read, and a
 * superseded one finishes in silence.
 */
let generation = 0;

function publish(patch: Partial<StoreState>): void {
  state = { ...state, ...patch };
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function readTodoState(): StoreState {
  return state;
}

export function readTodos(): TodoData {
  return state.data;
}

/**
 * The refusal an agent door gives when a write could not even start, named
 * after the store's status (`FILE_ERROR`, `FILE_NOVAULT`, `FILE_LOADING`…) the
 * way the READ door names it.
 *
 * 🚨 Never `WRITE_FAILED` for a file the store could not read: "the disk
 * refused, retry" and "your file is unreadable, go look at it" are two
 * different next steps (doc 96, verification pass 2026-09-28). `WRITE_FAILED`
 * stays for a store that says it is ready, where it really was the write.
 */
export function refusalForStore(): string {
  return state.status === 'ready' ? 'WRITE_FAILED' : `FILE_${state.status.toUpperCase()}`;
}

/** Test seam: drop everything the store remembers between cases. */
export function resetTodoStore(): void {
  if (savedTimer) { clearTimeout(savedTimer); savedTimer = null; }
  inFlight = null;
  // Bumped too, so a read still in flight from the previous case cannot
  // publish into the next one.
  generation += 1;
  state = { data: emptyTodoData(), status: 'idle', error: null, save: null, path: null };
}

/** The house ceiling (rule 9), which also clears its timer when `p` answers first. */
function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  return withDeadlineCode(p, `${label}_TIMEOUT`, IO_TIMEOUT_MS);
}

/**
 * Loads the file, resolving its path from the vault configuration.
 *
 * Concurrent callers share the one read in flight — the widget and the canvas
 * layer both mount at boot, and two reads racing to write defaults into a
 * missing file is exactly the kind of thing that ships.
 */
export function loadTodos(): Promise<void> {
  if (inFlight) return inFlight;
  const gen = ++generation;
  /** This read is still the newest one; a superseded read says nothing. */
  const mine = (patch: Partial<StoreState>): void => { if (gen === generation) publish(patch); };
  const run = async (): Promise<void> => {
    mine({ status: 'loading', error: null });
    try {
      const cfg = await withTimeout(
        window.mnemo.vault.getConfig() as Promise<{ rootPath?: string } | null>,
        'VAULT_CONFIG',
      );
      const root = cfg?.rootPath?.replace(/\\/g, '/');
      if (!root) {
        // Not an error: a machine with no workspace yet simply has no file.
        mine({ status: 'noVault', path: null, data: emptyTodoData() });
        return;
      }
      const path = `${root}/${FILE_NAME}`;
      const res = await withTimeout(window.mnemo.dialog.readFile(path), 'READ');
      if (!res.success && res.error !== ABSENT_FILE_ERROR) {
        // 🚨 NOT absent: the file is there and could not be read (locked by
        // another program, permission denied, over the size cap…). This used
        // to fall into the first-run branch below and write an EMPTY backlog
        // over a file full of tasks. An unreadable file is an error, shown.
        console.error('[TodoStore] todo_widget.json could not be read — left untouched:', res.error);
        mine({ status: 'error', path, error: res.error ?? 'READ_FAILED' });
        return;
      }
      if (!res.success) {
        // Absent is the normal first run: create it with an empty backlog.
        const fresh = emptyTodoData();
        const wrote = await withTimeout(
          window.mnemo.dialog.writeFile(path, JSON.stringify(fresh, null, 2)),
          'WRITE',
        );
        if (!wrote.success) {
          mine({ status: 'error', path, error: wrote.error ?? 'WRITE_FAILED' });
          return;
        }
        mine({ status: 'ready', path, data: fresh, error: null });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(res.content ?? '');
      } catch (err) {
        console.error('[TodoStore] todo_widget.json is not valid JSON:', err);
        mine({ status: 'error', path, error: 'PARSE' });
        return;
      }
      const data = normalizeTodoData(parsed, Date.now());
      if (!data) {
        // Readable JSON that is not a todo file. Refusing to touch it is the
        // whole point — the previous build overwrote it here.
        console.error('[TodoStore] todo_widget.json does not look like a todo file — left untouched');
        mine({ status: 'error', path, error: 'SHAPE' });
        return;
      }
      mine({ status: 'ready', path, data, error: null });
    } catch (err) {
      console.error('[TodoStore] load failed:', err);
      mine({ status: 'error', error: err instanceof Error ? err.message : 'LOAD_FAILED' });
    } finally {
      // Only if this read still owns the slot: a superseded one clearing it
      // would hand the NEXT caller a fresh read while a newer one is already
      // running, which is how one reload turns into three.
      if (gen === generation) inFlight = null;
    }
  };
  inFlight = run();
  return inFlight;
}

/** Forces a fresh read (the widget's reload button). */
export function reloadTodos(): Promise<void> {
  inFlight = null;
  return loadTodos();
}

/**
 * Applies a change and writes it.
 *
 * The in-memory value updates first so the UI never lags a keystroke behind the
 * disk; a failed write does NOT roll it back (that would delete what the user
 * just typed) — it raises the save state to 'error', which the widget shows and
 * does not clear on a timer. What is on screen is then still theirs, and the
 * fact that the disk disagrees is on screen too.
 *
 * @returns false when nothing was written: no file yet, or the change was a no-op.
 */
export async function mutateTodos(fn: (data: TodoData) => TodoData): Promise<boolean> {
  if (state.status !== 'ready' || !state.path) return false;
  const changed = fn(state.data);
  if (changed === state.data) return false;
  // Every task written has its number (doc 170 §2): a task added a second ago
  // is « #186 » on screen, by voice and to an agent at once, not after a reload.
  const next = ensureNumbers(changed);
  if (savedTimer) { clearTimeout(savedTimer); savedTimer = null; }
  publish({ data: next, save: 'saving' });
  const path = state.path;
  try {
    const res = await withTimeout(
      window.mnemo.dialog.writeFile(path, JSON.stringify(next, null, 2)),
      'WRITE',
    );
    if (!res.success) {
      console.error('[TodoStore] write refused:', res.error);
      publish({ save: 'error' });
      return false;
    }
    publish({ save: 'saved' });
    savedTimer = setTimeout(() => {
      savedTimer = null;
      // Only clear the badge if nothing else has happened since.
      if (state.save === 'saved') publish({ save: null });
    }, 1500);
    return true;
  } catch (err) {
    console.error('[TodoStore] write failed:', err);
    publish({ save: 'error' });
    return false;
  }
}

/** Patches one task in place, wherever it lives. Untouched lists keep their
 *  identity, so a card that did not change does not re-render. */
export function patchTask(
  data: TodoData,
  taskId: string,
  patch: (task: import('./todoShared').Task) => import('./todoShared').Task,
): TodoData {
  let touched = false;
  let next: TodoData = { ...data, stats: data.stats ?? emptyStats() };
  for (const tab of catKeys(data)) {
    const list = listOf(data, tab);
    const idx = list.findIndex(t => t.id === taskId);
    const current = idx < 0 ? undefined : list[idx];
    if (!current) continue;
    const updated = patch(current);
    if (updated === current) continue;
    const copy = list.slice();
    copy[idx] = updated;
    next = withList(next, tab, copy);
    touched = true;
  }
  return touched ? next : data;
}

/** Subscribe to the store. Every consumer re-renders on any change — the file
 *  holds tens of tasks, not thousands, and one source of truth is worth more
 *  here than a selector layer. */
export function useTodoStore(): StoreState & { reload: () => Promise<void> } {
  const [snapshot, setSnapshot] = useState<StoreState>(readTodoState);

  useEffect(() => {
    const sync = () => setSnapshot(readTodoState());
    window.addEventListener(CHANGE_EVENT, sync);
    // Mounting is what asks for the file; loadTodos is idempotent and shared.
    if (state.status === 'idle') void loadTodos();
    else sync();
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  return { ...snapshot, reload: reloadTodos };
}
