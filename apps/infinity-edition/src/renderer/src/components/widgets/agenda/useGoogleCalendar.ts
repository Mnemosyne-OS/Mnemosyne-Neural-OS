// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGoogleCalendar — the Agenda window's link to Google Calendar (doc 153):
 * what the sign-in allows, a sync on open and on the button, a modest
 * interval while the window is open, and the connect gesture.
 *
 * ⚖️ No background polling beyond this window: closed, the Agenda does not
 * read Google. The interval lives and dies with the component (rule 10).
 *
 * 🎭 Three states the screen must tell apart (rule 11): still asking
 * (`checking`), a named refusal (`error` + its code), and an answer — which
 * includes « not connected », an ordinary state that offers the connect
 * button rather than an error.
 *
 * @module widgets/agenda/useGoogleCalendar
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { pendingGoogle, pushPendingGoogle, syncGoogleCalendar, type SyncResult } from './agendaGoogleSync';
import { readGoogleCalendarChoice, writeGoogleCalendarChoice } from './agendaSourcePrefs';
import type { AgendaEvent } from './agendaShared';

/** An edit is sent this long after the last change, so a drag sends one PATCH, not twenty. */
export const PUSH_DEBOUNCE_MS = 1500;

/** While the window is open, a fresh read this often. */
export const SYNC_INTERVAL_MS = 10 * 60_000;
/** The consent screen waits for the person; main gives up at 5 min. */
const CONNECT_TIMEOUT_MS = 6 * 60_000;

/**
 * `unavailable`: the local agenda could not be read (no vault, unreadable
 * file), so there is nowhere to file Google's appointments. Named, never a
 * `checking` that never ends.
 */
export type GooglePhase = 'checking' | 'unavailable' | 'disconnected' | 'connecting' | 'syncing' | 'ready' | 'error';

export interface GoogleCalendarState {
  phase: GooglePhase;
  account: CalendarAccountStateDTO | null;
  /** The last refusal's code, when phase is `error`. */
  error: string | null;
  /** The last sync that answered. */
  last: Extract<SyncResult, { ok: true }> | null;
  /**
   * The person's Google calendars (doc 168 lot 3), once read. Null = not read
   * yet or the read failed (the primary calendar is still synced).
   */
  calendars: CalendarListEntryDTO[] | null;
  /** The calendars a sync reads (agendaSourcePrefs). */
  chosen: string[];
  /** The refusal of the calendar list, when it was refused (the sync still reads what is chosen). */
  calendarsError: string | null;
}

/** The connector's words → the codes the Agenda has sentences for. */
export function connectErrorCode(error: string | undefined): string {
  const e = error ?? '';
  if (e === 'GOOGLE_NO_CLIENT') return 'NO_CLIENT';
  if (e === 'GOOGLE_CONSENT_TIMEOUT') return 'CONSENT_TIMEOUT';
  // Another consent is open (main runs one at a time): finish that one.
  if (e === 'GOOGLE_CONSENT_IN_PROGRESS') return 'CONSENT_IN_PROGRESS';
  if (e.startsWith('GOOGLE_CONSENT_') || e === 'GOOGLE_STATE_MISMATCH') return 'CONSENT_REFUSED';
  if (e === 'ENCRYPTION_UNAVAILABLE' || e === 'NETWORK_OFFLINE') return e;
  return 'CONNECT_FAILED';
}

/** The codes whose next step is a fresh consent. */
export const NEEDS_CONSENT = new Set(['NOT_CONNECTED', 'TOKEN_EXPIRED', 'SCOPE_MISSING', 'CONSENT_REFUSED', 'CONSENT_TIMEOUT']);
/** Every code with its own sentence under `agenda.google.err.*`. */
export const NAMED_GOOGLE_ERRORS = [
  'NO_CLIENT', 'NOT_CONNECTED', 'TOKEN_EXPIRED', 'SCOPE_MISSING', 'API_NOT_ENABLED', 'QUOTA_EXCEEDED',
  'RATE_LIMITED', 'TIMEOUT', 'NETWORK_OFFLINE', 'CONSENT_REFUSED', 'CONSENT_TIMEOUT',
  'ENCRYPTION_UNAVAILABLE', 'WRITE_FAILED', 'AGENDA_NOT_READY', 'CONSENT_IN_PROGRESS',
] as const;

type T = (key: string, params?: Record<string, string | number>) => string;

type Patch = (p: Partial<GoogleCalendarState>) => void;

/** What the account steps share: the hook's two flags and its writer. */
interface AccountSteps {
  busy: { current: boolean };
  stalled: { current: boolean };
  patch: Patch;
  runSync: () => Promise<void>;
  readCalendars: () => Promise<void>;
}

/** A refusal in words; an unknown code is said as the generic sentence WITH the code. */
export function googleErrorText(code: string, t: T): string {
  return (NAMED_GOOGLE_ERRORS as readonly string[]).includes(code)
    ? t(`agenda.google.err.${code}`)
    : `${t('agenda.google.err.generic')} (${code})`;
}

/**
 * The Agenda's Google Calendar state, fed by the local agenda's status: it
 * reads Google only once the local file is `ready` (somewhere to file what
 * comes in), says `unavailable` when that file cannot be read, and waits in
 * `checking` while it loads.
 *
 * 🚨 A refusal whose next step is a fresh consent (expired token, missing
 * scope) STOPS the 10-minute interval: retrying a dead token every ten
 * minutes changes nothing and fills the log. It stays on the error until the
 * person presses « Reconnecter ».
 */
export function useGoogleCalendar(agendaStatus: string, events: readonly AgendaEvent[] = []): GoogleCalendarState & {
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  sync: () => Promise<void>;
  /** Turns one Google calendar on or off for the sync, then syncs. */
  setCalendarChosen: (id: string, on: boolean) => void;
} {
  const [state, setState] = useState<GoogleCalendarState>({
    phase: 'checking', account: null, error: null, last: null, calendars: null, chosen: readGoogleCalendarChoice(), calendarsError: null,
  });
  const alive = useRef(true);
  const busy = useRef(false);
  /** Set by a refusal that only a new consent can lift. */
  const stalled = useRef(false);
  const enabled = agendaStatus === 'ready';
  const unavailable = agendaStatus === 'noVault' || agendaStatus === 'error';

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const patch = useCallback((p: Partial<GoogleCalendarState>) => {
    if (alive.current) setState((s) => ({ ...s, ...p }));
  }, []);

  const runSync = useCallback(() => syncNow(busy, stalled, patch), [patch]);

  /**
   * The person's calendar list, for the gear's switches. A failure leaves
   * the list unknown (null) and is logged; the sync still reads what is chosen.
   */
  const readCalendars = useCallback(() => readCalendarList(patch), [patch]);

  /** Asks main what the sign-in allows, then syncs when it can read. */
  const check = useCallback(() => checkAccount(patch, runSync, readCalendars), [patch, runSync, readCalendars]);

  useEffect(() => {
    if (unavailable) patch({ phase: 'unavailable', error: null });
  }, [unavailable, patch]);

  useEffect(() => {
    if (!enabled) return;
    void check();
    const timer = setInterval(() => {
      // A sync still running (a slow Google) is not doubled, and a dead
      // sign-in is not retried: only the person's reconnect lifts it.
      if (!busy.current && !stalled.current) void check();
    }, SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [enabled, check]);

  const connect = useCallback(() => connectAccount({ busy, stalled, patch, runSync, readCalendars }), [patch, runSync, readCalendars]);

  /**
   * Signs the Agenda's Google connection out (doc 212, 2026-12-02), and only
   * it: YouTube's is a connection of its own. Events already synced stay in
   * the Agenda; nothing new comes from Google until the person connects again.
   */
  const disconnect = useCallback(() => disconnectAccount(busy, stalled, patch), [patch]);

  const setCalendarChosen = useCallback((id: string, on: boolean) => {
    const current = readGoogleCalendarChoice();
    const next = on ? Array.from(new Set([...current, id])) : current.filter(c => c !== id);
    writeGoogleCalendarChoice(next);
    patch({ chosen: next });
    void runSync();
  }, [patch, runSync]);

  // An edit made here of a Google appointment is sent shortly after the last
  // change (doc 168 lot 3). Only while the window is open and the sign-in
  // can write; a refusal leaves the mark for the next sync.
  const pending = pendingGoogle(events).length;
  const canWrite = state.account?.canWrite === true;
  useEffect(() => {
    if (!enabled || !canWrite || pending === 0) return;
    const timer = setTimeout(() => {
      void pushPendingGoogle().then(res => {
        if (res.failed > 0) console.warn('[AgendaGoogle] pending edits not accepted:', res.failed, res.lastError);
      });
    }, PUSH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [enabled, canWrite, pending, events]);

  return { ...state, connect, disconnect, sync: runSync, setCalendarChosen };
}

/** One sync, unless one is already running; a refusal only a new consent lifts stalls the interval. */
async function syncNow(busy: { current: boolean }, stalled: { current: boolean }, patch: Patch): Promise<void> {
  if (busy.current) return;
  busy.current = true;
  patch({ phase: 'syncing', error: null });
  try {
    const res = await syncGoogleCalendar();
    if (res.ok) patch({ phase: 'ready', last: res, error: null });
    else {
      stalled.current = NEEDS_CONSENT.has(res.error);
      patch({ phase: 'error', error: res.error });
    }
  } finally {
    busy.current = false;
  }
}

/** Reads the calendar list (see `readCalendars`). */
async function readCalendarList(patch: Patch): Promise<void> {
  try {
    const res = await withDeadlineCode(window.mnemo.calendar.listCalendars(), 'TIMEOUT');
    if (res?.success && res.data) patch({ calendars: res.data, calendarsError: null });
    else {
      console.warn('[AgendaGoogle] calendar list refused:', res?.error ?? 'NETWORK');
      patch({ calendarsError: res?.error ?? 'NETWORK' });
    }
  } catch (err) {
    console.warn('[AgendaGoogle] calendar list:', err instanceof Error ? err.message : 'error');
    patch({ calendarsError: err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK' });
  }
}

/** Asks main what the sign-in allows, then syncs when it can read. */
async function checkAccount(patch: Patch, runSync: () => Promise<void>, readCalendars: () => Promise<void>): Promise<void> {
  let res: Awaited<ReturnType<typeof window.mnemo.calendar.accountState>>;
  try {
    res = await withDeadlineCode(window.mnemo.calendar.accountState(), 'TIMEOUT');
  } catch (err) {
    console.warn('[AgendaGoogle] account state:', err instanceof Error ? err.message : 'error');
    patch({ phase: 'error', error: 'TIMEOUT' });
    return;
  }
  if (!res?.success || !res.data) {
    patch({ phase: 'error', error: res?.error ?? 'STATE_UNREADABLE' });
    return;
  }
  const account = res.data;
  patch({ account });
  if (!account.connected || !account.canRead) {
    patch({ phase: 'disconnected', error: null });
    return;
  }
  await readCalendars();
  await runSync();
}

/** The connect gesture: the consent screen, then the list and a sync when it can read. */
async function connectAccount(steps: AccountSteps): Promise<void> {
  const { busy, stalled, patch, runSync, readCalendars } = steps;
  if (busy.current) return;
  busy.current = true;
  patch({ phase: 'connecting', error: null });
  let res: Awaited<ReturnType<typeof window.mnemo.calendar.connect>>;
  try {
    res = await withDeadlineCode(window.mnemo.calendar.connect(), 'CONSENT_TIMEOUT', CONNECT_TIMEOUT_MS);
  } catch (err) {
    console.warn('[AgendaGoogle] connect:', err instanceof Error ? err.message : 'error');
    busy.current = false;
    patch({ phase: 'error', error: 'CONSENT_TIMEOUT' });
    return;
  }
  busy.current = false;
  if (!res?.success || !res.data) {
    patch({ phase: 'error', error: connectErrorCode(res?.error) });
    return;
  }
  patch({ account: res.data });
  stalled.current = false;
  if (!res.data.canRead) {
    // The consent went through without the calendar box ticked.
    patch({ phase: 'error', error: 'SCOPE_MISSING' });
    return;
  }
  await readCalendars();
  await runSync();
}

/** Signs the Agenda's Google connection out (see `disconnect`). */
async function disconnectAccount(busy: { current: boolean }, stalled: { current: boolean }, patch: Patch): Promise<void> {
  if (busy.current) return;
  busy.current = true;
  let res: Awaited<ReturnType<typeof window.mnemo.calendar.disconnect>>;
  try {
    res = await withDeadlineCode(window.mnemo.calendar.disconnect(), 'TIMEOUT');
  } catch (err) {
    console.warn('[AgendaGoogle] disconnect:', err instanceof Error ? err.message : 'error');
    busy.current = false;
    patch({ phase: 'error', error: 'TIMEOUT' });
    return;
  }
  busy.current = false;
  if (!res?.success || !res.data) {
    patch({ phase: 'error', error: res?.error ?? 'generic' });
    return;
  }
  stalled.current = false;
  patch({ account: res.data, phase: 'disconnected', error: null, calendars: null, calendarsError: null });
}
