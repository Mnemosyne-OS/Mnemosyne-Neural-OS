// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTodoAlarms (its `tick` above all), pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * Each scenario mounts the engine on a pinned clock with a scripted store and
 * schedule, plays seconds going by, edits to the tasks, acknowledgements, pref
 * switches and an unmount, and records after every step: what the hook exposes
 * (who rings, since when, the clock it publishes) and the ordered journal
 * (chimes with their volume, silences, OS notifications, rings recorded,
 * published ringing sets, taskbar flashes).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface Alarm { enabled: boolean; due?: number | null; sound?: boolean }
interface Row { tab: string; task: { id: string; text: string; completed?: boolean; alarm?: Alarm } }

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  rows: [] as Row[],
  status: 'ready',
  prefs: { alarmOsToast: true, alarmTaskbarFlash: true },
  ack: null as null | ((id: string) => void),
  permission: 'granted' as string,
  notificationThrows: false,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('./todoStore', () => ({ useTodoStore: () => ({ data: { rows: h.rows }, status: h.status }) }));
vi.mock('./todoShared', () => ({ allTasks: (d: { rows: Row[] }) => d.rows }));
vi.mock('./todoActions', () => ({ markAlarmFired: (id: string, at: number) => { h.j.push(['markAlarmFired', id, at]); return Promise.resolve(); } }));
vi.mock('./todoAlarm', () => ({
  nextRingAt: (a: Alarm | undefined) => (a && a.enabled ? a.due ?? null : null),
  RING_REPEAT_MS: 20_000,
  RING_REPEAT_MAX: 5,
}));
vi.mock('./todoRingAck', () => ({
  onRingAcknowledged: (fn: (id: string) => void) => { h.j.push(['onRingAcknowledged.subscribe']); h.ack = fn; return () => { h.j.push(['onRingAcknowledged.unsubscribe']); h.ack = null; }; },
}));
vi.mock('./todoChime', () => ({
  playRing: (a: Alarm, volume: number) => { h.j.push(['playRing', a.due ?? null, volume]); },
  stopRing: () => { h.j.push(['stopRing']); },
}));
vi.mock('../../../lib/notificationPrefs', () => ({ useNotificationPrefs: () => h.prefs }));
vi.mock('../../../lib/windowAttention', () => ({ holdWindowAttention: (who: string, on: boolean) => { h.j.push(['holdWindowAttention', who, on]); } }));

import { useTodoAlarms, readRingingIds } from './useTodoAlarms';

// ── The script ────────────────────────────────────────────────────────────────
const T0 = new Date('2026-12-11T09:00:00Z').getTime();
const row = (id: string, alarm?: Alarm, completed = false, tab = 'wip'): Row => ({ tab, task: { id, text: `task ${id}`, completed, ...(alarm ? { alarm } : {}) } });
const ringing = (due: number, sound = true): Alarm => ({ enabled: true, due, sound });

type Api = ReturnType<typeof useTodoAlarms>;
type Step = { label: string; run: () => unknown; rerender?: boolean } | { label: string; unmount: true };
interface Scenario { name: string; labels?: { title: string; enabled?: boolean }; set?: () => void; steps: Step[] }
const S = (label: string, run: () => unknown): Step => ({ label, run });
/** Changes what the store holds, then renders (the engine reads its data on render). */
const D = (label: string, run: () => unknown): Step => ({ label, run, rerender: true });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const ack = (id: string): Step => S(`ack ${id}`, () => { h.ack?.(id); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };

const SCENARIOS: Scenario[] = [
  { name: 'store not ready: nothing, then ready', set: () => { h.status = 'loading'; h.rows = [row('a', ringing(T0 - 1000))]; }, steps: [tick(1000), D('ready', () => { h.status = 'ready'; }), tick(1000)] },
  { name: 'a secondary window: inert', labels: { title: 'Rappel', enabled: false }, set: () => { h.rows = [row('a', ringing(T0 - 1000))]; }, steps: [tick(1000)] },
  { name: 'no reminder anywhere: the clock is not published', set: () => { h.rows = [row('a'), row('b', { enabled: false, due: T0 - 1 })]; }, steps: [tick(1000), tick(1000)] },
  {
    name: 'a reminder in the future: the clock runs, it rings when due, chimes on its repeat up to the cap',
    set: () => { h.rows = [row('a', ringing(T0 + 1500))]; },
    steps: [tick(1000), tick(1000), tick(19_000), tick(1000), tick(20_000), tick(20_000), tick(20_000), tick(20_000)],
  },
  {
    name: 'a silent reminder: rings with no chime',
    set: () => { h.rows = [row('a', ringing(T0 - 5, false))]; },
    steps: [tick(20_000)],
  },
  {
    name: 'answered: off the screen at once, the same instant never rung twice, a moved schedule rings again',
    set: () => { h.rows = [row('a', ringing(T0 - 1000)), row('b', ringing(T0 - 2000), false, 'perso')]; },
    steps: [
      ack('a'), ack('a'), ack('ghost'), tick(1000),
      D('a rescheduled, still past', () => { h.rows = [row('a', ringing(T0 + 500)), h.rows[1]!]; }), tick(1000),
      ack('b'), tick(1000),
    ],
  },
  {
    name: 'a ring ends when the task is finished, switched off, or deleted',
    set: () => { h.rows = [row('a', ringing(T0 - 1)), row('b', ringing(T0 - 1)), row('c', ringing(T0 - 1)), row('d', ringing(T0 - 1))]; },
    steps: [
      D('a finished', () => { h.rows = [row('a', ringing(T0 - 1), true), ...h.rows.slice(1)]; }), tick(1000),
      D('b switched off', () => { h.rows = [h.rows[0]!, row('b', { enabled: false, due: T0 - 1 }), ...h.rows.slice(2)]; }), tick(1000),
      D('c alarm removed', () => { h.rows = [h.rows[0]!, h.rows[1]!, row('c'), h.rows[3]!]; }), tick(1000),
      ack('d'),
      D('d deleted', () => { h.rows = h.rows.slice(0, 3); }), tick(1000),
    ],
  },
  {
    name: 'deleted mid-ring, and an answered task deleted then brought back at the same instant',
    set: () => { h.rows = [row('a', ringing(T0 - 1)), row('b', ringing(T0 - 1))]; },
    steps: [
      D('a deleted while ringing', () => { h.rows = [h.rows[1]!]; }), tick(1000),
      ack('b'),
      D('b deleted', () => { h.rows = []; }), tick(1000),
      D('b back, same instant', () => { h.rows = [row('b', ringing(T0 - 1))]; }), tick(1000),
    ],
  },
  {
    name: 'a finished task with an alarm does not ring',
    set: () => { h.rows = [row('a', ringing(T0 - 1), true)]; },
    steps: [tick(1000)],
  },
  {
    name: 'the OS toast: switched off, denied, missing, throwing',
    set: () => { h.rows = [row('a', ringing(T0 - 1))]; h.prefs = { alarmOsToast: false, alarmTaskbarFlash: true }; },
    steps: [
      D('toast on, denied', () => { h.prefs = { alarmOsToast: true, alarmTaskbarFlash: true }; h.permission = 'denied'; h.rows = [...h.rows, row('b', ringing(T0 - 1))]; }), tick(1000),
      D('no Notification', () => { (globalThis as Record<string, unknown>)['Notification'] = undefined; h.rows = [...h.rows, row('c', ringing(T0 - 1))]; }), tick(1000),
      D('a throwing Notification', () => { (globalThis as Record<string, unknown>)['Notification'] = FakeNotification; h.permission = 'granted'; h.notificationThrows = true; h.rows = [...h.rows, row('d', ringing(T0 - 1))]; }), tick(1000),
    ],
  },
  {
    name: 'the taskbar flash: on while ringing, gated by its switch, cleared when silent',
    set: () => { h.rows = [row('a', ringing(T0 - 1))]; },
    steps: [
      D('flash switched off', () => { h.prefs = { alarmOsToast: true, alarmTaskbarFlash: false }; }),
      D('flash switched on', () => { h.prefs = { alarmOsToast: true, alarmTaskbarFlash: true }; }),
      ack('a'),
    ],
  },
  {
    name: 'closed mid-ring: the timer stops and the sound with it',
    set: () => { h.rows = [row('a', ringing(T0 - 1))]; },
    steps: [UNMOUNT, tick(20_000)],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(T0);
  h.j.length = 0;
  h.rows = [];
  h.status = 'ready';
  h.prefs = { alarmOsToast: true, alarmTaskbarFlash: true };
  h.ack = null;
  h.permission = 'granted';
  h.notificationThrows = false;
  s.set?.();
  const labels = s.labels ?? { title: 'Rappel' };

  const out: unknown[] = [];
  const hook = renderHook(() => useTodoAlarms(labels));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string) => { out.push({ step: label, state: plain(hook.result.current), journal: h.j.splice(0) }); };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else {
      await act(async () => {
        await step.run();
        if (step.rerender) hook.rerender();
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

const GOLDEN = join(__dirname, 'useTodoAlarms.useTodoAlarms.tick.golden.json');
const realNotification = (globalThis as Record<string, unknown>)['Notification'];

class FakeNotification {
  static get permission(): string { return h.permission; }
  onerror: (() => void) | null = null;
  constructor(title: string, o: { body: string; silent: boolean }) {
    if (h.notificationThrows) throw new Error('no toast service');
    rec('new Notification', title, o);
  }
}

function onRinging(): void { rec('ringing published', [...readRingingIds()]); }

describe('useTodoAlarms, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: T0 });
    window.addEventListener('mnemo:todo-ringing', onRinging);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.removeEventListener('mnemo:todo-ringing', onRinging);
    (globalThis as Record<string, unknown>)['Notification'] = realNotification;
  });

  it('every scripted ring does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      Object.defineProperty(globalThis, 'Notification', { configurable: true, writable: true, value: FakeNotification });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
