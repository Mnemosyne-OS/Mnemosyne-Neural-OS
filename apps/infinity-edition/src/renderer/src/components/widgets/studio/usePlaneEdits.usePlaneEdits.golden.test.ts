// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePlaneEdits, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on hand-built planes and scripted
 * collaborators (the board's setters apply what they are given to the planes
 * the next render sees), plays its steps (edits in place produced, refused or
 * thrown, files written to staging, undo and redo by call and by keystroke,
 * field and layer steps, retired files swept or kept, an unmount) and records,
 * after every step: the labels the hook exposes, what the call returned, which
 * returned functions changed identity, the planes and folders, and the journal
 * of every side effect in order (each collaborator called with its argument,
 * each bridge call, keystrokes taken or left, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { Artboard } from './studioBoardStore';
import type { LayerGroup } from './layerTree';

type Answer = unknown | { throws: unknown };

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('./callCeiling', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./callCeiling')>()),
  withCeiling: (p: Promise<unknown>, ms: number, code: string) => { rec('withCeiling', ms, code); return p; },
}));

import { usePlaneEdits, type PlaneEdits, type PlaneEditDeps } from './usePlaneEdits';

// ── The board ─────────────────────────────────────────────────────────────────
const plane = (id: string, extra: Partial<Artboard> = {}): Artboard => ({
  id, x: 0, y: 0, w: 300, prompt: id, path: `/p/${id}.png`, status: 'ready', error: null, route: 'gemini', aspect: '1:1',
  parentId: null, ...extra,
} as unknown as Artboard);
const P1 = plane('p1', { rot: 90, flipX: true } as Partial<Artboard>);
const P2 = plane('p2');
const NOFILE = plane('nf', { path: null });
const G1 = { id: 'g1', name: 'Folder', collapsed: false } as unknown as LayerGroup;

interface World { boards: Artboard[]; groups: LayerGroup[]; busy: boolean; active: boolean | null }
let w: World;

type Step =
  | { label: string; run: (r: PlaneEdits) => unknown }
  | { label: string; unmount: true };
interface Scenario { name: string; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: PlaneEdits) => unknown): Step => ({ label, run });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const key = (label: string, init: KeyboardEventInit, target?: () => EventTarget): Step => S(label, () => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  (target ? target() : window).dispatchEvent(e);
  rec('keydown.defaultPrevented', e.defaultPrevented);
});
const produce = () => () => { rec('produce'); return answer('produce') as Promise<string>; };
const edit = (label: string, id: string, neutral?: Record<string, unknown>): Step =>
  S(label, r => r.applyToPlane(w.boards.find(b => b.id === id) ?? NOFILE, produce(), label, neutral));
const fieldsOf = (id: string, before: Record<string, unknown>, after: Record<string, unknown>) => ({ id, before, after } as never);
const element = (tag: string, editable = false) => () => {
  const el = document.createElement(tag);
  if (editable) Object.defineProperty(el, 'isContentEditable', { value: true });
  document.body.appendChild(el);
  return el;
};

const SCENARIOS: Scenario[] = [
  { name: 'mount', steps: [S('look', () => {})] },
  {
    name: 'write to staging: written, refused with and without a reason, answered with no path, nothing, thrown',
    set: () => {
      h.answers['write'] = [
        { success: true, data: { path: '/stage/a.png' } }, { success: false, error: 'DISK' }, { success: false },
        { success: true, data: {} }, null, { throws: new Error('STUDIO_CALL_TIMEOUT') },
      ];
    },
    steps: [
      S('write', r => r.writeStaged('data:a', '-a')),
      S('refused', r => r.writeStaged('data:b', '-b').catch((e: Error) => `threw ${e.message}`)),
      S('refused silent', r => r.writeStaged('data:c', '-c').catch((e: Error) => `threw ${e.message}`)),
      S('no path', r => r.writeStaged('data:d', '-d').catch((e: Error) => `threw ${e.message}`)),
      S('nothing', r => r.writeStaged('data:e', '-e').catch((e: Error) => `threw ${e.message}`)),
      S('thrown', r => r.writeStaged('data:f', '-f').catch((e: Error) => `threw ${e.message}`)),
    ],
  },
  {
    name: 'edits in place: done with baked fields, refused with an error, thrown raw, no file, busy',
    set: () => { h.answers['produce'] = ['/p/p1-v2.png', { throws: new Error('UPSCALE_FAILED') }, { throws: 'raw' }]; },
    steps: [
      edit('upscale', 'p1', { rot: 0, flipX: false }),
      edit('erase', 'p1'),
      edit('remove bg', 'p2'),
      edit('no file', 'nf'),
      S('busy', () => { w.busy = true; }),
      edit('while busy', 'p2'),
    ],
  },
  {
    name: 'undo and redo of edits: nothing to take back, back, forward, a new edit clears the way forward',
    set: () => { h.answers['produce'] = ['/p/p1-v2.png', '/p/p2-v2.png', '/p/p1-v3.png']; },
    steps: [
      S('undo nothing', r => r.step('undo')), S('redo nothing', r => r.step('redo')),
      edit('upscale', 'p1'), edit('denoise', 'p2'),
      S('undo', r => r.step('undo')), S('undo', r => r.step('undo')), S('undo past the start', r => r.step('undo')),
      S('redo', r => r.step('redo')),
      edit('crop', 'p1'),
      S('redo nothing', r => r.step('redo')),
    ],
  },
  {
    name: 'field steps: nothing real, one gesture folded, undone and redone, an empty change list',
    steps: [
      S('nothing real', r => r.recordFields('move', 'm1', [fieldsOf('p1', { x: 0 }, { x: 0 })])),
      S('empty', r => r.recordFields('move', 'm1', [])),
      S('move', r => r.recordFields('move', 'm1', [fieldsOf('p1', { x: 0 }, { x: 10 }), fieldsOf('p2', { y: 0 }, { y: 0 })])),
      S('move more, same gesture', r => r.recordFields('move', 'm1', [fieldsOf('p1', { x: 10 }, { x: 20 })])),
      S('resize', r => r.recordFields('resize', 'r1', [fieldsOf('p2', { w: 300 }, { w: 400 }), fieldsOf('p1', { w: 300 }, { w: 350 })])),
      S('undo', r => r.step('undo')), S('undo', r => r.step('undo')), S('redo', r => r.step('redo')),
    ],
  },
  {
    name: 'layer steps: the same arrays record nothing, a new order is undone and redone',
    set: () => { w.groups = [G1]; },
    steps: [
      S('same', r => r.recordTree('order', { boards: w.boards, groups: w.groups }, { boards: w.boards, groups: w.groups })),
      S('reorder', r => r.recordTree('order', { boards: [P1, P2], groups: [] }, { boards: [P2, { ...P1, groupId: 'g1', hidden: true } as Artboard], groups: [G1] })),
      S('undo', r => r.step('undo')),
      S('redo', r => r.step('redo')),
      S('only the folders changed', r => r.recordTree('fold', { boards: w.boards, groups: [] }, { boards: w.boards, groups: [G1] })),
      S('undo', r => r.step('undo')),
    ],
  },
  {
    name: 'keystrokes: undo, redo two ways, meta, left alone with alt, no modifier, another key, a field, an editable, inactive',
    set: () => { h.answers['produce'] = ['/p/p1-v2.png', '/p/p2-v2.png']; },
    steps: [
      edit('upscale', 'p1'), edit('denoise', 'p2'),
      key('ctrl+z', { key: 'z', ctrlKey: true }),
      key('ctrl+Z (caps)', { key: 'Z', ctrlKey: true }),
      key('ctrl+shift+z', { key: 'z', ctrlKey: true, shiftKey: true }),
      key('ctrl+y', { key: 'y', ctrlKey: true }),
      key('meta+z', { key: 'z', metaKey: true }),
      key('ctrl+alt+z', { key: 'z', ctrlKey: true, altKey: true }),
      key('z alone', { key: 'z' }),
      key('ctrl+x', { key: 'x', ctrlKey: true }),
      key('ctrl+z in an input', { key: 'z', ctrlKey: true }, element('input')),
      key('ctrl+z in a textarea', { key: 'z', ctrlKey: true }, element('textarea')),
      key('ctrl+z in an editable', { key: 'z', ctrlKey: true }, element('div', true)),
      key('ctrl+z on a plain div', { key: 'z', ctrlKey: true }, element('div')),
    ],
  },
  {
    name: 'keystrokes while the studio is not where the human works, then is',
    set: () => { w.active = false; h.answers['produce'] = ['/p/p1-v2.png']; },
    steps: [
      edit('upscale', 'p1'),
      key('ctrl+z inactive', { key: 'z', ctrlKey: true }),
      S('active again', () => { w.active = true; }),
      key('ctrl+z active', { key: 'z', ctrlKey: true }),
    ],
  },
  {
    name: 'forget, purge and reset',
    set: () => { h.answers['produce'] = ['/p/p1-v2.png', '/p/p2-v2.png']; },
    steps: [
      edit('upscale', 'p1'), edit('denoise', 'p2'),
      S('forget p1', r => r.forget('p1')),
      S('purge p2', r => r.purge('p2')),
      edit('again', 'p1'),
      S('reset', r => r.reset()),
    ],
  },
  {
    name: 'retired files: kept while a step reaches them or the board shows them, deleted once nothing does',
    set: () => { h.answers['produce'] = ['/p/p1-v2.png', '/p/p1-v3.png']; h.answers['discard'] = [{ success: true }, { throws: new Error('EBUSY') }]; },
    steps: [
      S('retire nothing new', r => r.retire([])),
      edit('upscale', 'p1'),
      S('retire the old file, an empty path, a stray', r => r.retire(['/p/p1.png', '', '/stage/stray.png'])),
      S('a history change sweeps', r => r.recordFields('move', 'm', [fieldsOf('p2', { x: 0 }, { x: 5 })])),
      S('retire a file on the board', r => r.retire(['/p/p2.png'])),
      S('sweep again', r => r.recordFields('move', 'm2', [fieldsOf('p2', { x: 5 }, { x: 6 })])),
      S('reset lets the old file go', r => r.reset()),
      S('retire for the unmount', r => r.retire(['/p/late.png', '/p/p1-v2.png'])),
      UNMOUNT,
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

/** The collaborators, made ONCE per play (as the widget's are stable): a dropped dependency then shows as a changed identity. */
type Stable = Omit<PlaneEditDeps, 'boards' | 'busy' | 'isActive'> & { isActive: () => boolean };
function collaborators(): Stable {
  const apply = <T,>(label: string, get: () => T, put: (v: T) => void, summary: (v: T) => unknown) => (u: unknown) => {
    const next = typeof u === 'function' ? (u as (p: T) => T)(get()) : (u as T);
    rec(label, summary(next));
    put(next);
  };
  return {
    setBusy: apply('setBusy', () => w.busy, (v) => { w.busy = v; }, v => v) as PlaneEditDeps['setBusy'],
    setBoards: apply('setBoards', () => w.boards, (v) => { w.boards = v; }, v => plain(v)) as PlaneEditDeps['setBoards'],
    setGroups: apply('setGroups', () => w.groups, (v) => { w.groups = v; }, v => plain(v)) as PlaneEditDeps['setGroups'],
    setSelectedId: (v) => { rec('setSelectedId', v); },
    setNotice: (v) => { rec('setNotice', v); },
    patch: (id, next) => { rec('patch', id, next); },
    errorText: (code) => { rec('errorText', code); return `E(${code})`; },
    seed: (path, dataUrl) => { rec('seed', path, dataUrl); },
    isActive: () => { rec('isActive'); return w.active === true; },
  };
}

function depsOf(c: Stable): PlaneEditDeps {
  const { isActive, ...rest } = c;
  return { ...rest, boards: w.boards, busy: w.busy, ...(w.active === null ? {} : { isActive }) };
}

let saved: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { write: [{ success: true, data: { path: '/stage/x.png' } }], produce: ['/p/new.png'], discard: [{ success: true }] };
  w = { boards: [P1, P2, NOFILE], groups: [], busy: false, active: null };
  s.set?.();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['theia'] = {
    generationWrite: (d: string, suffix: string) => { rec('theia.generationWrite', d, suffix); return answer('write'); },
    generationDiscard: (p: string) => { rec('theia.generationDiscard', p); return answer('discard'); },
  };

  const realAdd = window.addEventListener.bind(window);
  const realRemove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
    if (type === 'keydown') rec('addEventListener', type);
    realAdd(type, fn, o as AddEventListenerOptions);
  }) as typeof window.addEventListener);
  vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
    if (type === 'keydown') rec('removeEventListener', type);
    realRemove(type, fn, o as EventListenerOptions);
  }) as typeof window.removeEventListener);

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const stable = collaborators();
  const hook = renderHook(() => usePlaneEdits(depsOf(stable)));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string, returned?: unknown) => {
    const r = hook.result.current;
    const fns: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
    const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev?.[k]) : [];
    prev = fns;
    out.push({
      step: label, state: plain({ undoLabel: r.undoLabel, redoLabel: r.redoLabel, boards: w.boards, groups: w.groups, busy: w.busy }),
      returned: plain(returned), changed, journal: h.j.splice(0),
    });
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
      // The widget re-renders with the planes its setters wrote.
      await act(async () => { hook.rerender(); await flush(); });
    }
    if (mounted) take(step.label, returned);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'usePlaneEdits.usePlaneEdits.golden.json');

describe('usePlaneEdits, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T09:00:00Z') });
    saved = (window.mnemo as unknown as Record<string, unknown>)['theia'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['theia'] = saved;
  });

  it('every scripted session edits, steps and sweeps exactly as before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
