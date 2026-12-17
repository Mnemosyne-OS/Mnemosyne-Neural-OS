// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useCallback, useEffect, useState } from 'react';

export interface SetupTodoItem {
  step:      string;
  label:     string;
  createdAt: string;
}

export interface SetupTodo {
  pending: SetupTodoItem[];
  note?:   string;
}

interface UseSetupTodoResult {
  /** Items still to complete (empty if setup is done or there is no todo) */
  pending:      SetupTodoItem[];
  /** Number of pending items */
  count:        number;
  /** true once the initial load is done */
  loaded:       boolean;
  /**
   * Removes a step (from the list at once, then from the profile). Resolves
   * once main answered: true when the step is out of the list, false when it
   * is back in it (main did not drop it, and the list shows the profile again).
   */
  dismissStep:  (step: string) => Promise<boolean>;
  /** Manual reload */
  reload:       () => void;
}

/**
 * The one list every mounted instance shows.
 *
 * 2026-11-14, setup-todo-stale-never-clears: the rail badge (SettingsContent)
 * and the page (SetupTodoPage) each held their own copy, read once at mount.
 * Removing the last step on the page left the rail entry and its orange dot
 * standing until Settings was reopened. One module-level list, and every
 * instance re-renders when it changes.
 */
let shared: SetupTodo | null = null;
const listeners = new Set<(todo: SetupTodo | null) => void>();

function publish(next: SetupTodo | null): void {
  shared = next;
  for (const listener of listeners) listener(next);
}

/**
 * The steps the profile holds: null when it holds none, undefined when it could
 * not be read. Never throws.
 */
async function readTodo(): Promise<SetupTodo | null | undefined> {
  try {
    const profile = await window.mnemo.profile.get() as Record<string, unknown> | null;
    const raw = profile?._setupTodo as SetupTodo | undefined;
    return raw?.pending?.length ? raw : null;
  } catch (err) {
    console.error('[useSetupTodo] failed to load profile setup todo:', err);
    return undefined;
  }
}

/**
 * Reads `_setupTodo` from the profile and exposes the deferred steps.
 *
 * Called from:
 *  - SettingsContent.tsx → notification badge in the sidebar
 *  - SetupTodoPage.tsx → full list of steps left to finalize
 *
 * Each instance reads the profile on mount (so a reopened Settings sees what
 * changed on disk), and every instance shares what was read: a step removed
 * on the page leaves the rail at the same moment.
 *
 * Second pass (2026-11-14): a read that fails publishes nothing. It used to
 * publish an empty list, which emptied the rail of every instance while the
 * steps were still on disk (they came back at the next opening).
 */
export function useSetupTodo(): UseSetupTodoResult {
  const [todo,   setTodo]   = useState<SetupTodo | null>(shared);
  const [loaded, setLoaded] = useState(false);

  // Subscribed BEFORE the first load below resolves (effects run in order),
  // and synced once in case another instance published between render and here.
  useEffect(() => {
    listeners.add(setTodo);
    setTodo(shared);
    return () => { listeners.delete(setTodo); };
  }, []);

  const load = useCallback(async () => {
    const onDisk = await readTodo();
    // A failed read is not an empty list: the other instances keep what they show.
    if (onDisk !== undefined) publish(onDisk);
    setLoaded(true);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const dismissStep = useCallback(async (step: string): Promise<boolean> => {
    // Immediate optimistic update, seen by every instance (the rail included).
    const prev = shared;
    const remaining = prev ? prev.pending.filter(p => p.step !== step) : [];
    publish(prev && remaining.length ? { ...prev, pending: remaining } : null);
    // Persist via IPC
    try {
      const kept = await window.mnemo.profile.clearSetupTodoStep(step);
      if (kept !== false) return true;
      // `false` is main refusing (no profile, or no such list): what is on disk wins.
      console.error('[useSetupTodo] the profile did not drop the step, reloading:', step);
    } catch (err) {
      console.error('[useSetupTodo] failed to persist dismissed step, reloading:', err);
    }
    // Rollback: the optimistic update above must not stand on top of a write
    // that did not happen. What the profile holds wins; when it cannot be read
    // either, the list as it was before the click comes back.
    const onDisk = await readTodo();
    const now = onDisk === undefined ? prev : onDisk;
    publish(now);
    // Gone from the profile after all (a write whose answer was lost) is gone.
    return !now?.pending.some(p => p.step === step);
  }, []);

  return {
    pending:     todo?.pending ?? [],
    count:       todo?.pending?.length ?? 0,
    loaded,
    dismissStep,
    reload:      load,
  };
}
