// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMailbox — the Mail window's list state (doc 157): the account, the folders
 * the server has, the page on screen, a search, « plus ancien », and the
 * refresh — on the button, and every 5 minutes WHILE THE WINDOW IS MOUNTED
 * (closing the window unmounts this hook and its timer: no mail is read in the
 * background).
 *
 * One request at a time per page: a generation number drops any answer that
 * arrives after a newer request was made (a slow refresh never paints over a
 * folder the person switched to). The automatic refresh skips its turn while
 * another request is in flight.
 *
 * @module widgets/mail/useMailbox
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { withDeadlineCode, withIpcTimeout } from '../../../lib/ipcTimeout';
import type { MailListItem, MailPage, MailRole } from './mailboxModel';

/** The automatic refresh, while the window is open. */
export const MAIL_REFRESH_MS = 5 * 60_000;
/** Main bounds each IMAP operation at 15 s; this only guards a bridge that never answers. */
export const MAIL_IPC_MS = 40_000;

export type AccountState =
  | { k: 'loading' }
  | { k: 'unread' }
  | { k: 'none' }
  | { k: 'unreadable' }
  | { k: 'no-password' }
  | { k: 'ok'; user: string; fromName?: string };

export type PageState =
  | { k: 'idle' }
  | { k: 'loading' }
  | { k: 'error'; code: string }
  | { k: 'ready'; page: MailPage };

/**
 * The setters and refs every mailbox step writes through. All of them keep
 * their identity for the life of the hook (React setters and refs), so the
 * kit is made once and the callbacks built on it keep theirs.
 */
interface MailboxKit {
  setAccount: Dispatch<SetStateAction<AccountState>>;
  setRoles: Dispatch<SetStateAction<Array<MailRole | 'trash'> | null>>;
  setState: Dispatch<SetStateAction<PageState>>;
  setOlderBusy: Dispatch<SetStateAction<boolean>>;
  setOlderError: Dispatch<SetStateAction<string | null>>;
  setRefreshedAt: Dispatch<SetStateAction<number | null>>;
  gen: { current: number };
  inFlight: { current: boolean };
  alive: { current: boolean };
}

/** What « plus ancien » reads from the render it was made in. */
interface OlderInputs {
  state: PageState;
  olderBusy: boolean;
  query: string;
  role: MailRole;
}

/** The list half of the Mail window. */
export function useMailbox() {
  const [account, setAccount] = useState<AccountState>({ k: 'loading' });
  const [roles, setRoles] = useState<Array<MailRole | 'trash'> | null>(null);
  const [role, setRoleState] = useState<MailRole>('inbox');
  const [query, setQuery] = useState('');
  const [state, setState] = useState<PageState>({ k: 'idle' });
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<number | null>(null);
  const gen = useRef(0);
  const inFlight = useRef(false);
  const alive = useRef(true);
  const [kit] = useState<MailboxKit>(() => ({
    setAccount, setRoles, setState, setOlderBusy, setOlderError, setRefreshedAt, gen, inFlight, alive,
  }));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /**
   * The account. Read on mount, and again on « vérifier à nouveau »: the person
   * may set it up in Settings while this window stays open.
   */
  const readAccount = useCallback(() => { readAccountInto(kit); }, [kit]);
  useEffect(() => { readAccount(); }, [readAccount]);

  const ready = account.k === 'ok';

  // The folders, once the account is there. A failure keeps the inbox alone.
  useEffect(() => {
    if (!ready) return;
    readFolders(kit);
  }, [kit, ready]);

  /** Load the newest page of `r` (or the search in it). */
  const load = useCallback((r: MailRole, q: string, quiet: boolean) => loadPage(kit, r, q, quiet), [kit]);

  useEffect(() => { if (ready) void load(role, query, false); }, [ready, role, query, load]);

  // Every 5 minutes while mounted — never while a request is in flight.
  const latest = useRef({ role, query });
  latest.current = { role, query };
  useEffect(() => {
    if (!ready) return;
    const id = window.setInterval(() => {
      if (inFlight.current) return;
      void load(latest.current.role, latest.current.query, true);
    }, MAIL_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [ready, load]);

  const refresh = useCallback(() => { if (ready) void load(role, query, state.k === 'ready'); }, [ready, role, query, state.k, load]);
  const setRole = useCallback((r: MailRole) => { setQuery(''); setRoleState(r); }, []);

  /** « Plus ancien »: the page below the oldest shown, appended. */
  const older = useCallback(() => loadOlder(kit, { state, olderBusy, query, role }), [kit, state, olderBusy, query, role]);

  /**
   * What the far view shows: the INBOX's unread count and newest rows, as last
   * read without a search. Another folder or a search on screen leaves it as it
   * was; never read = null (the far view says « — »).
   */
  const [inbox, setInbox] = useState<{ unread: number | null; items: MailListItem[] } | null>(null);
  useEffect(() => {
    if (state.k === 'ready' && state.page.role === 'inbox' && !query) setInbox({ unread: state.page.unread, items: state.page.items.slice(0, 5) });
  }, [state, query]);

  /** A row changed by an action in the reader (read mark), or gone (moved). */
  const patchItem = useCallback((uid: number, patch: Partial<MailListItem> | null) => {
    setState((s) => patchedPage(s, uid, patch));
  }, []);

  return {
    account, roles, role, setRole, query, setQuery, state, older, olderBusy, olderError,
    refresh, refreshedAt, patchItem, inbox, recheck: readAccount,
  };
}

type StatusAnswer = Awaited<ReturnType<typeof window.mnemo.mail.status>>;

/** Asks main for the account and writes what it says. */
function readAccountInto(kit: MailboxKit): void {
  kit.setAccount({ k: 'loading' });
  withIpcTimeout(window.mnemo.mail.status(), 'mail.status').then((res) => {
    if (!kit.alive.current) return;
    applyAccount(kit, res);
  }).catch((err) => {
    console.warn('[Mail] account status unreadable:', err instanceof Error ? err.message : err);
    if (kit.alive.current) kit.setAccount({ k: 'unread' });
  });
}

/** One status answer, as the account state the window draws. */
function applyAccount(kit: MailboxKit, res: StatusAnswer): void {
  if (!res?.success || !res.data) { kit.setAccount({ k: 'unread' }); return; }
  const d = res.data;
  if (d.state === 'none') kit.setAccount({ k: 'none' });
  else if (d.state === 'unreadable') kit.setAccount({ k: 'unreadable' });
  else if (!d.hasPassword || !d.account) kit.setAccount({ k: 'no-password' });
  else kit.setAccount({ k: 'ok', user: d.account.user.toLowerCase(), ...(d.account.fromName ? { fromName: d.account.fromName } : {}) });
}

/** The folders the server has; a failure keeps the inbox alone. */
function readFolders(kit: MailboxKit): void {
  withDeadlineCode(window.mnemo.mail.folders(), 'TIMEOUT', MAIL_IPC_MS).then((res) => {
    if (!kit.alive.current) return;
    if (res?.success && res.data) kit.setRoles(res.data.roles);
    else { console.warn('[Mail] folders not read:', res?.error); kit.setRoles(['inbox']); }
  }).catch((err) => {
    console.warn('[Mail] folders not read:', err instanceof Error ? err.message : err);
    if (kit.alive.current) kit.setRoles(['inbox']);
  });
}

/** Loads the newest page of `r` (or the search in it); a newer request drops this answer. */
async function loadPage(kit: MailboxKit, r: MailRole, q: string, quiet: boolean): Promise<void> {
  const my = ++kit.gen.current;
  kit.inFlight.current = true;
  if (!quiet) kit.setState({ k: 'loading' });
  kit.setOlderError(null);
  try {
    const call = q ? window.mnemo.mail.search({ role: r, query: q }) : window.mnemo.mail.list({ role: r });
    const res = await withDeadlineCode(call, 'TIMEOUT', MAIL_IPC_MS);
    if (!kit.alive.current || my !== kit.gen.current) return;
    if (!res?.success || !res.data) { kit.setState({ k: 'error', code: res?.error ?? 'MAIL_FAILED' }); return; }
    kit.setState({ k: 'ready', page: res.data });
    kit.setRefreshedAt(Date.now());
  } catch (err) {
    if (kit.alive.current && my === kit.gen.current) kit.setState({ k: 'error', code: err instanceof Error ? err.message : 'MAIL_FAILED' });
  } finally {
    if (my === kit.gen.current) kit.inFlight.current = false;
  }
}

/** « Plus ancien »: the page below the oldest shown, appended. */
async function loadOlder(kit: MailboxKit, input: OlderInputs): Promise<void> {
  const { state, olderBusy, query, role } = input;
  if (state.k !== 'ready' || !state.page.hasMore || olderBusy) return;
  const oldest = state.page.items.reduce((m, i) => Math.min(m, i.uid), Infinity);
  if (!Number.isFinite(oldest)) return;
  const my = kit.gen.current;
  kit.setOlderBusy(true);
  kit.setOlderError(null);
  try {
    const call = query
      ? window.mnemo.mail.search({ role, query, beforeUid: oldest })
      : window.mnemo.mail.list({ role, beforeUid: oldest });
    const res = await withDeadlineCode(call, 'TIMEOUT', MAIL_IPC_MS);
    if (!kit.alive.current || my !== kit.gen.current) return;
    if (!res?.success || !res.data) { kit.setOlderError(res?.error ?? 'MAIL_FAILED'); return; }
    const more = res.data;
    kit.setState((s) => appendedPage(s, more));
  } catch (err) {
    if (kit.alive.current && my === kit.gen.current) kit.setOlderError(err instanceof Error ? err.message : 'MAIL_FAILED');
  } finally {
    if (kit.alive.current) kit.setOlderBusy(false);
  }
}

/** The page on screen with an older page appended below it. */
function appendedPage(s: PageState, more: MailPage): PageState {
  if (s.k !== 'ready') return s;
  // 🚨 A folder whose UIDVALIDITY changed is a different numbering: start over.
  if (more.uidValidity !== s.page.uidValidity) return { k: 'error', code: 'UID_CHANGED' };
  const seen = new Set(s.page.items.map((i) => i.uid));
  return { k: 'ready', page: { ...s.page, items: [...s.page.items, ...more.items.filter((i) => !seen.has(i.uid))], hasMore: more.hasMore } };
}

/** The page on screen with one row changed, or gone. */
function patchedPage(s: PageState, uid: number, patch: Partial<MailListItem> | null): PageState {
  if (s.k !== 'ready') return s;
  const items = patch === null ? s.page.items.filter((i) => i.uid !== uid) : s.page.items.map((i) => (i.uid === uid ? { ...i, ...patch } : i));
  // The unread count follows what the person did; an unknown count stays unknown.
  let unread = s.page.unread;
  const before = s.page.items.find((i) => i.uid === uid);
  if (unread !== null && before?.unread === true && (patch === null || patch.unread === false)) unread = Math.max(0, unread - 1);
  if (unread !== null && before?.unread === false && patch?.unread === true) unread += 1;
  return { k: 'ready', page: { ...s.page, items, unread } };
}
