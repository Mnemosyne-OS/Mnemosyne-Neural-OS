// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGoogleCalendar, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted `window.mnemo.calendar`
 * (accountState, listCalendars, connect, disconnect), a scripted sync and push
 * (agendaGoogleSync) and a recorded calendar choice (agendaSourcePrefs), plays
 * agenda status changes, presses, timer ticks, held answers and an unmount, and
 * records after every step: the state the hook exposes, which returned
 * functions changed identity, and the ordered journal (bridge calls, syncs,
 * pushes, choice reads and writes, console lines, intervals and timeouts).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  choice: ['primary'] as string[],
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? [{ success: false, error: 'LATE' }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('./agendaGoogleSync', () => ({
  pendingGoogle: (events: Array<{ id: string; pending?: boolean }>) => events.filter(e => e.pending),
  pushPendingGoogle: () => { h.j.push(['pushPendingGoogle']); return answer('push'); },
  syncGoogleCalendar: () => { h.j.push(['syncGoogleCalendar']); return answer('sync'); },
}));
vi.mock('./agendaSourcePrefs', () => ({
  readGoogleCalendarChoice: () => { h.j.push(['readGoogleCalendarChoice']); return [...h.choice]; },
  writeGoogleCalendarChoice: (ids: string[]) => { h.j.push(['writeGoogleCalendarChoice', ids]); h.choice = [...ids]; },
}));

import { useGoogleCalendar } from './useGoogleCalendar';

// ── The script ────────────────────────────────────────────────────────────────
const ACCOUNT = { connected: true, canRead: true, canWrite: true, email: 'me@x.org' };
const SYNC_OK = { ok: true, added: 2, updated: 1, removed: 0 };
const CALS = { success: true, data: [{ id: 'primary', summary: 'Me' }, { id: 'work', summary: 'Work' }] };
const ev = (id: string, pending = false) => ({ id, pending });

type Api = ReturnType<typeof useGoogleCalendar>;
interface Props { status: string; events: Array<{ id: string; pending?: boolean }> | undefined }
type Step =
  | { label: string; run: (r: Api) => unknown }
  | { label: string; props: Partial<Props> }
  | { label: string; unmount: true };
interface Scenario { name: string; status?: string; events?: Props['events']; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Api) => unknown): Step => ({ label, run });
const P = (label: string, props: Partial<Props>): Step => ({ label, props });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const TEN_MIN = 10 * 60_000;

const SCENARIOS: Scenario[] = [
  {
    name: 'loading, then ready: checked, calendars read, synced, and again every 10 minutes',
    status: 'loading',
    steps: [P('ready', { status: 'ready' }), tick(TEN_MIN), P('loading again', { status: 'loading' }), tick(TEN_MIN)],
  },
  { name: 'no vault: unavailable', status: 'noVault', steps: [P('error', { status: 'error' }), P('ready', { status: 'ready' })] },
  {
    name: 'account state: thrown, refused, refused silently, nothing, past the deadline',
    set: () => { h.answers['accountState'] = [{ throws: new Error('bridge') }, { success: false, error: 'NO_CLIENT' }, { success: false }, null, 'hold']; },
    steps: [tick(TEN_MIN), tick(TEN_MIN), tick(TEN_MIN), tick(TEN_MIN), tick(15_000)],
  },
  {
    name: 'account: not connected, then connected without the calendar',
    set: () => { h.answers['accountState'] = [{ success: true, data: { connected: false, canRead: false } }, { success: true, data: { connected: true, canRead: false } }]; },
    steps: [tick(TEN_MIN)],
  },
  {
    name: 'calendar list: refused, refused silently, thrown, past the deadline',
    set: () => { h.answers['listCalendars'] = [{ success: false, error: 'SCOPE_MISSING' }, { success: false }, { throws: new Error('net') }, { throws: 'raw' }, 'hold']; },
    steps: [tick(TEN_MIN), tick(TEN_MIN), tick(TEN_MIN), tick(TEN_MIN), tick(15_000)],
  },
  {
    name: 'sync: a dead sign-in stops the interval until a reconnect',
    set: () => {
      h.answers['sync'] = [{ ok: false, error: 'TOKEN_EXPIRED' }, SYNC_OK];
      h.answers['connect'] = [{ success: true, data: ACCOUNT }];
    },
    steps: [tick(TEN_MIN), tick(TEN_MIN), S('reconnect', r => r.connect()), tick(TEN_MIN)],
  },
  {
    name: 'sync: another refusal keeps the interval; a sync in flight is not doubled',
    set: () => { h.answers['sync'] = [{ ok: false, error: 'RATE_LIMITED' }, 'hold', SYNC_OK]; h.answers['sync:released'] = [SYNC_OK]; },
    steps: [tick(TEN_MIN), tick(TEN_MIN), S('sync while busy', r => r.sync()), S('connect while busy', r => r.connect()), S('disconnect while busy', r => r.disconnect()), release('sync'), S('sync', r => r.sync())],
  },
  {
    name: 'sync: thrown',
    set: () => { h.answers['sync'] = [SYNC_OK, { throws: new Error('sync crashed') }, SYNC_OK]; },
    steps: [S('sync', async (r) => { await r.sync().catch((e: Error) => rec('sync rejected', e.message)); }), S('sync', r => r.sync())],
  },
  {
    name: 'connect: past the consent deadline, refusals, without the calendar, accepted',
    status: 'loading',
    set: () => {
      h.answers['connect'] = ['hold', { success: false, error: 'GOOGLE_CONSENT_IN_PROGRESS' }, { success: false }, null, { success: true, data: { ...ACCOUNT, canRead: false } }, { success: true, data: ACCOUNT }, { throws: 'raw' }];
    },
    steps: [
      S('connect, held', (r) => { void r.connect(); }), tick(6 * 60_000),
      S('connect', r => r.connect()), S('connect', r => r.connect()), S('connect', r => r.connect()),
      S('connect', r => r.connect()), S('connect', r => r.connect()), S('connect', r => r.connect()),
    ],
  },
  {
    name: 'disconnect: past the deadline, refused, refused silently, nothing, accepted',
    set: () => { h.answers['disconnect'] = ['hold', { success: false, error: 'REVOKE_FAILED' }, { success: false }, null, { success: true, data: { connected: false, canRead: false } }, { throws: 'raw' }]; },
    steps: [
      S('disconnect, held', (r) => { void r.disconnect(); }), tick(15_000),
      S('disconnect', r => r.disconnect()), S('disconnect', r => r.disconnect()), S('disconnect', r => r.disconnect()),
      S('disconnect', r => r.disconnect()), S('disconnect', r => r.disconnect()),
    ],
  },
  {
    name: 'calendars chosen: on, on again, off',
    steps: [
      S('work on', (r) => { r.setCalendarChosen('work', true); }),
      S('work on again', (r) => { r.setCalendarChosen('work', true); }),
      S('primary off', (r) => { r.setCalendarChosen('primary', false); }),
    ],
  },
  {
    name: 'pending edits: pushed after a pause, re-armed by a change, refused, not without write access',
    events: [ev('a', true), ev('b')],
    set: () => { h.answers['push'] = [{ failed: 0 }, { failed: 2, lastError: 'QUOTA' }]; },
    steps: [
      tick(1000), P('another edit', { events: [ev('a', true), ev('c', true)] }), tick(1000), tick(500),
      P('one more edit', { events: [ev('c', true)] }), tick(1500),
      P('nothing pending', { events: [ev('c')] }), tick(1500),
      S('sign-in without write', () => { h.answers['connect'] = [{ success: true, data: { ...ACCOUNT, canWrite: false } }]; }),
      S('connect', r => r.connect()),
      P('pending again', { events: [ev('d', true)] }), tick(1500),
    ],
  },
  { name: 'no events handed in', events: undefined, steps: [tick(1500)] },
  {
    name: 'unmounted while the account state is asked, and while a sync runs',
    set: () => { h.answers['accountState'] = ['hold', { success: true, data: ACCOUNT }]; h.answers['accountState:released'] = [{ success: true, data: ACCOUNT }]; h.answers['sync'] = ['hold']; h.answers['sync:released'] = [SYNC_OK]; },
    steps: [UNMOUNT, release('accountState'), release('sync'), tick(TEN_MIN)],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 60; i++) await Promise.resolve();
}

function snapshot(r: Api, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  h.j.length = 0;
  h.answers = {
    accountState: [{ success: true, data: ACCOUNT }], listCalendars: [CALS], connect: [{ success: true, data: ACCOUNT }],
    disconnect: [{ success: true, data: { connected: false, canRead: false } }], sync: [SYNC_OK], push: [{ failed: 0 }],
  };
  h.held = {};
  h.choice = ['primary'];
  const call = (channel: string) => () => { rec(`calendar.${channel}`); return answer(channel); };
  (window.mnemo as unknown as Record<string, unknown>)['calendar'] = {
    accountState: call('accountState'), listCalendars: call('listCalendars'), connect: call('connect'), disconnect: call('disconnect'),
  };
  s.set?.();
  const props: Props = { status: s.status ?? 'ready', events: 'events' in s ? s.events : [] };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => (props.events === undefined
    ? useGoogleCalendar(props.status)
    : useGoogleCalendar(props.status, props.events as never)));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else if ('props' in step) {
      Object.assign(props, step.props);
      hook.rerender();
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useGoogleCalendar.useGoogleCalendar.golden.json');
let savedCalendar: unknown;

describe('useGoogleCalendar, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedCalendar = (window.mnemo as unknown as Record<string, unknown>)['calendar'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['calendar'] = savedCalendar;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
