// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickStudio, pinned before it is split (CONVENTIONS §4.3).
 *
 * The batch underneath (`useQuickBatch`, pinned on its own) is a scripted fake
 * here: its jobs are set by the script and the callbacks the studio hands it
 * are called directly. Each scenario mounts the hook on hand-built routes and
 * planes, plays its steps (picks, words, the rewrite answered, refused, thrown
 * or held, presses, planes placed, removed and reset, kept-picture events,
 * removals with the file kept or erased) and records, after every step: the
 * state the hook exposes, what the call returned, which returned functions
 * changed identity, and the journal of every side effect in order (storage
 * reads and writes, the rewrite and its door, the board writes, each callback
 * of the widget, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { QuickJob, QuickModel, QuickRouteRow } from './quickBatch';
import type { Artboard } from './studioBoardStore';
import type { UseQuickBatchOptions } from './useQuickBatch';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  jobs: [] as unknown[],
  batchOpts: null as unknown,
  startN: [] as number[],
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

vi.mock('./callCeiling', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./callCeiling')>()),
  withCeiling: (p: Promise<unknown>, ms: number, code: string) => { rec('withCeiling', ms, code); return p; },
}));
vi.mock('./promptComposer', async (importOriginal) => {
  const real = await importOriginal<typeof import('./promptComposer')>();
  return {
    ...real,
    improveImagePrompt: async (input: { words: string; modelLabel?: string; infer: (req: unknown) => Promise<unknown> }) => {
      rec('improveImagePrompt', { words: input.words, modelLabel: input.modelLabel ?? null });
      const reply = await input.infer({ ask: input.words });
      rec('improveImagePrompt.reply', reply);
      const a = await answer('compose') as { text?: string; composeError?: string };
      if (a && typeof a === 'object' && 'composeError' in a) throw new real.ComposeError(String(a.composeError));
      return a;
    },
  };
});
vi.mock('./useQuickBatch', () => {
  const fns = {
    start: (prompt: string, aspect: string, models: readonly { key: string }[]) => {
      rec('batch.start', prompt, aspect, models.map(m => m.key));
      return h.startN.shift() ?? 0;
    },
    remove: (id: string) => { rec('batch.remove', id); },
    retry: (id: string) => { rec('batch.retry', id); },
    clear: () => { rec('batch.clear'); },
    again: (id: string) => { rec('batch.again', id); },
    dismiss: (id: string) => { rec('batch.dismiss', id); },
  };
  return {
    useQuickBatch: (opts: unknown) => {
      h.batchOpts = opts;
      return { jobs: h.jobs, ...fns };
    },
  };
});

import { useQuickStudio, type QuickStudio, type UseQuickStudioOptions } from './useQuickStudio';

// ── The studio ────────────────────────────────────────────────────────────────
const ROUTES: QuickRouteRow[] = [
  { route: 'gemini', available: true, models: [{ id: 'imagen', label: 'Imagen', method: 'predict' }, { id: 'flash', method: 'generateContent', vendor: 'g' }] },
  { route: 'local', available: true, models: [{ id: 'sdxl', label: 'SDXL', method: 'generateContent', onDisk: true }] },
];
const board = (id: string, extra: Partial<Artboard> = {}): Artboard => ({
  id, x: 0, y: 0, w: 320, prompt: 'p', path: null, model: '', device: '', costUsd: null, route: 'gemini', aspect: '1:1',
  kit: '', sentPrompt: '', parentId: null, status: 'done', error: null, at: 1, ...extra,
} as unknown as Artboard);
const job = (boardId: string, stage: string, extra: Partial<QuickJob> = {}): QuickJob => ({
  jobId: `quick-${boardId}`, boardId, model: { key: 'gemini|imagen', route: 'gemini', id: 'imagen', label: 'Imagen', method: 'predict', vendor: '', local: false } as QuickModel,
  prompt: 'p', aspect: '1:1', parentId: null, stage, pct: null, preview: null, startedAt: null, error: null, released: null, ...extra,
} as QuickJob);

interface World {
  routes: QuickRouteRow[] | null;
  fallback: { route: string; modelId: string };
  boards: Artboard[];
  noInfer?: boolean;
  noDiscard?: boolean;
  shared: Set<string>;
}
let w: World;

type Step =
  | { label: string; run: (r: QuickStudio) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  set?: () => void;
  steps: Step[];
}
const S = (label: string, run: (r: QuickStudio) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const bo = (): UseQuickBatchOptions => h.batchOpts as UseQuickBatchOptions;
const kept = (label: string, detail: unknown): Step => S(label, () => { window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail })); });

const SCENARIOS: Scenario[] = [
  { name: 'nothing stored: the near view model is picked', steps: [S('look', () => {})] },
  { name: 'nothing stored, the near view model is not offered', set: () => { w.fallback = { route: 'openai', modelId: 'dalle' }; }, steps: [S('look', () => {})] },
  { name: 'no routes yet', set: () => { w.routes = null; }, steps: [S('look', () => {})] },
  { name: 'stored picks, one still offered', set: () => { localStorage.setItem('mnemo_studio_quick_picks', JSON.stringify(['local|sdxl', 'gone|x'])); }, steps: [S('look', () => {})] },
  { name: 'stored picks, none offered any more', set: () => { localStorage.setItem('mnemo_studio_quick_picks', JSON.stringify(['gone|x'])); }, steps: [S('look', () => {})] },
  { name: 'stored picks emptied by hand', set: () => { localStorage.setItem('mnemo_studio_quick_picks', '[]'); }, steps: [S('look', () => {})] },
  { name: 'stored picks unreadable', set: () => { h.answers['getThrows'] = [true]; }, steps: [S('look', () => {})] },
  {
    name: 'picks set and saved, and a storage that refuses',
    steps: [
      S('pick two', r => r.setPicks(['local|sdxl', 'gemini|flash'])),
      S('storage refuses', (r) => { h.answers['setThrows'] = [true]; r.setPicks(['gemini|flash']); }),
      S('pick none', (r) => { h.answers['setThrows'] = [false]; r.setPicks([]); }),
    ],
  },
  {
    name: 'words and the rewrite: blank, written, written again, restored',
    set: () => { h.answers['compose'] = [{ text: 'a cat, golden hour' }, { text: 'a cat, rim light' }]; },
    steps: [
      S('assist blank', r => r.assist()),
      S('restore with nothing', r => r.restoreWords()),
      S('type', r => r.setPrompt('  a cat  ')),
      S('assist', r => r.assist()),
      S('assist again', r => r.assist()),
      S('restore', r => r.restoreWords()),
    ],
  },
  {
    name: 'the rewrite with nothing picked names no model, and uses the app door',
    set: () => { w.routes = null; w.noInfer = true; h.answers['compose'] = [{ text: 'better' }]; },
    steps: [S('type', r => r.setPrompt('x')), S('assist', r => r.assist())],
  },
  {
    name: 'the rewrite refused: credit exhausted, then another code, then thrown raw',
    set: () => {
      h.answers['infer'] = [{ success: false, errorCode: 'CREDITS_EXHAUSTED: 0 left' }, { success: false, errorCode: 42 }, null];
      h.answers['compose'] = [{ composeError: 'NO_REPLY' }, { throws: new Error('COMPOSE_TIMEOUT') }, { throws: 'raw' }];
    },
    steps: [
      S('type', r => r.setPrompt('a dog')),
      S('assist', r => r.assist()),
      S('assist', r => r.assist()),
      S('typing clears the error', r => r.setPrompt('a dog!')),
      S('assist', r => r.assist()),
    ],
  },
  {
    name: 'a second press while the rewrite runs is ignored',
    set: () => { h.answers['compose'] = ['hold']; h.answers['compose:released'] = [{ text: 'slow' }]; },
    steps: [S('type', r => r.setPrompt('slow')), S('assist, not awaited', (r) => { void r.assist(); }), S('assist again', r => r.assist()), release('compose')],
  },
  {
    name: 'generate: nothing left keeps the typed words, a batch clears them',
    set: () => { h.answers['compose'] = [{ text: 'w2' }]; h.startN = [0, 2]; },
    steps: [S('type', r => r.setPrompt('w')), S('assist', r => r.assist()), S('generate 0', r => r.generate()), S('generate 2', r => r.generate())],
  },
  {
    name: 'planes: a batch on an empty board, a variation beside its parent, a parent gone, dropped, reset, landed',
    set: () => { w.boards = []; h.answers['land'] = [true]; },
    steps: [
      S('add a batch', () => bo().addPlanes([job('n1', 'queued'), job('n2', 'queued')])),
      S('add a variation', () => bo().addPlanes([job('n3', 'queued', { parentId: 'n1' }), job('n4', 'queued', { parentId: 'gone' })])),
      S('drop', () => bo().dropPlane('n2')),
      S('reset', () => bo().resetPlane('n1')),
      S('land', () => bo().land('n1', { success: true, data: { path: '/p/n1.png' } })),
    ],
  },
  {
    name: 'planes: a batch below planes already there',
    set: () => { w.boards = [board('o1', { x: 100, y: 50 }), board('o2', { x: -40, y: 400, aspect: '16:9' })]; },
    steps: [S('add', () => bo().addPlanes([job('m1', 'queued'), job('m2', 'queued', { parentId: 'o1' }), job('m3', 'queued')]))],
  },
  {
    name: 'kept pictures: events that say nothing, a hit, a hit with no vault name, and the planes saved up close',
    set: () => {
      w.boards = [board('k1', { path: 'C:\\stage\\a.png' }), board('k2', { path: '/stage/b.png' }), board('k3', { savedTo: 'v' } as Partial<Artboard>), board('k4')];
    },
    steps: [
      kept('no detail', undefined),
      kept('names not a list', { names: 'a.png' }),
      kept('no names', { names: [] }),
      kept('no hit', { names: ['z.png'], vaultLabel: 'Photos' }),
      S('look', r => [r.keptIn('k1'), r.keptIn('k2'), r.keptIn('k3'), r.keptIn('k4'), r.keptIn('zz')]),
      kept('hit a', { names: ['a.png', 7], vaultLabel: 'Photos' }),
      kept('hit b, no label', { names: ['b.png'], vaultLabel: 3 }),
      S('look', r => [r.keptIn('k1'), r.keptIn('k2'), r.keptIn('k3'), r.keptIn('k4')]),
      UNMOUNT,
      kept('after unmount', { names: ['a.png'] }),
    ],
  },
  {
    name: 'file shared: no plane, no path, shared, not shared',
    set: () => { w.boards = [board('f1'), board('f2', { path: '/p/f2.png' }), board('f3', { path: '/p/f3.png' })]; w.shared = new Set(['/p/f2.png']); },
    steps: [S('ask', r => [r.fileShared('zz'), r.fileShared('f1'), r.fileShared('f2'), r.fileShared('f3')])],
  },
  {
    name: 'remove a picture: unknown, still running, off the plan, from the disk with no file, a shared file',
    set: () => {
      w.boards = [board('r1', { path: '/p/r1.png' }), board('r2'), board('r3', { path: '/p/r3.png' }), board('r4', { path: '/p/shared.png' })];
      w.shared = new Set(['/p/shared.png']);
      h.jobs = [job('r0', 'drawing'), job('r1', 'done'), job('r2', 'failed'), job('r3', 'done'), job('r4', 'done')];
    },
    steps: [
      S('unknown', r => r.removePicture('quick-zz', 'disk')),
      S('running', r => r.removePicture('quick-r0', 'disk')),
      S('plan', r => r.removePicture('quick-r1', 'plan')),
      S('disk, no file', r => r.removePicture('quick-r2', 'disk')),
      S('disk, shared', r => r.removePicture('quick-r4', 'disk')),
    ],
  },
  {
    name: 'remove a picture from the disk: erased, refused with and without a reason, thrown, thrown raw',
    set: () => {
      w.boards = ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => board(id, { path: `/p/${id}.png` }));
      h.jobs = ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => job(id, 'done'));
      h.answers['discard'] = [{ success: true }, { success: false, error: 'EBUSY' }, { success: false }, { throws: new Error('STUDIO_CALL_TIMEOUT') }, { throws: 'raw' }];
    },
    steps: [
      S('d1', r => r.removePicture('quick-d1', 'disk')),
      S('d2', r => r.removePicture('quick-d2', 'disk')),
      S('d3', r => r.removePicture('quick-d3', 'disk')),
      S('d4', r => r.removePicture('quick-d4', 'disk')),
      S('d5', r => r.removePicture('quick-d5', 'disk')),
    ],
  },
  {
    name: 'remove a picture from the disk through the app bridge, answered with nothing',
    set: () => {
      w.noDiscard = true;
      w.boards = [board('e1', { path: '/p/e1.png' })];
      h.jobs = [job('e1', 'failed')];
      h.answers['discard'] = [undefined];
    },
    steps: [S('e1', r => r.removePicture('quick-e1', 'disk'))],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

function snapshot(r: QuickStudio, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  const { batch, ...rest } = r;
  return { state: plain({ ...rest, batchJobs: batch.jobs.map(j => j.jobId) }), changed, fns };
}

function optionsOf(): UseQuickStudioOptions {
  return {
    routes: w.routes,
    fallback: w.fallback,
    aspect: '4:3',
    boards: w.boards,
    setBoards: (next) => {
      const out = typeof next === 'function' ? next(w.boards) : next;
      rec('setBoards', out.map(b => ({ id: b.id, x: b.x, y: b.y, parentId: b.parentId, model: b.model, aspect: b.aspect, at: b.at })));
      w.boards = out;
    },
    land: (boardId, res) => { rec('land', boardId, res); return answer('land') as Promise<boolean | void>; },
    patch: (id, next) => { rec('patch', id, next); },
    eye: () => { rec('eye'); return { x: 500, y: 300 }; },
    errorText: (code) => { rec('errorText', code); return `E(${code})`; },
    t: (key, vars) => { rec('t', key, vars); return `${key}:${JSON.stringify(vars)}`; },
    ...(w.noDiscard ? {} : { discardFile: (p: string) => { rec('discardFile', p); return answer('discard') as Promise<{ success: boolean; error?: string }>; } }),
    removePlanes: (ids, keepFiles) => { rec('removePlanes', ids, keepFiles); },
    purgeHistory: (id) => { rec('purgeHistory', id); },
    pathShared: (path, except) => { rec('pathShared', path, except); return w.shared.has(path); },
    ...(w.noInfer ? {} : { infer: (req: unknown) => { rec('infer', req); return answer('infer'); } }),
  };
}

let saved: Record<string, unknown> = {};

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { compose: [{ text: 'rewritten' }], infer: [{ success: true, text: 'ok' }], land: [true], discard: [{ success: true }], getThrows: [false], setThrows: [false] };
  h.held = {};
  h.jobs = [];
  h.startN = [];
  w = { routes: ROUTES, fallback: { route: 'gemini', modelId: 'flash' }, boards: [], shared: new Set() };
  localStorage.clear();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['model'] = { infer: (req: unknown) => { rec('model.infer', req); return answer('infer'); } };
  m['theia'] = { generationDiscard: (p: string) => { rec('theia.generationDiscard', p); return answer('discard'); } };
  s.set?.();

  const store = window.localStorage;
  const getItem = store.getItem.bind(store);
  const setItem = store.setItem.bind(store);
  vi.spyOn(store, 'getItem').mockImplementation((k: string) => {
    rec('localStorage.getItem', k);
    if (h.answers['getThrows']?.[0] === true) throw new Error('denied');
    return getItem(k);
  });
  vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => {
    rec('localStorage.setItem', k, v);
    if (h.answers['setThrows']?.[0] === true) throw new Error('quota');
    setItem(k, v);
  });

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const realAdd = window.addEventListener.bind(window);
  const realRemove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
    if (type === 'mnemo:capture-pending') rec('addEventListener', type);
    realAdd(type, fn, o as AddEventListenerOptions);
  }) as typeof window.addEventListener);
  vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
    if (type === 'mnemo:capture-pending') rec('removeEventListener', type);
    realRemove(type, fn, o as EventListenerOptions);
  }) as typeof window.removeEventListener);

  const hook = renderHook(() => useQuickStudio(optionsOf()));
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
      // The widget re-renders with the planes and jobs the step wrote.
      if (mounted) hook.rerender();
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

const GOLDEN = join(__dirname, 'useQuickStudio.useQuickStudio.golden.json');

describe('useQuickStudio, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    saved = { model: m['model'], theia: m['theia'] };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    const m = window.mnemo as unknown as Record<string, unknown>;
    m['model'] = saved['model'];
    m['theia'] = saved['theia'];
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `${x.name}: ${x.message}` : x))); });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `${x.name}: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
