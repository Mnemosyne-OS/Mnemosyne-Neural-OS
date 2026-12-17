// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoVaultSync — the widget's own vault, and the document it keeps there.
 *
 * Design by Tony, 2026-09-07: *"on pose un coffre au widget … je pense même que
 * tous les prochains, même petits, vont avoir leur petit coffre, pas accessible
 * dans l'UX, un coffre de stockage"*. The mechanism already existed for
 * cartridges (doc 58, app sandbox vaults, `app-<slug>`, shipped 2026-07-15);
 * this is the first WIDGET to use it.
 *
 * ## Why it is a document and not the JSON
 *
 * `todoVaultMirror` explains that at length. Short version: 32 KB of ids and
 * epochs retrieves on nothing, and a readable page retrieves on the words a
 * person types.
 *
 * ## Why it is OPT-IN, and stays off until someone says otherwise
 *
 * This writes a real file into the user's vault root and registers a folder for
 * watching. Turning on a To-do widget does not say "and index my backlog into
 * my memory" — the same reasoning as the document-image extractor (doc 86 §19),
 * which is a switch for exactly this reason. Default OFF, and the switch lives
 * in the widget's own list manager, where a person can find it again.
 *
 * ## 🚨 The churn control is byte comparison, and it is the whole design
 *
 * Every tick of a checkbox rewrites `todo_widget.json`. If this mirrored every
 * one of those it would re-embed a document per tick. So it compares the BODY it
 * is about to write against the body it last wrote, and writes nothing when they
 * are equal. `renderTodoMirror` is deterministic precisely so that comparison
 * means something. The timestamp lives in front matter, outside the compared
 * body, or every render would differ and the guard would never fire.
 *
 * On top of that, a quiet period: a burst of five ticks is one write.
 *
 * @module widgets/todo/todoVaultSync
 */
import { useEffect, useState } from 'react';
import type { TodoData } from './todoShared';
// 🪤 Pulled with `import()`, not statically. This module is eager - it carries
// the switch the widget reads and the hook the canvas mounts - and the To-do is
// the only eager widget, so a static import would put the whole document
// renderer into the first paint of every window for a feature that is OFF by
// default (`bootImportsDrift.test.ts`).

/** The app id the sandbox vault is derived from — folder `app-todo-widget`. */
export const TODO_APP_ID = 'todo-widget';
export const MIRROR_FILENAME = 'todo';
/** Quiet period before a burst of changes becomes one write. */
export const SYNC_QUIET_MS = 45_000;

const PREF_KEY = 'mnemo_todo_vault_mirror';
const PREF_EVENT = 'mnemo:todo-mirror-pref';

/**
 * Whether the widget keeps a document in its own vault.
 *
 * 🎭 Anything unreadable is OFF. This is localStorage; another build or a person
 * with the devtools open can have written anything into it, and the only safe
 * reading of a value we do not understand is "do not write files into someone's
 * vault".
 */
export function readMirrorEnabled(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) === '1';
  } catch (err) {
    console.warn('[TodoVaultSync] stored preference unreadable:', err);
    return false;
  }
}

export function writeMirrorEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(PREF_KEY, on ? '1' : '0');
  } catch (err) {
    console.warn('[TodoVaultSync] preference could not be saved:', err);
  }
  window.dispatchEvent(new Event(PREF_EVENT));
}

/** The switch, for the list manager. */
export function useMirrorEnabled(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readMirrorEnabled);
  useEffect(() => {
    const sync = () => setOn(readMirrorEnabled());
    window.addEventListener(PREF_EVENT, sync);
    return () => window.removeEventListener(PREF_EVENT, sync);
  }, []);
  return [on, writeMirrorEnabled];
}

export type SyncOutcome =
  /** The body was identical to the last one written. Nothing touched the disk. */
  | { ok: true; wrote: false; reason: 'unchanged' }
  | { ok: true; wrote: true; path: string; watched: boolean }
  | { ok: false; error: string };

/** The last body written in this session, so an unchanged backlog costs nothing. */
let lastBody: string | null = null;

/** Test seam, and what a switched-off mirror resets so it re-writes when re-armed. */
export function resetMirrorMemory(): void {
  lastBody = null;
}

/**
 * Writes the document, if it would say anything new.
 *
 * Two host calls, in order, and both can fail in ways worth reading:
 *  - `ensureAppSandbox` derives the vault from the app id. It is idempotent, so
 *    it is called every time rather than remembered: a vault the human deleted
 *    comes back rather than turning every later write into a silent failure.
 *  - `write_note_to_vault` writes the file AND registers its folder for
 *    watching. `watched: false` is reported, not swallowed: the file is on disk
 *    either way, but only a watched one ever becomes memory.
 */
export async function syncTodoMirror(
  data: TodoData,
  t: (key: string) => string,
  now: number = Date.now(),
): Promise<SyncOutcome> {
  const { renderTodoMirror, todoMirrorDocument } = await import('./todoVaultMirror');
  const body = renderTodoMirror(data, t);
  if (body === lastBody) return { ok: true, wrote: false, reason: 'unchanged' };

  const vault = window.mnemo?.vault;
  const capability = window.mnemo?.capability;
  if (!vault?.ensureAppSandbox || !capability?.run) {
    return { ok: false, error: 'HOST_TOO_OLD' };
  }

  const sandbox = await vault.ensureAppSandbox(TODO_APP_ID);
  if (!sandbox?.success || !sandbox.vault) {
    return { ok: false, error: sandbox?.error ?? 'SANDBOX_FAILED' };
  }

  const res = await capability.run('write_note_to_vault', {
    vaultId: sandbox.vault,
    subdir: '',
    filename: MIRROR_FILENAME,
    content: todoMirrorDocument(data, t, now),
  });
  if (!res?.success || !res.data) {
    return { ok: false, error: res?.error ?? 'WRITE_FAILED' };
  }

  // Only remembered on a WRITE that succeeded. Remembering it earlier would
  // make one failed write silence every retry until the backlog changed again.
  lastBody = body;
  const { path, watched } = res.data as { path: string; watched?: boolean };
  return { ok: true, wrote: true, path, watched: watched === true };
}

/**
 * Keeps the document in step with the store, for the life of the canvas.
 *
 * 🚨 Mounted on the canvas layer, not in the widget: the backlog changes from
 * the pinned cards and from the agent doors too, and a mirror that only tracked
 * changes made while the To-do WINDOW was open would be a document that is
 * silently wrong the rest of the time.
 *
 * @param data - The store's current value; a new identity means it changed.
 * @param ready - The store has actually READ the file. Nothing is mirrored from
 *   an empty in-memory value: that would write "nothing open in any list" over
 *   a real backlog the moment the disk was slow.
 */
export function useTodoVaultMirror(
  data: TodoData,
  ready: boolean,
  t: (key: string) => string,
): void {
  const [enabled] = useMirrorEnabled();
  useEffect(() => {
    if (!enabled || !ready) return;
    const timer = setTimeout(() => {
      void syncTodoMirror(data, t).then(
        out => {
          if (!out.ok) {
            console.warn(`[TODO-MIRROR] not written: ${out.error}`);
            return;
          }
          if (!out.wrote) return;
          console.info(`[TODO-MIRROR] wrote ${out.path}`
            + (out.watched ? '' : ' — the folder is NOT being watched, so it will not become memory'));
        },
        err => console.error('[TODO-MIRROR] sync failed:', err),
      );
    }, SYNC_QUIET_MS);
    // Project rule 10: every effect that arms something disarms it. A burst of
    // ticks re-arms this timer and produces ONE write.
    return () => clearTimeout(timer);
  }, [enabled, ready, data, t]);
}
