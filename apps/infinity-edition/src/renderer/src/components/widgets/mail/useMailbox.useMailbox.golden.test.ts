// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMailbox, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted `window.mnemo.mail` (status,
 * folders, list, search: values, throws, answers held and released late,
 * deadlines reached on a fake clock), plays its steps and records, after every
 * step: the state the hook exposes, which returned functions changed identity,
 * and the ordered journal (every bridge call with its arguments, console lines,
 * intervals set and cleared).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import { useMailbox } from './useMailbox';
import type { MailListItem, MailPage, MailRole } from './mailboxModel';

type Answer = unknown | { throws: unknown } | 'hold';

const j: unknown[][] = [];
const rec = (...e: unknown[]) => { j.push(e); };
let answers: Record<string, unknown[]> = {};
let held: Record<string, Array<() => void>> = {};

function answer(channel: string): Promise<unknown> {
  const list = answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (held[channel] ??= []).push(() => {
        const next = (answers[`${channel}:released`] ?? [{ success: false, error: 'LATE' }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

// ── The script ────────────────────────────────────────────────────────────────
const item = (uid: number, unread: boolean | null): MailListItem => ({
  uid, from: { name: `f${uid}` }, to: null, subject: `s${uid}`, date: null, unread, hasAttachment: false,
});
const page = (role: MailRole, uids: Array<[number, boolean | null]>, o: Partial<MailPage> = {}): { success: true; data: MailPage } => ({
  success: true,
  data: { role, uidValidity: 'v1', items: uids.map(([u, r]) => item(u, r)), hasMore: true, unread: 3, ...o },
});
const STATUS_OK = { success: true, data: { state: 'ok', hasPassword: true, account: { user: 'Tony@Example.COM', fromName: 'Tony' } } };
const INBOX = page('inbox', [[30, true], [29, false], [28, true], [27, null], [26, false], [25, false]]);

type Api = ReturnType<typeof useMailbox>;
type Step = { label: string; run: (r: Api) => unknown } | { label: string; unmount: true };
interface Scenario { name: string; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Api) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };

const SCENARIOS: Scenario[] = [
  { name: 'account: refused', set: () => { answers['status'] = [{ success: false }]; }, steps: [S('recheck', r => r.recheck())] },
  { name: 'account: none', set: () => { answers['status'] = [{ success: true, data: { state: 'none' } }]; }, steps: [S('refresh while not ready', r => r.refresh())] },
  { name: 'account: unreadable', set: () => { answers['status'] = [{ success: true, data: { state: 'unreadable' } }]; }, steps: [] },
  { name: 'account: no password', set: () => { answers['status'] = [{ success: true, data: { state: 'ok', hasPassword: false, account: { user: 'a' } } }]; }, steps: [] },
  { name: 'account: no account', set: () => { answers['status'] = [{ success: true, data: { state: 'ok', hasPassword: true } }]; }, steps: [] },
  { name: 'account: answered with nothing', set: () => { answers['status'] = [null]; }, steps: [] },
  {
    name: 'account: ok without a sender name, then rechecked into a throw, a raw throw, a deadline',
    set: () => { answers['status'] = [{ success: true, data: { state: 'ok', hasPassword: true, account: { user: 'ME@X.ORG' } } }, { throws: new Error('bridge') }, { throws: 'raw' }, 'hold']; },
    steps: [S('recheck', r => r.recheck()), S('recheck', r => r.recheck()), S('recheck', r => r.recheck()), tick(15_000)],
  },
  {
    name: 'account: unmounted before it answers, and before it throws',
    set: () => { answers['status'] = ['hold']; answers['status:released'] = [STATUS_OK]; },
    steps: [UNMOUNT, release('status')],
  },
  { name: 'account: thrown after unmount', set: () => { answers['status'] = ['hold']; answers['status:released'] = [{ throws: new Error('late') }]; }, steps: [UNMOUNT, release('status')] },
  { name: 'folders: refused', set: () => { answers['folders'] = [{ success: false, error: 'IMAP' }]; }, steps: [] },
  { name: 'folders: answered with nothing', set: () => { answers['folders'] = [null]; }, steps: [] },
  { name: 'folders: thrown', set: () => { answers['folders'] = [{ throws: new Error('net') }]; }, steps: [] },
  { name: 'folders: thrown raw', set: () => { answers['folders'] = [{ throws: 'raw' }]; }, steps: [] },
  { name: 'folders: past the deadline', set: () => { answers['folders'] = ['hold']; }, steps: [tick(40_000)] },
  { name: 'folders: unmounted before they answer', set: () => { answers['folders'] = ['hold']; answers['folders:released'] = [{ success: true, data: { roles: ['inbox', 'sent'] } }]; }, steps: [UNMOUNT, release('folders')] },
  { name: 'folders: unmounted before they throw', set: () => { answers['folders'] = ['hold']; answers['folders:released'] = [{ throws: new Error('late') }]; }, steps: [UNMOUNT, release('folders')] },
  {
    name: 'pages: refused, said nothing, thrown, thrown raw, past the deadline',
    set: () => { answers['list'] = [INBOX, { success: false, error: 'AUTH' }, { success: false }, null, { throws: new Error('socket') }, { throws: 42 }, 'hold', INBOX]; },
    steps: [
      S('refresh, quiet', r => r.refresh()), S('refresh, loud', r => r.refresh()), S('refresh', r => r.refresh()),
      S('refresh', r => r.refresh()), S('refresh', r => r.refresh()), S('refresh, held', r => r.refresh()), tick(40_000),
      S('refresh', r => r.refresh()),
    ],
  },
  {
    name: 'pages: a slow answer dropped for a newer folder, search, role change clears the query',
    set: () => {
      answers['list'] = [INBOX, 'hold', page('sent', [[5, false]], { unread: null, hasMore: false })];
      answers['list:released'] = [page('inbox', [[99, true]])];
      answers['search'] = [page('sent', [[4, false]]), page('inbox', [[3, true]], { unread: 1 })];
    },
    steps: [
      S('refresh, held', r => r.refresh()),
      S('to sent', (r) => { r.setRole('sent'); }),
      release('list'),
      S('search sent', (r) => { r.setQuery('invoice'); }),
      S('to inbox', (r) => { r.setRole('inbox'); }),
      S('search inbox', (r) => { r.setQuery('hello'); }),
    ],
  },
  {
    name: 'pages: thrown late for an old request',
    set: () => { answers['list'] = [INBOX, 'hold', INBOX]; answers['list:released'] = [{ throws: new Error('old') }]; },
    steps: [S('refresh, held', r => r.refresh()), S('to archive', (r) => { r.setRole('archive'); }), release('list')],
  },
  {
    name: 'interval: a quiet refresh every 5 minutes, skipped while a request is in flight, gone at unmount',
    set: () => { answers['list'] = [INBOX, page('inbox', [[31, true], [30, true]]), 'hold', INBOX]; answers['list:released'] = [INBOX]; },
    steps: [tick(300_000), tick(300_000), tick(300_000), release('list'), tick(300_000), UNMOUNT, tick(300_000)],
  },
  {
    name: 'older: appended, deduplicated, then the end',
    set: () => {
      answers['list'] = [INBOX, page('inbox', [[25, false], [24, true], [23, false]], { hasMore: true }), page('inbox', [[22, false]], { hasMore: false })];
    },
    steps: [S('older', r => r.older()), S('older', r => r.older()), S('older at the end', r => r.older())],
  },
  {
    name: 'older: refused, said nothing, thrown, thrown raw, numbering changed',
    set: () => {
      answers['list'] = [INBOX, { success: false, error: 'IMAP' }, { success: false }, { throws: new Error('net') }, { throws: 'raw' }, page('inbox', [[1, false]], { uidValidity: 'v2' })];
    },
    steps: [S('older', r => r.older()), S('older', r => r.older()), S('older', r => r.older()), S('older', r => r.older()), S('older', r => r.older()), S('older after the error', r => r.older())],
  },
  {
    name: 'older: in a search, busy, superseded, and an empty page',
    set: () => {
      answers['list'] = [page('inbox', [], { hasMore: true }), INBOX];
      answers['search'] = [page('inbox', [[12, true], [11, false]]), 'hold', page('inbox', [[50, true]])];
      answers['search:released'] = [page('inbox', [[10, false]])];
    },
    steps: [
      S('older on an empty page', r => r.older()),
      S('search', (r) => { r.setQuery('x'); }),
      S('older, held', (r) => { void r.older(); }),
      S('older while busy', r => r.older()),
      S('a newer search', (r) => { r.setQuery('y'); }),
      release('search'),
    ],
  },
  {
    name: 'older: past the deadline, and unmounted while it runs',
    set: () => { answers['list'] = [INBOX, 'hold', 'hold']; answers['list:released'] = [page('inbox', [[2, false]])]; },
    steps: [S('older, held', (r) => { void r.older(); }), tick(40_000), S('older, held', (r) => { void r.older(); }), UNMOUNT, release('list')],
  },
  {
    name: 'patchItem: read, unread, removed, unknown counts, a folder not ready',
    set: () => { answers['list'] = [INBOX, page('inbox', [[8, true]], { unread: null }), { success: false, error: 'X' }]; },
    steps: [
      S('read 30', (r) => { r.patchItem(30, { unread: false }); }),
      S('unread 29', (r) => { r.patchItem(29, { unread: true }); }),
      S('remove 28 (unread)', (r) => { r.patchItem(28, null); }),
      S('remove 26 (read)', (r) => { r.patchItem(26, null); }),
      S('patch a subject on 27', (r) => { r.patchItem(27, { subject: 'new' }); }),
      S('patch a row that is not there', (r) => { r.patchItem(1, { unread: false }); }),
      S('refresh into an unknown count', r => r.refresh()),
      S('read 8, count unknown', (r) => { r.patchItem(8, null); }),
      S('unread 8 again, count unknown', (r) => { r.patchItem(8, { unread: true }); }),
      S('refresh into an error', r => r.refresh()),
      S('patch while in error', (r) => { r.patchItem(8, { unread: false }); }),
      S('older while in error', r => r.older()),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function snapshot(r: Api, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  j.length = 0;
  answers = { status: [STATUS_OK], folders: [{ success: true, data: { roles: ['inbox', 'sent', 'trash'] } }], list: [INBOX], search: [INBOX] };
  held = {};
  (window.mnemo as unknown as Record<string, unknown>)['mail'] = {
    status: () => { rec('mail.status'); return answer('status'); },
    folders: () => { rec('mail.folders'); return answer('folders'); },
    list: (q: unknown) => { rec('mail.list', q); return answer('list'); },
    search: (q: unknown) => { rec('mail.search', q); return answer('search'); },
  };
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useMailbox());
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label);
    else out.push({ step: step.label, journal: j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useMailbox.useMailbox.golden.json');
let savedMail: unknown;

describe('useMailbox, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedMail = (window.mnemo as unknown as Record<string, unknown>)['mail'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['mail'] = savedMail;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const realSet = window.setInterval.bind(window);
    const realClear = window.clearInterval.bind(window);
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { rec('setInterval', ms); return realSet(fn, ms); }) as typeof window.setInterval);
      vi.spyOn(window, 'clearInterval').mockImplementation(((id?: number) => { rec('clearInterval'); realClear(id); }) as typeof window.clearInterval);
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
