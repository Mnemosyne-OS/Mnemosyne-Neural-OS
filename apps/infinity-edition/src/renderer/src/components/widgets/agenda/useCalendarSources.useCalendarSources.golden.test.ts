// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCalendarSources, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted `window.mnemo.calendarSources`
 * (list, add, remove, update) and a scripted sync and push
 * (agendaExternalSync), plays agenda status changes, presses, timer ticks,
 * held answers and an unmount, and records after every step: the state the
 * hook exposes, the values returned, which returned functions changed
 * identity, and the ordered journal (bridge calls, syncs with the sources they
 * were handed, pushes, console lines).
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

vi.mock('./useGoogleCalendar', () => ({ PUSH_DEBOUNCE_MS: 1500 }));
vi.mock('./agendaExternalSync', () => ({
  pendingCaldav: (events: Array<{ id: string; pending?: boolean }>) => events.filter(e => e.pending),
  pushPendingCaldav: () => { h.j.push(['pushPendingCaldav']); return answer('push'); },
  syncExternalSources: (due: Array<{ id: string }>) => {
    h.j.push(['syncExternalSources', due.map(s => s.id)]);
    const results = answer('syncAll');
    return results.then(r => (r === 'echo' ? due.map(s => ({ id: s.id, ok: true, count: 1 })) : r));
  },
  syncOneSource: (s: { id: string }) => { h.j.push(['syncOneSource', s.id]); return answer('syncOne'); },
}));

import { useCalendarSources } from './useCalendarSources';

// ── The script ────────────────────────────────────────────────────────────────
const src = (id: string, enabled = true) => ({ id, kind: 'ics', name: id, enabled });
const LIST = { success: true, data: [src('s1'), src('s2', false), src('s3')] };
const ev = (id: string, pending = false) => ({ id, pending });

type Api = ReturnType<typeof useCalendarSources>;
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
const QUARTER = 15 * 60_000;

const SCENARIOS: Scenario[] = [
  {
    name: 'loading, then ready: listed, synced, and again every 15 minutes',
    status: 'loading',
    steps: [P('ready', { status: 'ready' }), tick(QUARTER), P('closed agenda', { status: 'noVault' }), tick(QUARTER)],
  },
  {
    name: 'list: refused, refused silently, nothing, past the deadline, thrown',
    set: () => { h.answers['list'] = [{ success: false, error: 'VAULT' }, { success: false }, null, 'hold', { throws: new TypeError('boom') }, { throws: 'raw' }]; },
    steps: [tick(QUARTER), tick(QUARTER), tick(QUARTER), tick(15_000), tick(QUARTER), tick(QUARTER)],
  },
  {
    name: 'nothing enabled: listed, not synced',
    set: () => { h.answers['list'] = [{ success: true, data: [src('s2', false)] }]; },
    steps: [S('sync now', r => r.syncNow())],
  },
  {
    name: 'a refusal only the person can lift stops that source until they act',
    set: () => {
      h.answers['syncAll'] = [
        [{ id: 's1', ok: false, error: 'AUTH_FAILED' }, { id: 's3', ok: false, error: 'TIMEOUT' }],
        [{ id: 's3', ok: true, count: 4 }],
        [{ id: 's1', ok: true, count: 2 }, { id: 's3', ok: false }],
        'echo',
      ];
    },
    steps: [tick(QUARTER), S('sync now', r => r.syncNow()), tick(QUARTER)],
  },
  {
    name: 'busy: a sync in flight is not doubled, by the timer or the person',
    set: () => { h.answers['syncAll'] = ['echo', 'hold', 'echo']; h.answers['syncAll:released'] = [[{ id: 's1', ok: true, count: 9 }]]; },
    steps: [tick(QUARTER), tick(QUARTER), S('sync now while busy', r => r.syncNow()), release('syncAll'), S('sync now', r => r.syncNow())],
  },
  {
    name: 'add: accepted and synced at once, refused, refused silently, nothing, past the deadline, thrown',
    set: () => {
      h.answers['add'] = [{ success: true, data: src('new') }, { success: false, error: 'BAD_URL' }, { success: false }, null, 'hold', { throws: new Error('x') }];
      h.answers['syncOne'] = [{ id: 'new', ok: true, count: 3 }];
    },
    steps: [
      S('add', r => r.add({ kind: 'ics', url: 'https://x/cal.ics' } as never)),
      S('add', r => r.add({ kind: 'ics', url: 'bad' } as never)),
      S('add', r => r.add({ kind: 'ics', url: 'bad' } as never)),
      S('add', r => r.add({ kind: 'ics', url: 'bad' } as never)),
      S('add, held', async (r) => { const p = r.add({ kind: 'caldav' } as never); vi.advanceTimersByTime(60_000); rec('add answered', plain(await p)); }),
      S('add', r => r.add({ kind: 'ics' } as never)),
    ],
  },
  {
    name: 'remove and update: accepted, refused, refused silently, nothing, thrown',
    set: () => {
      h.answers['remove'] = [{ success: true }, { success: false, error: 'GONE' }, { success: false }, null, { throws: new Error('x') }];
      h.answers['update'] = [{ success: true }, { success: false, error: 'BAD' }, { success: false }, null, { throws: new Error('TIMEOUT') }];
    },
    steps: [
      S('remove', r => r.remove('s1')), S('remove', r => r.remove('s1')), S('remove', r => r.remove('s1')), S('remove', r => r.remove('s1')), S('remove', r => r.remove('s1')),
      S('update', r => r.update({ id: 's1', enabled: false } as never)), S('update', r => r.update({ id: 's1' } as never)),
      S('update', r => r.update({ id: 's1' } as never)), S('update', r => r.update({ id: 's1' } as never)), S('update', r => r.update({ id: 's1' } as never)),
    ],
  },
  {
    name: 'pending CalDAV edits: pushed after a pause, re-armed by a change, refused, not while loading',
    events: [ev('a', true), ev('b')],
    set: () => { h.answers['push'] = [{ failed: 0 }, { failed: 1, lastError: 'PRECONDITION' }]; },
    steps: [
      tick(1000), P('another edit', { events: [ev('a', true), ev('c', true)] }), tick(1000), tick(500),
      P('one more', { events: [ev('c', true)] }), tick(1500),
      P('nothing pending', { events: [ev('c')] }), tick(1500),
      P('loading, an edit pending', { status: 'loading', events: [ev('d', true)] }), tick(1500),
    ],
  },
  { name: 'no events handed in', events: undefined, steps: [tick(1500)] },
  {
    name: 'unmounted while the list, a sync and an add are in flight',
    set: () => {
      h.answers['list'] = ['hold', LIST];
      h.answers['list:released'] = [LIST];
      h.answers['syncAll'] = ['hold'];
      h.answers['syncAll:released'] = [[{ id: 's1', ok: true, count: 1 }]];
    },
    steps: [UNMOUNT, release('list'), release('syncAll'), tick(QUARTER)],
  },
  {
    name: 'unmounted while an added source syncs',
    set: () => {
      h.answers['add'] = [{ success: true, data: src('late') }];
      h.answers['syncOne'] = ['hold'];
      h.answers['syncOne:released'] = [{ id: 'late', ok: true, count: 1 }];
    },
    steps: [S('add, not awaited', (r) => { void r.add({ kind: 'ics' } as never).then(v => rec('add answered', plain(v))); }), UNMOUNT, release('syncOne')],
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
    list: [LIST], add: [{ success: true, data: src('n1') }], remove: [{ success: true }], update: [{ success: true }],
    syncAll: ['echo'], syncOne: [{ id: 'n1', ok: true, count: 1 }], push: [{ failed: 0 }],
  };
  h.held = {};
  const call = (channel: string) => (...args: unknown[]) => { rec(`calendarSources.${channel}`, ...args); return answer(channel); };
  (window.mnemo as unknown as Record<string, unknown>)['calendarSources'] = {
    list: call('list'), add: call('add'), remove: call('remove'), update: call('update'),
  };
  s.set?.();
  const props: Props = { status: s.status ?? 'ready', events: 'events' in s ? s.events : [] };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => (props.events === undefined
    ? useCalendarSources(props.status)
    : useCalendarSources(props.status, props.events as never)));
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
        const value = await step.run(current);
        if (value !== undefined) rec('returned', plain(value));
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

const GOLDEN = join(__dirname, 'useCalendarSources.useCalendarSources.golden.json');
let saved: unknown;

describe('useCalendarSources, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    saved = (window.mnemo as unknown as Record<string, unknown>)['calendarSources'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['calendarSources'] = saved;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
