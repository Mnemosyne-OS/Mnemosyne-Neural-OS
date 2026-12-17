// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useProcessSample's `sample`, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (`metrics.get` and
 * `runtime.list` answered, refused, thrown, held and released late, or never
 * answered), then plays timer ticks, visibility changes, releases, a switch
 * off and an unmount. After every step: the state the hook returns and the
 * ordered journal (each bridge call, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { useProcessSample, PROCESS_POLL_MS } from './useProcessSample';
import { checkGolden, playTwice, plain } from '../../../../testing/goldenKit';

const j: unknown[][] = [];
const rec = (...e: unknown[]) => { j.push(e); };

/** Per channel: the scripted answers, in order (the last repeats). */
let answers: Record<string, unknown[]> = {};
let held: Record<string, Array<() => void>> = {};
let releaseWith: Record<string, unknown[]> = {};

function answer(channel: string): Promise<unknown> {
  rec(channel);
  const list = answers[channel] ?? [];
  const a = list.length > 1 ? list.shift() : list[0];
  const settle = (v: unknown, resolve: (x: unknown) => void, reject: (e: unknown) => void) => {
    if (v && typeof v === 'object' && 'throws' in (v as object)) reject((v as { throws: unknown }).throws);
    else resolve(v);
  };
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (held[channel] ??= []).push(() => settle((releaseWith[channel] ?? [{}]).shift(), resolve, reject));
    });
  }
  if (a === 'never') return new Promise(() => {});
  return new Promise((resolve, reject) => settle(a, resolve, reject));
}

const ROWS = { rows: [{ pid: 1, kind: 'main', cpu: 3 }], total: 1 };
const METRICS = { appProcesses: ROWS, cpuCores: [10, 20, 30, 40] };
const METRICS_NO_BLOCK = { cpuCores: [] };
const RUNTIMES = { success: true, data: { runtimes: [{ id: 'llama', busy: false }], cloudCalls: [{ model: 'claude', at: 1 }] } };
const RUNTIMES_NO_CALLS = { success: true, data: { runtimes: [{ id: 'whisper' }] } };

type Step = { label: string; run: (ctl: Ctl) => void };
interface Ctl { rerender: (enabled: boolean) => void; unmount: () => void }
interface Scenario { name: string; enabled?: boolean; cores?: number; set?: () => void; steps: Step[] }
const S = (label: string, run: (ctl: Ctl) => void): Step => ({ label, run });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const release = (ch: string): Step => S(`release ${ch}`, () => { held[ch]?.shift()?.(); });
const hide = (hidden: boolean): Step => S(hidden ? 'hide' : 'show', () => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
});

const SCENARIOS: Scenario[] = [
  { name: 'both answer at once', steps: [tick(0), tick(PROCESS_POLL_MS)] },
  { name: 'switched off from the start', enabled: false, steps: [tick(0), tick(PROCESS_POLL_MS)] },
  { name: 'a sample with no process block, cores from the renderer', set: () => { answers['metrics.get'] = [METRICS_NO_BLOCK]; answers['runtime.list'] = [RUNTIMES_NO_CALLS]; }, cores: 6, steps: [tick(0)] },
  { name: 'no cores known anywhere', set: () => { answers['metrics.get'] = [null]; }, cores: 0, steps: [tick(0)] },
  { name: 'both thrown: an error', set: () => { answers['metrics.get'] = [{ throws: new Error('worker gone') }]; answers['runtime.list'] = [{ throws: new Error('bridge') }]; }, steps: [tick(0)] },
  { name: 'both thrown, a raw reason', set: () => { answers['metrics.get'] = [{ throws: 'raw' }]; answers['runtime.list'] = [{ throws: 'raw2' }]; }, steps: [tick(0)] },
  { name: 'metrics thrown, the list read', set: () => { answers['metrics.get'] = [{ throws: new Error('wmi') }]; }, steps: [tick(0)] },
  { name: 'metrics thrown and the list refused: both said', set: () => { answers['metrics.get'] = [{ throws: new Error('wmi') }]; answers['runtime.list'] = [{ success: false, error: 'NOPE' }]; }, steps: [tick(0)] },
  { name: 'metrics thrown and the list thrown late', set: () => { answers['metrics.get'] = [{ throws: new Error('wmi') }, METRICS]; answers['runtime.list'] = [{ success: false }]; }, steps: [tick(0)] },
  { name: 'the list thrown, metrics read', set: () => { answers['runtime.list'] = [{ throws: new Error('list') }]; }, steps: [tick(0)] },
  {
    name: 'the list refused, with and without a reason, then absent',
    set: () => { answers['runtime.list'] = [{ success: false, error: 'NOPE' }, { success: false }, null, { success: true }]; },
    steps: [tick(0), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'the machine sample is slow: the list is drawn first',
    set: () => { answers['metrics.get'] = ['hold', METRICS]; releaseWith['metrics.get'] = [METRICS]; },
    steps: [tick(0), S('look', () => {}), release('metrics.get'), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'slow machine sample after a ready one: the early list merges',
    set: () => { answers['metrics.get'] = [METRICS, 'hold']; answers['runtime.list'] = [RUNTIMES, RUNTIMES_NO_CALLS]; releaseWith['metrics.get'] = [METRICS_NO_BLOCK]; },
    steps: [tick(0), tick(PROCESS_POLL_MS), release('metrics.get')],
  },
  {
    name: 'a read still in flight: the next tick reads the list alone',
    set: () => {
      answers['metrics.get'] = [METRICS, 'hold'];
      answers['runtime.list'] = [RUNTIMES, RUNTIMES, RUNTIMES_NO_CALLS, 'hold', { success: false }, { throws: new Error('late') }];
      releaseWith['metrics.get'] = [METRICS];
      releaseWith['runtime.list'] = [RUNTIMES];
    },
    steps: [
      tick(0), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS),
      release('runtime.list'), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), release('metrics.get'),
    ],
  },
  {
    name: 'list alone before anything was ready',
    set: () => { answers['metrics.get'] = ['hold']; answers['runtime.list'] = [{ success: false }, RUNTIMES]; },
    steps: [tick(0), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'hidden: forgets, asks nothing; shown: reads at once',
    steps: [tick(0), hide(true), tick(PROCESS_POLL_MS), hide(false), tick(0)],
  },
  {
    name: 'an answer from a showing that is over is dropped',
    set: () => {
      answers['metrics.get'] = ['hold', METRICS];
      answers['runtime.list'] = ['hold', RUNTIMES];
      releaseWith['metrics.get'] = [METRICS];
      releaseWith['runtime.list'] = [RUNTIMES_NO_CALLS];
    },
    steps: [tick(0), hide(true), hide(false), release('runtime.list'), release('metrics.get'), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'a list-alone answer from a showing that is over is dropped',
    set: () => {
      answers['metrics.get'] = [METRICS, 'hold', METRICS];
      answers['runtime.list'] = [RUNTIMES, RUNTIMES, 'hold', RUNTIMES];
      releaseWith['runtime.list'] = [RUNTIMES_NO_CALLS];
    },
    steps: [tick(0), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), hide(true), hide(false), release('runtime.list')],
  },
  {
    name: 'switched off and on again',
    steps: [tick(0), S('off', c => c.rerender(false)), tick(PROCESS_POLL_MS), S('on', c => c.rerender(true)), tick(0)],
  },
  {
    name: 'unmounted with reads in flight',
    set: () => { answers['metrics.get'] = ['hold']; answers['runtime.list'] = ['hold']; releaseWith['runtime.list'] = [RUNTIMES]; releaseWith['metrics.get'] = [METRICS]; },
    steps: [tick(0), S('unmount', c => c.unmount()), release('runtime.list'), release('metrics.get'), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'unmounted before the first tick',
    steps: [S('unmount', c => c.unmount()), tick(PROCESS_POLL_MS)],
  },
  {
    name: 'main never answers: the ceiling',
    set: () => { answers['metrics.get'] = ['never', METRICS]; answers['runtime.list'] = ['never', RUNTIMES]; },
    steps: [tick(0), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS), tick(PROCESS_POLL_MS)],
  },
];

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

let savedCores: PropertyDescriptor | undefined;

async function play(s: Scenario): Promise<unknown> {
  j.length = 0;
  answers = { 'metrics.get': [METRICS], 'runtime.list': [RUNTIMES] };
  held = {};
  releaseWith = {};
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => s.cores ?? 8 });
  const m = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  m['metrics'] = { ...m['metrics'], get: () => answer('metrics.get') };
  m['runtime'] = { ...m['runtime'], list: () => answer('runtime.list') };
  s.set?.();

  const out: unknown[] = [];
  let alive = true;
  const hook = renderHook(({ enabled }) => useProcessSample(enabled), { initialProps: { enabled: s.enabled ?? true } });
  const ctl: Ctl = {
    rerender: (enabled) => hook.rerender({ enabled }),
    unmount: () => { hook.unmount(); alive = false; },
  };
  out.push({ step: 'mount', state: plain(hook.result.current), journal: j.splice(0) });
  for (const step of s.steps) {
    await act(async () => { step.run(ctl); await flush(); });
    out.push({ step: step.label, state: alive ? plain(hook.result.current) : null, journal: j.splice(0) });
  }
  if (alive) hook.unmount();
  return out;
}

const GOLDEN = join(__dirname, 'useProcessSample.sample.golden.json');

describe('useProcessSample sample, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedCores = Object.getOwnPropertyDescriptor(navigator, 'hardwareConcurrency');
    for (const level of ['warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { rec(`console.${level}`, ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (savedCores) Object.defineProperty(navigator, 'hardwareConcurrency', savedCores);
    else delete (navigator as unknown as Record<string, unknown>)['hardwareConcurrency'];
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  });

  it('every scripted sampling session reads and shows exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
