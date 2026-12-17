// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCalendarSources — the Agenda window's ICS subscriptions and CalDAV
 * accounts (doc 168 lot 4): the list, a sync on open and every 15 minutes
 * while the window is open, the pending CalDAV edits sent shortly after a
 * change, and add / remove / switch.
 *
 * Closed, the Agenda reads no calendar (the doc 153 rule for Google).
 *
 * @module widgets/agenda/useCalendarSources
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { pendingCaldav, pushPendingCaldav, syncExternalSources, syncOneSource, type SourceSyncResult } from './agendaExternalSync';
import type { AgendaEvent } from './agendaShared';
import { PUSH_DEBOUNCE_MS } from './useGoogleCalendar';

export const SOURCES_SYNC_INTERVAL_MS = 15 * 60_000;
/** CalDAV discovery walks three PROPFINDs; main bounds each at 15 s. */
const ADD_TIMEOUT_MS = 60_000;

export interface CalendarSourcesState {
  /** Null while the list is being read. */
  sources: CalendarSourceDTO[] | null;
  /** A refusal of the list itself. */
  listError: string | null;
  syncing: boolean;
  /** The last sync of each source, by id. */
  results: Record<string, SourceSyncResult>;
}

export interface CalendarSourcesApi extends CalendarSourcesState {
  add: (req: Parameters<typeof window.mnemo.calendarSources.add>[0]) => Promise<{ ok: true } | { ok: false; error: string }>;
  remove: (id: string) => Promise<string | null>;
  update: (req: Parameters<typeof window.mnemo.calendarSources.update>[0]) => Promise<string | null>;
  syncNow: () => Promise<void>;
}

/** A thrown error as a code, logged by its name (a TypeError must not pass for « network » unseen). */
function codeOf(err: unknown, what: string): string {
  const code = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
  console.warn('[AgendaExternal]', what, 'failed:', code, err instanceof Error ? err.name : 'error');
  return code;
}

/**
 * Refusals only the person can lift. 🚨 A source that answered one is NOT
 * re-read every 15 minutes: retrying a refused iCloud password on a timer is
 * how an Apple ID gets locked. It is read again when the person acts on it
 * (the refresh button, its switch, its calendars) — the Google rule for an
 * expired sign-in (useGoogleCalendar).
 */
const NEEDS_PERSON = new Set(['AUTH_FAILED', 'SECRET_UNREADABLE', 'ENCRYPTION_UNAVAILABLE']);

/**
 * The setter and refs every source step writes through. All of them keep
 * their identity for the life of the hook, so the kit is made once and the
 * callbacks built on it keep theirs.
 */
interface SourcesKit {
  setState: Dispatch<SetStateAction<CalendarSourcesState>>;
  alive: { current: boolean };
  busy: { current: boolean };
  sourcesRef: { current: CalendarSourceDTO[] };
  stalled: { current: Set<string> };
}

type Patch = (p: Partial<CalendarSourcesState>) => void;

/** The Agenda window's other calendars: the list, the syncs, and the gestures on them. */
export function useCalendarSources(agendaStatus: string, events: readonly AgendaEvent[] = []): CalendarSourcesApi {
  const [state, setState] = useState<CalendarSourcesState>({ sources: null, listError: null, syncing: false, results: {} });
  const alive = useRef(true);
  const busy = useRef(false);
  const sourcesRef = useRef<CalendarSourceDTO[]>([]);
  /** Sources stopped on a refusal only the person can lift (NEEDS_PERSON). */
  const stalled = useRef(new Set<string>());
  const enabled = agendaStatus === 'ready';
  const [kit] = useState<SourcesKit>(() => ({ setState, alive, busy, sourcesRef, stalled }));

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const patch = useCallback((p: Partial<CalendarSourcesState>) => {
    if (alive.current) setState(s => ({ ...s, ...p }));
  }, []);

  const readList = useCallback((): Promise<CalendarSourceDTO[]> => readSourceList(kit, patch), [kit, patch]);

  /** `byPerson`: a gesture of the person, which lifts a stall; the timer does not. */
  const syncAll = useCallback((byPerson = true) => syncAllSources(kit, patch, readList, byPerson), [kit, patch, readList]);

  useEffect(() => {
    if (!enabled) return;
    void syncAll(false);
    const timer = setInterval(() => { if (!busy.current) void syncAll(false); }, SOURCES_SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [enabled, syncAll]);

  // A CalDAV edit made here is sent shortly after the last change.
  const pending = pendingCaldav(events).length;
  useEffect(() => {
    if (!enabled || pending === 0) return;
    const timer = setTimeout(() => {
      void pushPendingCaldav().then(res => {
        if (res.failed > 0) console.warn('[AgendaExternal] pending edits not accepted:', res.failed, res.lastError);
      });
    }, PUSH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [enabled, pending, events]);

  const add = useCallback<CalendarSourcesApi['add']>((req) => addSource(kit, patch, req), [kit, patch]);

  const remove = useCallback(async (id: string) => {
    try {
      const res = await withDeadlineCode(window.mnemo.calendarSources.remove({ id }), 'TIMEOUT');
      if (!res?.success) return res?.error ?? 'NETWORK';
      await readList();
      return null;
    } catch (err) {
      return codeOf(err, 'remove');
    }
  }, [readList]);

  const update = useCallback<CalendarSourcesApi['update']>(async (req) => {
    try {
      const res = await withDeadlineCode(window.mnemo.calendarSources.update(req), 'TIMEOUT');
      if (!res?.success) return res?.error ?? 'NETWORK';
      await syncAll();
      return null;
    } catch (err) {
      return codeOf(err, 'update');
    }
  }, [syncAll]);

  return { ...state, add, remove, update, syncNow: () => syncAll(true) };
}

/** Reads the list of sources; a refusal is said and leaves an empty list. */
async function readSourceList(kit: SourcesKit, patch: Patch): Promise<CalendarSourceDTO[]> {
  try {
    const res = await withDeadlineCode(window.mnemo.calendarSources.list(), 'TIMEOUT');
    if (!res?.success || !res.data) {
      patch({ listError: res?.error ?? 'NETWORK', sources: [] });
      return [];
    }
    kit.sourcesRef.current = res.data;
    patch({ sources: res.data, listError: null });
    return res.data;
  } catch (err) {
    patch({ listError: codeOf(err, 'list'), sources: [] });
    return [];
  }
}

/** `byPerson`: a gesture of the person, which lifts a stall; the timer does not. */
async function syncAllSources(kit: SourcesKit, patch: Patch, readList: () => Promise<CalendarSourceDTO[]>, byPerson: boolean): Promise<void> {
  if (kit.busy.current) return;
  if (byPerson) kit.stalled.current.clear();
  kit.busy.current = true;
  patch({ syncing: true });
  try {
    const list = await readList();
    const due = list.filter(s => !kit.stalled.current.has(s.id));
    if (due.some(s => s.enabled)) {
      const results = await syncExternalSources(due);
      noteStalls(kit.stalled.current, results);
      if (kit.alive.current) kit.setState(s => ({ ...s, results: { ...s.results, ...Object.fromEntries(results.map(r => [r.id, r])) } }));
    }
  } finally {
    kit.busy.current = false;
    patch({ syncing: false });
  }
}

/** Stops a source on a refusal only the person can lift; any other answer lifts its stop. */
function noteStalls(stalled: Set<string>, results: SourceSyncResult[]): void {
  for (const r of results) {
    if (!r.ok && r.error && NEEDS_PERSON.has(r.error)) stalled.add(r.id);
    else stalled.delete(r.id);
  }
}

/** Adds a source, then syncs it at once. */
async function addSource(
  kit: SourcesKit,
  patch: Patch,
  req: Parameters<typeof window.mnemo.calendarSources.add>[0],
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await withDeadlineCode(window.mnemo.calendarSources.add(req), 'TIMEOUT', ADD_TIMEOUT_MS);
    if (!res?.success || !res.data) return { ok: false, error: res?.error ?? 'NETWORK' };
    const source = res.data;
    const list = [...kit.sourcesRef.current, source];
    kit.sourcesRef.current = list;
    patch({ sources: list });
    // The new calendar shows at once, not at the next interval.
    const result = await syncOneSource(source);
    if (kit.alive.current) kit.setState(s => ({ ...s, results: { ...s.results, [source.id]: result } }));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: codeOf(err, 'add') };
  }
}
