// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCanvasOpenEvents' cartridge launch, pinned before `launch` is split
 * (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a hand-built canvas (windows open, hidden,
 * marked by a board, of this cartridge and of others), dispatches its
 * `mnemo:launch-cartridge` requests (plain, quiet, a board, an arrange, beside
 * an orb, from a fullscreen window, with windows taken from other desktops)
 * and records, after every step: the window list the canvas would render, and
 * the journal of every side effect in order (each placement helper called with
 * what it got, geometry read and written, the z counter, the camera's trips,
 * the fullscreen window given back, frames asked and cancelled, the other
 * desktops asked, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import type { PersistedWidget } from '../../hooks/useLayoutPersistence';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  z: 10,
  fullscreen: null as string | null,
  neutralized: [] as boolean[],
  geom: {} as Record<string, { w: number; h: number; mini?: boolean }>,
  orb: null as null | { x: number; y: number },
  /** Every spot asked for is out of view: everything lands on the landing point. */
  relocate: false,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };
const rectOf = (r: { x?: number; y?: number; w?: number; h?: number }) => ({ x: r.x, y: r.y, w: r.w, h: r.h });

vi.mock('./canvasPan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./canvasPan')>()),
  getFullscreenWidgetId: () => { rec('getFullscreenWidgetId'); return h.fullscreen; },
  isCanvasNeutralized: () => { const v = h.neutralized.length > 1 ? h.neutralized.shift() : h.neutralized[0]; rec('isCanvasNeutralized', v ?? false); return v ?? false; },
  ensureVisiblePosition: (r: { x: number; y: number; w: number; h: number }) => {
    // Far off to the right is out of view: relocated to the landing point.
    const out = r.x > 2000 || h.relocate ? { x: 50, y: 60 } : { x: r.x, y: r.y };
    rec('ensureVisiblePosition', rectOf(r), out);
    return out;
  },
  fitInCurrentView: (r: { x: number; y: number; w: number; h: number }) => {
    const out = { x: r.x, y: r.y, w: Math.min(r.w, 1000), h: Math.min(r.h, 700) };
    rec('fitInCurrentView', rectOf(r), out);
    return out;
  },
  landBesideOrb: (size: { w: number; h: number }, others: Array<{ id: string }>) => {
    rec('landBesideOrb', { w: size.w, h: size.h }, others.map(o => o.id));
    return h.orb;
  },
  requestWidgetFocus: (id: string, o: unknown) => { rec('requestWidgetFocus', id, o); },
}));
vi.mock('./canvasZOrder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./canvasZOrder')>()),
  currentZ: () => { rec('currentZ', h.z); return h.z; },
  setZCounter: (v: number) => { rec('setZCounter', v); h.z = v; },
}));
vi.mock('../widgets/widgetGeometryStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../widgets/widgetGeometryStore')>()),
  loadWidgetGeometry: (id: string) => { rec('loadWidgetGeometry', id); return h.geom[id] ?? null; },
  saveWidgetGeometry: (id: string, g: unknown) => { rec('saveWidgetGeometry', id, g); },
}));
vi.mock('../../lib/keybindings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/keybindings')>()),
  requestWidgetMode: (id: string, mode: string) => { rec('requestWidgetMode', id, mode); },
}));

import { useCanvasOpenEvents } from './useCanvasOpenEvents';

// ── The canvas ────────────────────────────────────────────────────────────────
const PID = 'mol';
const win = (wid: string, extra: Partial<WidgetState> = {}): WidgetState => ({
  id: `plugin-${PID}-${wid}`, x: 100, y: 100, w: 640, h: 480, visible: true, zIndex: 2,
  isPlugin: true, pluginId: PID, pluginName: 'Old', widgetName: 'old', entrypointUrl: 'http://localhost:5218/?widget=x', ...extra,
} as WidgetState);
const other = (id: string, visible = true): WidgetState => ({ id, x: 0, y: 0, w: 300, h: 200, visible, zIndex: 1 } as WidgetState);
const MANIFEST = {
  name: '@p/mol',
  displayName: 'Molecule',
  entrypoints: { renderer: 'index.html' },
  widgets: [
    { id: 'main', name: 'Main', icon: 'M', defaultWidth: 1200, defaultHeight: 900 },
    { id: 'side', name: 'Side', defaultWidth: 400 },
    { id: 'extra', name: 'Extra', openOnLaunch: false },
  ],
};
const detail = (extra: Partial<CustomPluginDetail> = {}): CustomPluginDetail => ({ id: PID, manifest: MANIFEST, ...extra } as CustomPluginDetail);

interface Scenario {
  name: string;
  canvas: WidgetState[];
  /** What the other desktops hand back, or undefined for a single desktop. */
  take?: PersistedWidget[];
  set?: () => void;
  steps: Array<{ label: string; run: () => void } | { label: string; unmount: true }>;
}
const launch = (label: string, d: CustomPluginDetail) => ({ label, run: () => { window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail: d })); } });
const frame = (label = 'frame') => ({ label, run: () => { const q = rafQueue.splice(0); for (const f of q) f.fn(0); } });

const SCENARIOS: Scenario[] = [
  {
    name: 'a first launch: the primary windows land, staggered when relocated, fitted to the view',
    canvas: [other('chat'), other('notes', false)],
    set: () => { h.geom[`plugin-${PID}-side`] = { w: 1500, h: 300, mini: true }; },
    steps: [launch('launch', detail())],
  },
  {
    name: 'a first launch far off: the second window is staggered from the landing point',
    canvas: [],
    set: () => { h.geom[`plugin-${PID}-main`] = { w: 900, h: 600 }; h.relocate = true; },
    steps: [launch('launch', detail({ manifest: { ...MANIFEST, displayName: undefined, widgets: [{ id: 'main', name: 'Main' }, { id: 'side', name: 'Side', defaultHeight: 300 }] } as CustomPluginDetail['manifest'] }))],
  },
  {
    name: 'relaunch: an open window keeps its place and is flown to, a hidden one lands, a board mark is cleared',
    canvas: [other('chat'), win('main', { visible: false, x: 3000, boardHid: PID }), win('side', { x: 400 })],
    steps: [launch('launch', detail())],
  },
  {
    name: 'relaunch: only hidden windows, one with a remembered size that fits',
    canvas: [win('main', { visible: false }), win('side', { visible: false, x: 2500 })],
    set: () => { h.geom[`plugin-${PID}-main`] = { w: 800, h: 500 }; },
    steps: [launch('launch', detail())],
  },
  {
    name: 'an arrange moves an open window to its share of the view',
    canvas: [win('main', { x: 10 })],
    steps: [launch('arrange', detail({ boardArrange: true, board: [{ id: 'main', x: 1, y: 2, w: 3, h: 4 }] })), launch('arrange, no rect', detail({ boardArrange: true }))],
  },
  {
    name: 'a board: its windows at their rects, a declared one not on the board left out, an open one left in place',
    canvas: [win('side', { x: 777 }), win('extra', { visible: false })],
    take: [{ id: `plugin-${PID}-main`, w: 111, h: 222 } as PersistedWidget],
    steps: [launch('board', detail({ board: [{ id: 'main', x: 10, y: 20, w: 30, h: 40 }, { id: 'side', x: 1, y: 1, w: 1, h: 1 }, { id: 'extra', x: 5, y: 6, w: 7, h: 8 }] }))],
  },
  {
    name: 'a quiet launch never moves the camera and takes nothing from other desktops',
    canvas: [win('main', { visible: false })],
    take: [{ id: `plugin-${PID}-side`, w: 333, h: 444 } as PersistedWidget],
    steps: [launch('quiet', detail({ quiet: true }))],
  },
  {
    name: 'windows taken from other desktops keep the size they had',
    canvas: [other('chat')],
    take: [{ id: `plugin-${PID}-main`, w: 700, h: 0 } as PersistedWidget, { id: `plugin-${PID}-side`, w: 0, h: 650 } as PersistedWidget],
    steps: [launch('launch', detail())],
  },
  {
    name: 'other desktops hold nothing',
    canvas: [],
    take: [],
    steps: [launch('launch', detail())],
  },
  {
    name: 'beside an orb: new and hidden windows land beside her, the others listed',
    canvas: [other('orb-1'), other('hidden', false), win('main', { visible: false }), win('side', { visible: true })],
    set: () => { h.orb = { x: 900, y: 40 }; },
    steps: [launch('beside', detail({ besideOrb: true }))],
  },
  {
    name: 'beside an orb with no room: the usual landing',
    canvas: [other('orb-1')],
    steps: [launch('beside', detail({ besideOrb: true }))],
  },
  {
    name: 'beside an orb, but a board: the board places its own',
    canvas: [other('orb-1')],
    set: () => { h.orb = { x: 900, y: 40 }; },
    steps: [launch('board beside', detail({ besideOrb: true, board: [{ id: 'side', x: 9, y: 9, w: 9, h: 9 }] }))],
  },
  {
    name: 'a cartridge with no widgets changes nothing',
    canvas: [other('chat')],
    steps: [launch('empty', detail({ manifest: { name: 'n' } })), launch('all closed by default', detail({ manifest: { name: 'n', widgets: [{ id: 'only', name: 'Only', openOnLaunch: false }] } as CustomPluginDetail['manifest'] }))],
  },
  {
    name: 'from a fullscreen window: given back first, the launch waits for the plane',
    canvas: [other('hub')],
    set: () => { h.fullscreen = 'hub'; h.neutralized = [true, true, false]; },
    steps: [launch('launch', detail()), frame(), frame(), frame(), frame('nothing left')],
  },
  {
    name: 'from a fullscreen window that never lets go: the wait is bounded',
    canvas: [other('hub')],
    set: () => { h.fullscreen = 'hub'; h.neutralized = [true]; },
    steps: [launch('launch', detail({ manifest: { ...MANIFEST, widgets: [{ id: 'main', name: 'Main' }] } as CustomPluginDetail['manifest'] })), ...Array.from({ length: 32 }, (_, i) => frame(`frame ${i + 1}`))],
  },
  {
    name: 'the cartridge\'s own window is the fullscreen one: launched at once',
    canvas: [win('main')],
    set: () => { h.fullscreen = `plugin-${PID}-main`; },
    steps: [launch('launch', detail())],
  },
  {
    name: 'unmounted while waiting on the plane: the frame is cancelled',
    canvas: [other('hub')],
    set: () => { h.fullscreen = 'hub'; h.neutralized = [true]; },
    steps: [launch('launch', detail()), { label: 'unmount', unmount: true }, launch('after unmount', detail())],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
let rafQueue: Array<{ id: number; fn: FrameRequestCallback }> = [];
let rafSeq = 0;

let saved: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.z = 10;
  h.fullscreen = null;
  h.neutralized = [false];
  h.geom = {};
  h.orb = null;
  h.relocate = false;
  rafQueue = [];
  rafSeq = 0;
  s.set?.();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { rafSeq += 1; rafQueue.push({ id: rafSeq, fn }); rec('requestAnimationFrame', rafSeq); return rafSeq; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rec('cancelAnimationFrame', id); rafQueue = rafQueue.filter(f => f.id !== id); });

  let list = s.canvas;
  const setWidgets = ((u: unknown) => {
    const before = list;
    list = typeof u === 'function' ? (u as (p: WidgetState[]) => WidgetState[])(list) : (u as WidgetState[]);
    rec('setWidgets', list === before ? 'unchanged' : plain(list));
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const take = s.take ? (pluginId: string) => { rec('takeFromOtherDesktops', pluginId); return s.take as PersistedWidget[]; } : undefined;

  const out: unknown[] = [];
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => { rec('spawnChat'); }, ...(take ? { takeFromOtherDesktops: take } : {}) }));
  await act(async () => { await Promise.resolve(); });
  out.push({ step: 'mount', journal: h.j.splice(0) });
  let mounted = true;
  for (const step of s.steps) {
    if ('unmount' in step) { hook.unmount(); mounted = false; } else { act(() => { step.run(); }); }
    out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useCanvasOpenEvents.launch.golden.json');

describe('useCanvasOpenEvents launch, pinned (golden)', () => {
  beforeEach(() => {
    saved = (window.mnemo as unknown as Record<string, unknown>)['openWith'];
    // No « Open with » bridge: the hook's other door stays shut for these scenarios.
    (window.mnemo as unknown as Record<string, unknown>)['openWith'] = undefined;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['openWith'] = saved;
  });

  it('every scripted launch places and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'info').mockImplementation((...a: unknown[]) => { rec('console.info', ...a); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
