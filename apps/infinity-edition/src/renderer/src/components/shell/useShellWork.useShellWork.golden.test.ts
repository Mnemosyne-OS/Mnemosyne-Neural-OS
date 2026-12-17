// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useShellWork, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on scripted channels (ingest waves, the image
 * index pass, the document images, OCR, downloads, the dev simulator, the
 * ingest pause), pushes its events, ticks the OCR silence, switches the
 * instance off and on, and records, after every step: the rows and summary
 * the hook exposes, and the journal of every side effect in order (each
 * subscribe and unsubscribe, the pause read, the simulator held, the OCR idle
 * timers set and cleared, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  listeners: {} as Record<string, ((e: unknown) => void) | null>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? [{ success: true }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('../../lib/devWorkSimulator', () => ({
  onDevWork: (fn: (rows: unknown) => void) => {
    rec('onDevWork.subscribe');
    h.listeners['dev'] = fn as (e: unknown) => void;
    return () => { rec('onDevWork.unsubscribe'); h.listeners['dev'] = null; };
  },
  setSimulationHeld: (v: boolean) => { rec('setSimulationHeld', v); },
}));

import { useShellWork, type ShellWork } from './useShellWork';

const sub = (name: string, offReturns: 'fn' | 'nothing' = 'fn') => (fn: (e: unknown) => void) => {
  rec(`${name}.subscribe`);
  h.listeners[name] = fn;
  return offReturns === 'fn' ? () => { rec(`${name}.unsubscribe`); h.listeners[name] = null; } : undefined;
};

/** The bridge as a full app has it; a scenario may take parts away. */
function bridges(): Record<string, unknown> {
  return {
    docwatch: { onWave: sub('wave') },
    theia: { onIndexProgress: sub('index'), onDocImageProgress: sub('docImages') },
    ocr: { onProgress: sub('ocr') },
    activity: { on: sub('activity') },
    model: {
      embedState: () => { rec('model.embedState'); return answer('embedState'); },
      onEmbedState: sub('embed'),
    },
  };
}

type Step = { label: string; run: () => void } | { label: string; enabled: boolean } | { label: string; unmount: true };
interface Scenario {
  name: string;
  enabled?: boolean;
  set?: (m: Record<string, unknown>) => void;
  steps: Step[];
}
const push = (channel: string, e: unknown, label = `push ${channel}`): Step => ({ label, run: () => { h.listeners[channel]?.(e); } });
const tick = (ms: number): Step => ({ label: `tick ${ms}`, run: () => { vi.advanceTimersByTime(ms); } });
const release = (channel: string): Step => ({ label: `release ${channel}`, run: () => { h.held[channel]?.shift()?.(); } });
const wave = (extra: Record<string, unknown>) => ({ vaultId: 'v1', vaultName: 'Notes', processed: 3, fileCount: 10, etaSeconds: 42, kind: 'progress', status: 'running', ...extra });

const SCENARIOS: Scenario[] = [
  { name: 'mount', steps: [{ label: 'look', run: () => {} }] },
  {
    name: 'switched off at mount, on, then off with rows, then off again',
    enabled: false,
    steps: [
      { label: 'on', enabled: true },
      push('wave', wave({})),
      { label: 'off', enabled: false },
      { label: 'on again', enabled: true },
      { label: 'off with nothing', enabled: false },
      push('wave', wave({}), 'a push to the old listener'),
    ],
  },
  {
    name: 'no channels at all',
    set: (m) => { for (const k of ['docwatch', 'theia', 'ocr', 'activity', 'model']) m[k] = undefined; },
    steps: [{ label: 'look', run: () => {} }],
  },
  {
    name: 'channels with no subscribe method, and an unsubscribe that is not a function',
    set: (m) => {
      m['docwatch'] = {}; m['theia'] = {}; m['ocr'] = {}; m['activity'] = {};
      m['model'] = { onEmbedState: sub('embed', 'nothing') };
    },
    steps: [push('embed', { hold: true }), { label: 'off', enabled: false }],
  },
  {
    name: 'ingest waves: the question, a census, running, throttled, a second vault, done, deferred',
    steps: [
      push('wave', wave({ kind: 'pending' }), 'pending kind'),
      push('wave', wave({ status: 'pending' }), 'pending status'),
      push('wave', wave({ status: 'census' }), 'census'),
      push('wave', wave({}), 'running'),
      push('wave', wave({ status: 'throttled', processed: 5, etaSeconds: null }), 'throttled'),
      push('wave', wave({ vaultId: 'v2', vaultName: 'Code', processed: 1, fileCount: 2 }), 'another vault'),
      push('wave', wave({ kind: 'completed' }), 'completed'),
      push('wave', wave({ vaultId: 'v2', kind: 'deferred' }), 'deferred'),
    ],
  },
  {
    name: 'image index: counted, not measured, not numbers, finished',
    steps: [
      push('index', { vaultName: 'Photos', done: 4, total: 40 }),
      push('index', { vaultName: 'Photos', done: 0, total: 0 }),
      push('index', { vaultName: 'Photos', done: '1', total: '9' }),
      push('index', { finished: true }),
    ],
  },
  {
    name: 'document images: with a document, no vault, not measured, finished',
    steps: [
      push('docImages', { vault: 'Docs', done: 1, total: 3, document: 'report.pdf' }),
      push('docImages', { done: 2, total: 0 }),
      push('docImages', { vault: 'Docs', done: 3, total: 3 }),
      push('docImages', { finished: true }),
    ],
  },
  {
    name: 'OCR: queued, reading, a silence that drops the row, a last page that drops it',
    steps: [
      push('ocr', { filePath: 'C:\\docs\\scan.pdf', phase: 'queued', ahead: 2 }),
      push('ocr', { filePath: 'C:\\docs\\scan.pdf', phase: 'reading', page: 1, of: 5 }),
      push('ocr', { filePath: '/home/a/b.pdf', phase: 'reading', page: 2, of: 0 }),
      tick(60_000),
      push('ocr', { filePath: 'C:\\docs\\scan.pdf', phase: 'reading', page: 2, of: 5 }),
      tick(60_000),
      tick(30_000),
      push('ocr', { filePath: 'C:\\docs\\scan.pdf', phase: 'reading', page: 5, of: 5 }),
      push('ocr', { filePath: 'bare', phase: 'reading', page: 1, of: 1 }),
      push('ocr', { filePath: 'x.pdf', phase: 'reading', page: 1, of: 3 }),
      { label: 'unmount with a timer running', unmount: true },
    ],
  },
  {
    name: 'downloads: other activity, a float percent, no percent, a stage, a speed, nothing said, done',
    steps: [
      push('activity', { type: 'memory', label: 'x' }),
      push('activity', { type: 'download', label: 'Qwen3 12%', progress: 12.0033541, stage: 'fetching' }),
      push('activity', { type: 'download', label: 'Qwen3 40%', progress: 40, speed: '3 MB/s' }),
      push('activity', { type: 'download', label: 'Whisper' }),
      push('activity', { type: 'download', label: 'Kokoro', progress: 1, stage: '', speed: '' }),
      push('activity', { type: 'download', label: 'Qwen3 100%', done: true }),
      push('activity', { type: 'download', label: 'Whisper', done: true }),
    ],
  },
  {
    name: 'the dev simulator replaces only its own rows',
    steps: [
      push('wave', wave({})),
      push('dev', [{ id: 'sim-1', kind: 'ingest', subject: 'Sim', done: 1, total: 4, etaSeconds: 9, simulated: true }]),
      push('dev', [{ id: 'sim-2', kind: 'ocr', subject: 'Sim2', done: null, total: null, etaSeconds: null, simulated: true }]),
      push('dev', []),
    ],
  },
  {
    name: 'the pause: read held, pushed off, pushed on, with an ingest row',
    set: () => { h.answers['embedState'] = [{ success: true, data: { hold: true } }]; },
    steps: [push('wave', wave({})), push('embed', { hold: false }), push('embed', { hold: 1 })],
  },
  {
    name: 'the pause: a refused read, a read that throws',
    set: () => { h.answers['embedState'] = [{ success: false }]; },
    steps: [{ label: 'look', run: () => {} }],
  },
  {
    name: 'the pause: a read that throws',
    set: () => { h.answers['embedState'] = [{ throws: new Error('no model') }]; },
    steps: [{ label: 'look', run: () => {} }],
  },
  {
    name: 'the pause: answered and pushed after the instance went away',
    set: () => { h.answers['embedState'] = ['hold']; h.answers['embedState:released'] = [{ success: true, data: { hold: true } }]; },
    steps: [{ label: 'off', enabled: false }, release('embedState'), push('embed', { hold: true }, 'push to the old listener')],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

let saved: Record<string, unknown> = {};
const KEYS = ['docwatch', 'theia', 'ocr', 'activity', 'model'];

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  // Every play starts at the same instant: the OCR ticks move the clock.
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  h.answers = { embedState: [{ success: true, data: { hold: false } }] };
  h.held = {};
  h.listeners = {};
  const m = window.mnemo as unknown as Record<string, unknown>;
  Object.assign(m, bridges());
  s.set?.(m);

  const out: unknown[] = [];
  let enabled = s.enabled ?? true;
  const hook = renderHook((p: { enabled: boolean }) => useShellWork(p), { initialProps: { enabled } });
  await act(async () => { await flush(); });
  const take = (label: string, r: ShellWork) => { out.push({ step: label, state: plain(r), journal: h.j.splice(0) }); };
  take('mount', hook.result.current);
  let mounted = true;
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
      out.push({ step: step.label, journal: h.j.splice(0) });
      continue;
    }
    if ('enabled' in step) {
      enabled = step.enabled;
      hook.rerender({ enabled });
      await act(async () => { await flush(); });
    } else {
      await act(async () => { step.run(); await flush(); });
    }
    if (mounted) take(step.label, hook.result.current);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useShellWork.useShellWork.golden.json');

describe('useShellWork, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    saved = Object.fromEntries(KEYS.map(k => [k, m[k]]));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    const m = window.mnemo as unknown as Record<string, unknown>;
    for (const k of KEYS) m[k] = saved[k];
  });

  it('every scripted wave of work is listed exactly as before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      // Only the OCR silence timers are journaled: React schedules timers of its own.
      const idle = new Set<unknown>();
      const realSet = globalThis.setTimeout;
      const realClear = globalThis.clearTimeout;
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
        const id = realSet(fn, ms);
        if (ms === 90_000) { idle.add(id); rec('setTimeout', ms); }
        return id;
      }) as typeof setTimeout);
      vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((id?: ReturnType<typeof setTimeout>) => {
        if (idle.has(id)) rec('clearTimeout(idle)');
        realClear(id);
      }) as typeof clearTimeout);
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
