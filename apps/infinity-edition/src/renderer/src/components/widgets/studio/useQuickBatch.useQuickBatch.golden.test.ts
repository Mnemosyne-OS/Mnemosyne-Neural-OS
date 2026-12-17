// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickBatch, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on scripted doors (every picture answer, every
 * release of the local pipeline, every landing on the board), plays its steps
 * (presses, pushed progress, held answers released late, an unmount mid-chain)
 * and records, after every step: the jobs the hook exposes, what the press
 * returned, which returned functions changed identity, and the journal of
 * every side effect in order (each door call with its request, each deadline,
 * each board callback, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { QuickModel } from './quickBatch';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  progress: null as null | ((p: unknown) => void),
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

/** Answers one call from the script: a value, a throw, or held until released. */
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

vi.mock('./callCeiling', () => ({
  withCeiling: (p: Promise<unknown>, ms: number, code: string) => { rec('withCeiling', ms, code); return p; },
}));

import { useQuickBatch, type QuickBatch, type QuickDoors, type UseQuickBatchOptions } from './useQuickBatch';

const model = (key: string, local: boolean): QuickModel => ({
  key, route: local ? 'local' : 'gemini', id: `id-${key}`, label: key, method: 'generateContent', vendor: '', local,
} as QuickModel);
const CLOUD1 = model('c1', false);
const CLOUD2 = model('c2', false);
const LOCAL1 = model('l1', true);
const LOCAL2 = model('l2', true);
const LOCAL3 = model('l3', true);

const OK = (path: string) => ({ success: true, data: { path, model: 'm', device: 'gpu', costUsd: 0.01 } });

function doors(): QuickDoors {
  return {
    generateImage: (req) => { rec('doors.generateImage', req); return answer('generate') as ReturnType<QuickDoors['generateImage']>; },
    onProgress: (cb) => {
      rec('doors.onProgress.subscribe');
      h.progress = cb as (p: unknown) => void;
      return () => { rec('doors.onProgress.unsubscribe'); h.progress = null; };
    },
    unload: () => { rec('doors.unload'); return answer('unload'); },
  };
}

type Step =
  | { label: string; run: (r: QuickBatch) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  set?: () => void;
  /** Mount on the app's own bridge rather than injected doors. */
  appDoors?: boolean;
  /** Mount with no clock: the hook falls back on Date.now. */
  noClock?: boolean;
  steps: Step[];
}
const S = (label: string, run: (r: QuickBatch) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const pushProgress = (label: string, p: unknown): Step => S(label, () => { h.progress?.(p); });

const SCENARIOS: Scenario[] = [
  { name: 'mount', steps: [S('look', () => {})] },
  {
    name: 'start: an empty prompt, no models',
    steps: [S('blank', r => r.start('   ', '1:1', [CLOUD1])), S('no models', r => r.start('a cat', '1:1', []))],
  },
  {
    name: 'start: two cloud models land, one with no aspect',
    set: () => { h.answers['generate'] = [OK('/p/1.png'), OK('/p/2.png')]; },
    steps: [S('start', r => r.start('  a cat  ', '16:9', [CLOUD1, CLOUD2])), S('start no aspect', r => r.start('a dog', '', [CLOUD1]))],
  },
  {
    name: 'cloud answers: refused with and without a reason, thrown, thrown raw, drawn with no path',
    set: () => {
      h.answers['generate'] = [
        { success: false, error: 'QUOTA' }, { success: false }, { throws: new Error('IMAGE_TIMEOUT') }, { throws: 'raw' }, { success: true, data: {} }, null,
      ];
    },
    steps: [
      S('start 1', r => r.start('one', '1:1', [CLOUD1])),
      S('start 2', r => r.start('two', '1:1', [CLOUD1])),
      S('start 3', r => r.start('three', '1:1', [CLOUD1])),
      S('start 4', r => r.start('four', '1:1', [CLOUD1])),
      S('start 5', r => r.start('five', '1:1', [CLOUD1])),
      S('start 6', r => r.start('six', '1:1', [CLOUD1])),
    ],
  },
  {
    name: 'landing: unreadable, thrown, nothing said',
    set: () => {
      h.answers['generate'] = [OK('/p/a.png')];
      h.answers['land'] = [false, { throws: new Error('board gone') }, undefined, true];
    },
    steps: [
      S('unreadable', r => r.start('a', '1:1', [CLOUD1])),
      S('thrown', r => r.start('b', '1:1', [CLOUD1])),
      S('nothing said', r => r.start('c', '1:1', [CLOUD1])),
      S('true', r => r.start('d', '1:1', [CLOUD1])),
    ],
  },
  {
    name: 'local chain: one at a time, released after each, a cloud one leaves at once',
    set: () => {
      h.answers['generate'] = ['hold', 'hold', 'hold'];
      h.answers['generate:released'] = [OK('/p/c.png'), OK('/p/l1.png'), { success: false, error: 'OOM' }];
      h.answers['unload'] = [{ ok: true }, { throws: new Error('UNLOAD_TIMEOUT') }];
    },
    steps: [
      S('start', r => r.start('mix', '3:2', [LOCAL1, CLOUD1, LOCAL2])),
      release('generate'), release('generate'), release('generate'),
    ],
  },
  {
    name: 'local chain: a press while it runs joins the queue',
    set: () => {
      h.answers['generate'] = ['hold', 'hold', 'hold'];
      h.answers['generate:released'] = [OK('/p/1.png'), OK('/p/2.png'), OK('/p/3.png')];
    },
    steps: [
      S('start one', r => r.start('first', '1:1', [LOCAL1])),
      S('start two more', r => r.start('second', '1:1', [LOCAL2, LOCAL3])),
      release('generate'), release('generate'), release('generate'),
    ],
  },
  {
    name: 'progress pushed: another kind, no job, another prefix, a job of the batch, an unknown quick job',
    set: () => { h.answers['generate'] = ['hold']; h.answers['generate:released'] = [OK('/p/1.png')]; },
    steps: [
      S('start', r => r.start('p', '1:1', [LOCAL1])),
      pushProgress('another kind', { kind: 'upscale', pct: 10, jobId: 'quick-b1000' }),
      pushProgress('no job', { kind: 'generate', pct: 10 }),
      pushProgress('another prefix', { kind: 'generate', pct: 10, jobId: 'chat-1' }),
      pushProgress('ours', { kind: 'generate', pct: 42, stage: 'drawing', jobId: 'quick-b1000', preview: 'data:x' }),
      pushProgress('ours, null pct', { kind: 'generate', pct: null, jobId: 'quick-b1000' }),
      pushProgress('unknown quick job', { kind: 'generate', pct: 5, jobId: 'quick-zz' }),
      release('generate'),
    ],
  },
  {
    name: 'remove: unknown, a running job, a queued one',
    set: () => { h.answers['generate'] = ['hold', 'hold']; h.answers['generate:released'] = [OK('/p/1.png'), OK('/p/2.png')]; },
    steps: [
      S('start', r => r.start('q', '1:1', [LOCAL1, LOCAL2, LOCAL3])),
      S('remove unknown', r => r.remove('quick-zz')),
      S('remove the running one', r => r.remove('quick-b1000')),
      S('remove a queued one', r => r.remove('quick-b1001')),
      release('generate'), release('generate'),
    ],
  },
  {
    name: 'retry: unknown, not failed, a failed cloud job, a failed local job',
    set: () => {
      h.answers['generate'] = [{ success: false, error: 'E1' }, { success: false, error: 'E2' }, OK('/p/ok.png'), OK('/p/ok2.png')];
    },
    steps: [
      S('start', r => r.start('r', '1:1', [CLOUD1, LOCAL1])),
      S('retry unknown', r => r.retry('quick-zz')),
      S('retry the cloud one', r => r.retry('quick-b1000')),
      S('retry it again (done now)', r => r.retry('quick-b1000')),
      S('retry the local one', r => r.retry('quick-b1001')),
    ],
  },
  {
    name: 'clear, dismiss and again',
    set: () => {
      h.answers['generate'] = [OK('/p/1.png'), 'hold', OK('/p/3.png'), OK('/p/4.png'), OK('/p/5.png')];
      h.answers['generate:released'] = [OK('/p/2.png')];
    },
    steps: [
      S('start', r => r.start('c', '1:1', [CLOUD1, LOCAL1])),
      S('again unknown', r => r.again('quick-zz')),
      S('again an unfinished one', r => r.again('quick-b1001')),
      S('dismiss an unfinished one', r => r.dismiss('quick-b1001')),
      S('again the cloud one', r => r.again('quick-b1000')),
      release('generate'),
      S('again the local one', r => r.again('quick-b1001')),
      S('dismiss the cloud one', r => r.dismiss('quick-b1000')),
      S('start more', r => r.start('d', '', [CLOUD2])),
      S('clear', r => r.clear()),
    ],
  },
  {
    name: 'unmounted mid-chain: the answer lands, nothing new starts',
    set: () => { h.answers['generate'] = ['hold']; h.answers['generate:released'] = [OK('/p/1.png')]; },
    steps: [S('start', r => r.start('u', '1:1', [LOCAL1, LOCAL2])), UNMOUNT, release('generate')],
  },
  {
    name: 'the app bridge and the wall clock',
    appDoors: true,
    noClock: true,
    set: () => { h.answers['generate'] = [OK('/p/1.png')]; },
    steps: [S('start', r => r.start('w', '1:1', [CLOUD1, LOCAL1])), S('retry nothing', r => r.retry('x'))],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

function snapshot(r: QuickBatch, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r.jobs), changed, fns };
}

let saved: Record<string, unknown> = {};

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { generate: [OK('/p/x.png')], land: [true], unload: [{ ok: true }] };
  h.held = {};
  h.progress = null;
  const m = window.mnemo as unknown as Record<string, unknown>;
  const d = doors();
  m['theia'] = { generateImage: (req: unknown) => { rec('theia.generateImage', req); return answer('generate'); }, onProgress: (cb: (p: unknown) => void) => { rec('theia.onProgress.subscribe'); h.progress = cb; return () => { rec('theia.onProgress.unsubscribe'); }; } };
  m['forge'] = { unload: () => { rec('forge.unload'); return answer('unload'); } };
  s.set?.();

  // Each read of the clock is 100 ms after the last: a batch's ids never collide.
  let tick = 900;
  const opts: UseQuickBatchOptions = {
    addPlanes: (jobs) => { rec('addPlanes', jobs.map(j => j.boardId)); },
    land: (boardId, res) => { rec('land', boardId, res); return answer('land') as Promise<boolean | void>; },
    dropPlane: (boardId) => { rec('dropPlane', boardId); },
    resetPlane: (boardId) => { rec('resetPlane', boardId); },
    newId: (now) => { rec('newId', now); return `b${now}`; },
    ...(s.appDoors ? {} : { doors: d }),
    ...(s.noClock ? {} : { now: () => { rec('now'); tick += 100; return tick; } }),
  };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useQuickBatch(opts));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string, returned?: unknown) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, returned: plain(returned), changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    let returned: unknown;
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        returned = await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label, returned);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useQuickBatch.useQuickBatch.golden.json');

describe('useQuickBatch, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    saved = { theia: m['theia'], forge: m['forge'] };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    const m = window.mnemo as unknown as Record<string, unknown>;
    m['theia'] = saved['theia'];
    m['forge'] = saved['forge'];
  });

  it('every scripted batch exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
