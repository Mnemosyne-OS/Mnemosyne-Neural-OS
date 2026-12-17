// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLayoutPersistence, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (the saved layout read,
 * refused, thrown or held; the installed cartridges answered, thrown or never
 * answered; saves accepted, refused or thrown), then plays steps: timer ticks,
 * board changes, saves, a window closing, presets, an unmount. After every
 * step: the ordered journal of every side effect (bridge calls with their
 * payloads, widgets set, sizes applied, desk-pref hooks, console lines,
 * `onLoaded` / `onExtras` calls) and which returned functions changed identity.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice } from '../testing/goldenKit';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  deskChanged: false,
  deskForSave: null as null | Record<string, unknown>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('../lib/deskPrefs', () => ({
  deskPrefsChanged: () => { rec('deskPrefsChanged'); return h.deskChanged; },
  deskPrefsForSave: () => h.deskForSave,
  deskPrefsWriteFailed: () => rec('deskPrefsWriteFailed'),
}));
vi.mock('../components/widgets/widgetGeometryStore', () => ({
  saveWidgetGeometry: (id: string, g: unknown) => rec('saveWidgetGeometry', id, g),
}));
vi.mock('../lib/cartridgeNames', () => ({
  refreshCartridgeNames: (base: Array<Record<string, unknown>>, plugins: Array<Record<string, unknown>>) => {
    rec('refreshCartridgeNames', base.map(w => w['id']), plugins.map(p => p['id']));
    const renamed = plugins.find(p => p['rename']);
    return renamed ? base.map(w => (w['pluginId'] === renamed['id'] ? { ...w, pluginName: renamed['rename'] } : w)) : base;
  },
}));

import { useLayoutPersistence, type PersistedWidget } from './useLayoutPersistence';

let answers: Record<string, unknown[]> = {};
let held: Record<string, Array<() => void>> = {};
let releaseWith: Record<string, unknown[]> = {};

function answer(channel: string): Promise<unknown> {
  const list = answers[channel] ?? [];
  const a = list.length > 1 ? list.shift() : list[0];
  const settle = (v: unknown, resolve: (x: unknown) => void, reject: (e: unknown) => void) => {
    if (v && typeof v === 'object' && 'throws' in (v as object)) reject((v as { throws: unknown }).throws);
    else resolve(v);
  };
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (held[channel] ??= []).push(() => settle((releaseWith[channel] ?? [null]).shift(), resolve, reject));
    });
  }
  if (a === 'never') return new Promise(() => {});
  return new Promise((resolve, reject) => settle(a, resolve, reject));
}

const win = (id: string, extra: Partial<PersistedWidget> = {}): PersistedWidget =>
  ({ id, x: 10, y: 20, w: 300, h: 200, visible: true, zIndex: 1, ...extra });
const SAVED = { widgets: [win('notes'), win('cart-1', { isPlugin: true, pluginId: 'p1', pluginName: 'Old name' })], pan: { x: 5, y: 6 } };
const PLUGINS_SAME = { success: true, plugins: [{ id: 'p1' }] };
const PLUGINS_RENAMED = { success: true, plugins: [{ id: 'p1', rename: 'New name' }] };

interface Ctl {
  hook: { result: { current: ReturnType<typeof useLayoutPersistence> }; rerender: (p: Props) => void; unmount: () => void };
  props: Props;
}
interface Props { widgets: PersistedWidget[]; extras?: boolean; extrasRead?: boolean; loaded?: boolean }
type Step = { label: string; run: (c: Ctl) => unknown };
interface Scenario { name: string; props?: Partial<Props>; set?: () => void; steps: Step[] }
const S = (label: string, run: (c: Ctl) => unknown): Step => ({ label, run });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const release = (ch: string): Step => S(`release ${ch}`, () => { held[ch]?.shift()?.(); });
const unload: Step = S('beforeunload', () => { window.dispatchEvent(new Event('beforeunload')); });
const board = (ids: string[]): Step => S(`board ${ids.join(',')}`, (c) => { c.props = { ...c.props, widgets: ids.map(id => win(id)) }; c.hook.rerender(c.props); });

const SCENARIOS: Scenario[] = [
  { name: 'a saved layout restored, names unchanged', steps: [S('look', () => {})] },
  { name: 'a saved layout restored, a cartridge renamed meanwhile', set: () => { answers['plugins.getInstalled'] = [PLUGINS_RENAMED]; }, steps: [tick(60_000)] },
  {
    name: 'renamed while the board already changed: the current board is renamed',
    set: () => { answers['plugins.getInstalled'] = ['hold']; releaseWith['plugins.getInstalled'] = [PLUGINS_RENAMED]; },
    props: { widgets: [win('cart-1', { isPlugin: true, pluginId: 'p1' }), win('other')] },
    steps: [S('look', () => {}), release('plugins.getInstalled'), tick(60_000)],
  },
  {
    name: 'renamed against an empty current board: the saved list is renamed',
    set: () => { answers['plugins.getInstalled'] = ['hold']; releaseWith['plugins.getInstalled'] = [PLUGINS_RENAMED]; },
    props: { widgets: [] },
    steps: [release('plugins.getInstalled')],
  },
  { name: 'cartridges refused, or with no list', set: () => { answers['plugins.getInstalled'] = [{ success: false }]; }, steps: [S('look', () => {})] },
  { name: 'cartridges answered with no list', set: () => { answers['plugins.getInstalled'] = [{ success: true }]; }, steps: [S('look', () => {})] },
  { name: 'cartridges thrown', set: () => { answers['plugins.getInstalled'] = [{ throws: new Error('bridge') }]; }, steps: [S('look', () => {})] },
  { name: 'cartridges never answer: the names wait runs out', set: () => { answers['plugins.getInstalled'] = ['never']; }, steps: [tick(15_000), tick(1)] },
  {
    name: 'unmounted before the cartridges answered',
    set: () => { answers['plugins.getInstalled'] = ['hold']; releaseWith['plugins.getInstalled'] = [PLUGINS_RENAMED]; },
    steps: [S('unmount', c => c.hook.unmount()), release('plugins.getInstalled')],
  },
  { name: 'no saved layout', set: () => { answers['layout.get'] = [null]; }, steps: [S('save', c => c.hook.result.current.saveNow())] },
  { name: 'a saved layout with no windows', set: () => { answers['layout.get'] = [{ widgets: [], pan: 1 }]; }, steps: [S('look', () => {})] },
  { name: 'a saved layout whose widgets is not a list', set: () => { answers['layout.get'] = [{ widgets: 'x' }]; }, steps: [S('look', () => {})] },
  { name: 'a saved layout that is a string', set: () => { answers['layout.get'] = ['corrupt']; }, steps: [S('look', () => {})] },
  { name: 'no onLoaded, no onExtras', props: { loaded: false, extrasRead: false }, set: () => { answers['layout.get'] = [null]; }, steps: [S('look', () => {})] },
  { name: 'no onLoaded with a saved layout', props: { loaded: false, extrasRead: false }, steps: [S('look', () => {})] },
  {
    name: 'the read throws: nothing is ever saved',
    set: () => { answers['layout.get'] = [{ throws: new Error('disk') }]; h.deskChanged = true; },
    steps: [S('mark dirty', c => c.hook.result.current.markDirty()), tick(60_000), unload, S('save', c => c.hook.result.current.saveNow())],
  },
  {
    name: 'not read yet: dirty waits, then the next tick saves',
    set: () => { answers['layout.get'] = ['hold']; releaseWith['layout.get'] = [SAVED]; },
    steps: [S('mark dirty', c => c.hook.result.current.markDirty()), tick(60_000), unload, S('save', c => c.hook.result.current.saveNow()), release('layout.get'), tick(60_000), tick(60_000)],
  },
  {
    name: 'unmounted before the read answered',
    set: () => { answers['layout.get'] = ['hold']; releaseWith['layout.get'] = [SAVED]; },
    steps: [S('unmount', c => c.hook.unmount()), release('layout.get'), tick(60_000)],
  },
  {
    name: 'dirty board saved on the tick, with extras and desk prefs',
    set: () => { h.deskForSave = { origin: { theme: 'dark' } }; },
    steps: [board(['a', 'b']), S('mark dirty', c => c.hook.result.current.markDirty()), tick(60_000), tick(60_000)],
  },
  {
    name: 'only the desk prefs changed',
    set: () => { h.deskChanged = true; },
    props: { extras: false },
    steps: [tick(60_000), unload],
  },
  {
    name: 'a save refused, with desk prefs: the copy is unknown again',
    set: () => { h.deskForSave = { origin: { theme: 'light' } }; answers['layout.save'] = [{ success: false, error: 'EPERM' }, { throws: new Error('gone') }, { success: true }, null]; },
    steps: [S('save', c => c.hook.result.current.saveNow()), S('save', c => c.hook.result.current.saveNow()), S('save', c => c.hook.result.current.saveNow()), S('save', c => c.hook.result.current.saveNow())],
  },
  {
    name: 'a save refused, no desk prefs',
    set: () => { answers['layout.save'] = [{ success: false, error: 'EPERM' }, { throws: 'raw' }]; },
    steps: [S('save', c => c.hook.result.current.saveNow()), S('save', c => c.hook.result.current.saveNow())],
  },
  {
    name: 'a fresher board handed to save',
    steps: [S('save board', c => c.hook.result.current.saveNow([win('fresh')]))],
  },
  {
    name: 'the window closes dirty, then clean, then the sync save throws',
    set: () => { answers['layout.saveSync'] = [{ success: true }, { throws: new Error('torn down') }]; },
    steps: [S('mark dirty', c => c.hook.result.current.markDirty()), unload, unload, tick(60_000), S('mark dirty', c => c.hook.result.current.markDirty()), unload],
  },
  {
    name: 'presets: saved, loaded, listed, deleted',
    set: () => {
      answers['layout.loadPreset'] = [{ widgets: [win('p-a', { w: 111, h: 222 })] }, { widgets: 'x' }, null, { throws: new Error('missing') }];
      answers['layout.savePreset'] = [{ ok: true }, { throws: new Error('full') }];
      answers['layout.listPresets'] = [[{ id: 'p1', name: 'One' }], null, { throws: new Error('ls') }];
      answers['layout.deletePreset'] = [{ ok: true }, { throws: new Error('rm') }];
    },
    steps: [
      S('save preset', c => c.hook.result.current.savePreset('Matin')), S('save preset fails', c => c.hook.result.current.savePreset('Soir')),
      S('load preset', c => c.hook.result.current.loadPreset('p1')), S('load bad preset', c => c.hook.result.current.loadPreset('p2')),
      S('load no preset', c => c.hook.result.current.loadPreset('p3')), S('load throws', c => c.hook.result.current.loadPreset('p4')),
      tick(60_000),
      S('list', c => c.hook.result.current.listPresets()), S('list null', c => c.hook.result.current.listPresets()), S('list throws', c => c.hook.result.current.listPresets()),
      S('delete', c => c.hook.result.current.deletePreset('p1')), S('delete throws', c => c.hook.result.current.deletePreset('p2')),
    ],
  },
  {
    name: 'a display other than the first',
    set: () => { window.history.replaceState(null, '', '/?display=2'); },
    steps: [S('save', c => c.hook.result.current.saveNow())],
  },
  {
    name: 'a display that is not a number',
    set: () => { window.history.replaceState(null, '', '/?display=abc'); },
    steps: [S('save', c => c.hook.result.current.saveNow())],
  },
];

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function fnsOf(r: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'function'));
}

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  // Each play starts on the same clock: savedAt is part of the record.
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  h.deskChanged = false;
  h.deskForSave = null;
  answers = { 'layout.get': [SAVED], 'plugins.getInstalled': [PLUGINS_SAME], 'layout.save': [{ success: true }], 'layout.saveSync': [{ success: true }] };
  held = {};
  releaseWith = {};
  window.history.replaceState(null, '', '/');
  const m = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  const call = (ch: string) => (...a: unknown[]) => { rec(ch, ...a); return answer(ch); };
  m['layout'] = {
    get: call('layout.get'), save: call('layout.save'),
    saveSync: (...a: unknown[]) => {
      rec('layout.saveSync', ...a);
      const list = answers['layout.saveSync'] ?? [];
      const v = list.length > 1 ? list.shift() : list[0];
      if (v && typeof v === 'object' && 'throws' in (v as object)) throw (v as { throws: unknown }).throws;
      return v;
    },
    savePreset: call('layout.savePreset'), loadPreset: call('layout.loadPreset'),
    listPresets: call('layout.listPresets'), deletePreset: call('layout.deletePreset'),
  };
  m['plugins'] = { ...m['plugins'], getInstalled: call('plugins.getInstalled') };
  s.set?.();

  const props: Props = { widgets: [win('notes')], extras: true, extrasRead: true, loaded: true, ...s.props };
  const setWidgets = (w: PersistedWidget[]) => rec('setWidgets', w.map(x => [x.id, x.pluginName ?? null]));
  const onLoaded = (loaded: boolean) => rec('onLoaded', loaded);
  const getExtras = () => ({ pan: { x: 1, y: 2 } });
  const onExtras = (saved: Record<string, unknown>) => rec('onExtras', Object.keys(saved));
  const useIt = (p: Props) => useLayoutPersistence({
    widgets: p.widgets, setWidgets,
    onLoaded: p.loaded ? onLoaded : undefined,
    getExtras: p.extras ? getExtras : undefined,
    onExtras: p.extrasRead ? onExtras : undefined,
  });
  const hook = renderHook(useIt, { initialProps: props });
  const ctl: Ctl = { hook, props };
  await act(async () => { await flush(); });
  const out: unknown[] = [];
  let prev = fnsOf(hook.result.current as unknown as Record<string, unknown>);
  out.push({ step: 'mount', journal: h.j.splice(0) });
  for (const step of s.steps) {
    let value: unknown;
    await act(async () => { value = await step.run(ctl); await flush(); });
    const now = fnsOf(hook.result.current as unknown as Record<string, unknown>);
    const changed = Object.keys(now).filter(k => now[k] !== prev[k]);
    prev = now;
    out.push({ step: step.label, value: value === undefined ? null : value, changed, journal: h.j.splice(0) });
  }
  hook.unmount();
  await act(async () => { await flush(); });
  vi.advanceTimersByTime(120_000);
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  return out;
}

const GOLDEN = join(__dirname, 'useLayoutPersistence.useLayoutPersistence.golden.json');

describe('useLayoutPersistence, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    for (const level of ['warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { rec(`console.${level}`, ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
    }
    const real = window.dispatchEvent.bind(window);
    vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => {
      if (e.type === 'mnemo:layout-applied') rec('event', e.type, (e as CustomEvent).detail);
      return real(e);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('every scripted session reads, saves and reports exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
