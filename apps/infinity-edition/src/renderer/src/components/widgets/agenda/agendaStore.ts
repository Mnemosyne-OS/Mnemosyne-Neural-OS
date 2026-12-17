// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaStore — the one place `agenda_widget.json` is read and written.
 *
 * Same shape as todoStore, for the same reason: the alarm engine needs the
 * events whether or not the widget window is open, so there is one
 * in-memory copy — a module singleton with the subscribe idiom the canvas
 * already uses everywhere (todoStore, useOrnaments, canvasPan) — a custom
 * event plus a hook.
 *
 * 🚨 A MUTATION BEFORE THE FIRST LOAD IS REFUSED. The in-memory value starts
 * empty, and writing that empty value to disk would be the shortest path
 * from "the vault was slow to answer" to "all my appointments are gone."
 * Callers get `false` and nothing is written.
 *
 * 🚨 A FILE WE CANNOT READ AS AN AGENDA FILE IS LEFT ALONE. A parse failure
 * or an unrecognised shape is an ERROR the widget shows, and the bytes stay
 * where they are — never overwritten with defaults.
 *
 * @module widgets/agenda/agendaStore
 */
import { useState, useEffect } from 'react';
import { emptyAgendaData, normalizeAgendaData, type AgendaData } from './agendaShared';

const FILE_NAME = 'agenda_widget.json';
const CHANGE_EVENT = 'mnemo:agenda-changed';
/** Safety net over the IPC round-trip (project rule 9). */
const IO_TIMEOUT_MS = 15_000;
/**
 * The one refusal `dialog:readFile` answers for a file that is not there
 * (main/ipc/displayHandlers.ts). Every OTHER refusal — locked (EBUSY), denied
 * (EPERM/EACCES), too large, path outside the home — is a file that EXISTS and
 * could not be read, and the bytes stay where they are.
 */
const ABSENT_FILE_ERROR = 'File does not exist';

export type AgendaStatus = 'idle' | 'loading' | 'ready' | 'noVault' | 'error';
export type SaveState = null | 'saving' | 'saved' | 'error';

interface StoreState {
  data: AgendaData;
  status: AgendaStatus;
  error: string | null;
  save: SaveState;
  path: string | null;
}

let state: StoreState = {
  data: emptyAgendaData(),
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
 * 🚨 `reloadAgenda` drops `inFlight` on purpose so its own read is not
 * deduplicated away — which means a reload pressed during a slow boot read
 * leaves TWO reads racing, and whichever answers LAST wins. Without this
 * counter that is the older one often enough to matter: the reload button
 * would show the file as it was before the reload. Every publish below is
 * gated on still being the newest read; a superseded one finishes in silence.
 */
let generation = 0;

function publish(patch: Partial<StoreState>): void {
  state = { ...state, ...patch };
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function readAgendaState(): StoreState {
  return state;
}

export function readAgenda(): AgendaData {
  return state.data;
}

/** Test seam: drop everything the store remembers between cases. */
export function resetAgendaStore(): void {
  if (savedTimer) { clearTimeout(savedTimer); savedTimer = null; }
  inFlight = null;
  // Bumped too, so a read still in flight from the previous case cannot
  // publish into the next one.
  generation += 1;
  state = { data: emptyAgendaData(), status: 'idle', error: null, save: null, path: null };
}

function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), IO_TIMEOUT_MS)),
  ]);
}

/**
 * Loads the file, resolving its path from the vault configuration.
 *
 * Concurrent callers share the one read in flight — the widget and the
 * canvas alarm engine can both mount at boot, and two reads racing to write
 * defaults into a missing file is exactly the kind of thing that ships.
 */
export function loadAgenda(): Promise<void> {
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
        mine({ status: 'noVault', path: null, data: emptyAgendaData() });
        return;
      }
      const path = `${root}/${FILE_NAME}`;
      const res = await withTimeout(window.mnemo.dialog.readFile(path), 'READ');
      if (!res.success && res.error !== ABSENT_FILE_ERROR) {
        // 🚨 NOT absent: the file is there and could not be read (locked by
        // another program, permission denied, over the size cap…). This used
        // to fall into the first-run branch below and write an EMPTY calendar
        // over a file full of appointments — the exact loss the header
        // promises never happens. An unreadable file is an error, shown.
        console.error('[AgendaStore] agenda_widget.json could not be read — left untouched:', res.error);
        mine({ status: 'error', path, error: res.error ?? 'READ_FAILED' });
        return;
      }
      if (!res.success) {
        // Absent is the normal first run: create it with an empty calendar.
        const fresh = emptyAgendaData();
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
        console.error('[AgendaStore] agenda_widget.json is not valid JSON:', err);
        mine({ status: 'error', path, error: 'PARSE' });
        return;
      }
      const data = normalizeAgendaData(parsed);
      if (!data) {
        console.error('[AgendaStore] agenda_widget.json does not look like an agenda file — left untouched');
        mine({ status: 'error', path, error: 'SHAPE' });
        return;
      }
      mine({ status: 'ready', path, data, error: null });
    } catch (err) {
      console.error('[AgendaStore] load failed:', err);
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
export function reloadAgenda(): Promise<void> {
  inFlight = null;
  return loadAgenda();
}

/**
 * Applies a change and writes it.
 *
 * The in-memory value updates first so the UI never lags a keystroke behind
 * the disk; a failed write does NOT roll it back — it raises the save state
 * to 'error', which the widget shows and does not clear on a timer.
 *
 * @returns false when nothing was written: no file yet, or the change was a no-op.
 */
export async function mutateAgenda(fn: (data: AgendaData) => AgendaData): Promise<boolean> {
  if (state.status !== 'ready' || !state.path) return false;
  const next = fn(state.data);
  if (next === state.data) return false;
  if (savedTimer) { clearTimeout(savedTimer); savedTimer = null; }
  publish({ data: next, save: 'saving' });
  const path = state.path;
  try {
    const res = await withTimeout(
      window.mnemo.dialog.writeFile(path, JSON.stringify(next, null, 2)),
      'WRITE',
    );
    if (!res.success) {
      console.error('[AgendaStore] write refused:', res.error);
      publish({ save: 'error' });
      return false;
    }
    publish({ save: 'saved' });
    savedTimer = setTimeout(() => {
      savedTimer = null;
      if (state.save === 'saved') publish({ save: null });
    }, 1500);
    return true;
  } catch (err) {
    console.error('[AgendaStore] write failed:', err);
    publish({ save: 'error' });
    return false;
  }
}

/**
 * Clears an appointment's « not sent yet » mark (doc 168 §6), but only if no
 * newer edit came in meanwhile: the mark is compared, never just deleted, so
 * an edit made while its predecessor was on the wire is still sent.
 */
export async function clearSyncMark(eventId: string, mark: number | undefined): Promise<boolean> {
  return mutateAgenda((data) => {
    const i = data.events.findIndex(e => e.id === eventId);
    const cur = i >= 0 ? data.events[i] : undefined;
    if (!cur || cur.syncPending !== mark) return data;
    const { syncPending: _p, ...rest } = cur;
    const events = data.events.slice();
    events[i] = rest;
    return { ...data, events };
  });
}

/** Subscribe to the store. Every consumer re-renders on any change — the
 *  file holds tens of events, not thousands, and one source of truth is
 *  worth more here than a selector layer. */
export function useAgendaStore(): StoreState & { reload: () => Promise<void> } {
  const [snapshot, setSnapshot] = useState<StoreState>(readAgendaState);

  useEffect(() => {
    const sync = () => setSnapshot(readAgendaState());
    window.addEventListener(CHANGE_EVENT, sync);
    if (state.status === 'idle') void loadAgenda();
    else sync();
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  return { ...snapshot, reload: reloadAgenda };
}
