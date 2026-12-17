// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDockConfig, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a small hand-built dock (two items, two
 * folders), plays its steps (every edit the hook exposes, with the slots and
 * ids that hit each branch, pushed external changes, the cartridge-icon
 * refresh answered, refused, thrown, held past its deadline, or answered after
 * unmount) and records, after every step: the config the hook exposes, whether
 * it is the same object as before, which returned functions changed identity,
 * and the journal of every side effect in order (saves, dock listeners added
 * and removed, the installed-cartridges read, the icon merge, the deadline
 * timer set and cleared, localStorage removals, console warnings).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../testing/goldenKit';
import type { DockConfig, DockItem } from '../lib/dockConfig';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  initial: null as unknown,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('../lib/dockConfig', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/dockConfig')>();
  return {
    ...real,
    DEFAULT_DOCK_CONFIG: { version: 3, entries: [{ kind: 'item', item: { id: 'chat', icon: 'c', label: 'Chat', type: 'builtin' } }] },
    loadDockConfig: () => { rec('loadDockConfig'); return structuredClone(h.initial); },
    // The config saved is the one the step records as state: only its outline here.
    saveDockConfig: (c: DockConfig) => {
      rec('saveDockConfig', c.entries.map(e => (e.kind === 'item' ? e.item.id : `[${e.folder.id}]`)));
      real.saveDockConfig(c);
    },
    withInstalledCartridgeIcons: (c: DockConfig, icons: ReadonlyMap<string, string>) => {
      const out = real.withInstalledCartridgeIcons(c, icons);
      rec('withInstalledCartridgeIcons', [...icons.entries()], out === null ? 'null' : 'changed');
      return out;
    },
  };
});

import { useDockConfig } from './useDockConfig';

type Hook = ReturnType<typeof useDockConfig>;

// ── The dock ──────────────────────────────────────────────────────────────────
const item = (id: string, extra: Partial<DockItem> = {}): DockItem => ({ id, icon: id[0] ?? '?', label: `L-${id}`, type: 'builtin', ...extra });
const A = item('a');
const B = item('plugin-mol', { type: 'plugin' });
const C = item('c');
const D = item('d', { type: 'plugin', pluginId: 'atlas', iconUrl: 'data:image/png;old' });
const E = item('e');
const G = item('g');
const BASE: DockConfig = {
  version: 3,
  seededIds: ['a'],
  entries: [
    { kind: 'item', item: A },
    { kind: 'item', item: B },
    { kind: 'folder', folder: { id: 'tools', name: 'Tools', icon: 'wrench', items: [C, D] } },
    { kind: 'item', item: E },
    { kind: 'folder', folder: { id: 'media', name: 'Media', items: [G] } },
  ],
};
const N = item('n');

type Step =
  | { label: string; run: (r: Hook) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  /** What `window.mnemo.plugins` is for this mount: absent, or a scripted read. */
  plugins?: 'absent' | 'no-getter' | 'getter-returns-nothing' | (() => Promise<unknown>);
  steps: Step[];
}
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const push = (label: string, detail: unknown): Step => S(label, () => {
  window.dispatchEvent(new CustomEvent('mnemo:dock-changed', { detail }));
});

let release: ((v: unknown) => void) | null = null;
let fail: ((e: unknown) => void) | null = null;
const held = (): Promise<unknown> => new Promise((res, rej) => { release = res; fail = rej; });

const SCENARIOS: Scenario[] = [
  { name: 'mount with no plugins bridge', plugins: 'absent', steps: [S('look', () => {})] },
  { name: 'mount with a plugins bridge and no getter', plugins: 'no-getter', steps: [S('look', () => {})] },
  { name: 'mount with a getter that returns nothing', plugins: 'getter-returns-nothing', steps: [S('look', () => {})] },
  {
    name: 'pin: appended, at a slot, at the end slot, below zero, past the end, moved out of a folder',
    steps: [
      S('pin new', r => r.pinItem(N)),
      S('pin a at 2', r => r.pinItem(A, 2)),
      S('pin e at the end slot', r => r.pinItem(E, 5)),
      S('pin a below zero', r => r.pinItem(A, -1)),
      S('pin g past the end', r => r.pinItem(G, 99)),
      S('pin c (was in a folder) at 0', r => r.pinItem(C, 0)),
      S('pin at slot 0 of an item at 0', r => r.pinItem(C, 0)),
    ],
  },
  {
    name: 'unpin: top level, nested, unknown',
    steps: [S('unpin a', r => r.unpinItem('a')), S('unpin d', r => r.unpinItem('d')), S('unpin unknown', r => r.unpinItem('zz'))],
  },
  {
    name: 'folders: created from scattered items, a name of symbols, a long name, deleted, deleting an unknown one',
    steps: [
      S('create Dev from a and c', r => r.createFolder('Dev Tools!', [A, C], 'gear')),
      S('create from symbols', r => r.createFolder('***', [], undefined)),
      S('create long', r => r.createFolder('A Very Long Folder Name That Goes On And On', [N])),
      S('delete tools', r => r.deleteFolder('tools')),
      S('delete unknown', r => r.deleteFolder('nope')),
      S('delete folder', r => r.deleteFolder('folder')),
    ],
  },
  {
    name: 'move to folder: unknown item, appended, at a slot, same folder above and below the slot, slot out of range, unknown folder',
    steps: [
      S('unknown item', r => r.moveToFolder('zz', 'tools')),
      S('a appended to media', r => r.moveToFolder('a', 'media')),
      S('e at 1 in tools', r => r.moveToFolder('e', 'tools', 1)),
      S('c (at 0) to slot 2 of tools', r => r.moveToFolder('c', 'tools', 2)),
      S('d (at 1) to slot 0 of tools', r => r.moveToFolder('d', 'tools', 0)),
      S('c to slot 9 of tools', r => r.moveToFolder('c', 'tools', 9)),
      S('c to slot -1 of tools', r => r.moveToFolder('c', 'tools', -1)),
      S('g to an unknown folder at 0', r => r.moveToFolder('g', 'nowhere', 0)),
      S('plugin-mol to media at 0', r => r.moveToFolder('plugin-mol', 'media', 0)),
    ],
  },
  {
    name: 'move entry to index: forward, backward, in place, far out, a folder, a nested item, unknown ids',
    steps: [
      S('a forward to 3', r => r.moveEntryToIndex('item', 'a', 3)),
      S('a back to 0', r => r.moveEntryToIndex('item', 'a', 0)),
      S('a in place (0)', r => r.moveEntryToIndex('item', 'a', 0)),
      S('a in place (1)', r => r.moveEntryToIndex('item', 'a', 1)),
      S('folder tools to 0', r => r.moveEntryToIndex('folder', 'tools', 0)),
      S('folder media far out', r => r.moveEntryToIndex('folder', 'media', 99)),
      S('folder media negative', r => r.moveEntryToIndex('folder', 'media', -5)),
      S('unknown folder', r => r.moveEntryToIndex('folder', 'nope', 1)),
      S('nested c to 1', r => r.moveEntryToIndex('item', 'c', 1)),
      S('nested d far out', r => r.moveEntryToIndex('item', 'd', 99)),
      S('nested g negative', r => r.moveEntryToIndex('item', 'g', -3)),
      S('unknown item', r => r.moveEntryToIndex('item', 'zz', 0)),
      S('a folder id asked as an item', r => r.moveEntryToIndex('item', 'tools', 0)),
    ],
  },
  {
    name: 'move to root: unknown, top level with no slot, top level at a slot, nested appended, nested at a slot, out of range',
    steps: [
      S('unknown', r => r.moveToRoot('zz')),
      S('a, no slot', r => r.moveToRoot('a')),
      S('a at 3', r => r.moveToRoot('a', 3)),
      S('c appended', r => r.moveToRoot('c')),
      S('d at 0', r => r.moveToRoot('d', 0)),
      S('g at 99', r => r.moveToRoot('g', 99)),
      S('e at -1', r => r.moveToRoot('e', -1)),
      S('e at the end slot', r => r.moveToRoot('e', 5)),
    ],
  },
  {
    name: 'looks: folder icon, colour and name, item icon, colour and launch mode, top level and nested, unknown ids',
    steps: [
      S('folder icon', r => r.setFolderIcon('media', 'film')),
      S('folder icon unknown', r => r.setFolderIcon('nope', 'x')),
      S('folder colour', r => r.setFolderColor('tools', '#123456')),
      S('folder colour cleared', r => r.setFolderColor('tools')),
      S('rename', r => r.renameFolder('tools', 'Outils')),
      S('rename unknown', r => r.renameFolder('nope', 'x')),
      S('item icon top', r => r.setItemIcon('a', 'star')),
      S('item icon nested', r => r.setItemIcon('d', 'atom')),
      S('item icon cleared', r => r.setItemIcon('a')),
      S('item colour top', r => r.setItemColor('e', '#ff0000')),
      S('item colour nested', r => r.setItemColor('g', '#00ff00')),
      S('item colour cleared', r => r.setItemColor('g')),
      S('launch mode top', r => r.setItemLaunchMode('plugin-mol', 'standalone')),
      S('launch mode nested', r => r.setItemLaunchMode('d', 'widget')),
      S('launch mode unknown', r => r.setItemLaunchMode('zz', 'widget')),
    ],
  },
  {
    name: 'reset to the first-install dock, then a pin does not touch the default',
    steps: [S('reset', r => r.resetConfig()), S('pin', r => r.pinItem(N)), S('reset again', r => r.resetConfig())],
  },
  {
    name: 'external changes: adopted, a malformed one, an empty one, after unmount',
    steps: [
      push('push a dock', { version: 9, entries: [{ kind: 'item', item: N }] }),
      push('push no entries', { version: 9 }),
      push('push entries not an array', { version: 9, entries: 'x' }),
      push('push nothing', null),
      UNMOUNT,
      push('push after unmount', { version: 10, entries: [] }),
    ],
  },
  {
    name: 'icons: installed cartridges answered, only drawable ones taken',
    plugins: () => Promise.resolve({
      success: true,
      plugins: [
        { id: 'mol', iconUrl: 'data:image/svg+xml;mol' },
        { id: 'atlas', iconUrl: 'data:image/png;new' },
        { id: 'web', iconUrl: 'https://x/icon.png' },
        { id: 7, iconUrl: 'data:image/png;num' },
        { id: 'noicon' },
        { iconUrl: 'data:image/png;noid' },
      ],
    }),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: answered with nothing new',
    plugins: () => Promise.resolve({ success: true, plugins: [{ id: 'atlas', iconUrl: 'data:image/png;old' }] }),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: answered with no plugin list',
    plugins: () => Promise.resolve({ success: true }),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: refused with a reason',
    plugins: () => Promise.resolve({ success: false, error: 'HUB_DOWN' }),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: refused with no reason',
    plugins: () => Promise.resolve({ success: false }),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: answered with nothing at all',
    plugins: () => Promise.resolve(undefined),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: the read throws an error',
    plugins: () => Promise.reject(new Error('bridge gone')),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: the read throws a string',
    plugins: () => Promise.reject('raw'),
    steps: [S('look', () => {})],
  },
  {
    name: 'icons: no answer before the deadline, then a late one',
    plugins: held,
    steps: [tick(14_999), tick(1), S('late answer', () => { release?.({ success: true, plugins: [{ id: 'mol', iconUrl: 'data:image/png;late' }] }); })],
  },
  {
    name: 'icons: answered after unmount',
    plugins: held,
    steps: [UNMOUNT, S('late answer', () => { release?.({ success: true, plugins: [{ id: 'mol', iconUrl: 'data:image/png;late' }] }); })],
  },
  {
    name: 'icons: refused after unmount',
    plugins: held,
    steps: [UNMOUNT, S('late refusal', () => { release?.({ success: false, error: 'LATE' }); })],
  },
  {
    name: 'icons: thrown after unmount',
    plugins: held,
    steps: [UNMOUNT, S('late throw', () => { fail?.(new Error('late')); })],
  },
  {
    name: 'icons: answered while the dock is being edited',
    plugins: held,
    steps: [
      S('pin new', r => r.pinItem(item('plugin-mol2', { type: 'plugin', pluginId: 'mol' }))),
      S('answer', () => { release?.({ success: true, plugins: [{ id: 'mol', iconUrl: 'data:image/png;m' }] }); }),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function snapshot(r: Hook, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r.config), changed, fns };
}

let savedPlugins: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.initial = BASE;
  release = null;
  fail = null;
  localStorage.clear();
  const m = window.mnemo as unknown as Record<string, unknown>;
  const p = s.plugins;
  if (p === 'absent') m['plugins'] = undefined;
  else if (p === 'no-getter') m['plugins'] = {};
  else if (p === 'getter-returns-nothing') m['plugins'] = { getInstalled: () => { rec('plugins.getInstalled'); return undefined; } };
  else {
    const answer = p ?? (() => Promise.resolve({ success: true, plugins: [] }));
    m['plugins'] = { getInstalled: () => { rec('plugins.getInstalled'); return answer(); } };
  }

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useDockConfig());
  await act(async () => { await flush(); });
  let mounted = true;
  let prevConfig: unknown = null;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    const same = hook.result.current.config === prevConfig;
    prevConfig = hook.result.current.config;
    out.push({ step: label, state: snap.state, same, changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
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

const GOLDEN = join(__dirname, 'useDockConfig.useDockConfig.golden.json');

describe('useDockConfig, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedPlugins = (window.mnemo as unknown as Record<string, unknown>)['plugins'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['plugins'] = savedPlugins;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      // Only the 15 s deadline is journaled: React schedules timers of its own.
      const deadlines = new Set<unknown>();
      const realSet = globalThis.setTimeout;
      const realClear = globalThis.clearTimeout;
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
        const id = realSet(fn, ms);
        if (ms === 15_000) { deadlines.add(id); rec('setTimeout', ms); }
        return id;
      }) as typeof setTimeout);
      vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((id?: ReturnType<typeof setTimeout>) => {
        if (deadlines.has(id)) rec('clearTimeout(deadline)');
        else if (id === undefined) rec('clearTimeout(undefined)');
        realClear(id);
      }) as typeof clearTimeout);
      const realAdd = window.addEventListener.bind(window);
      const realRemove = window.removeEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'mnemo:dock-changed') rec('addEventListener', type);
        realAdd(type, fn, o as AddEventListenerOptions);
      }) as typeof window.addEventListener);
      vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'mnemo:dock-changed') rec('removeEventListener', type);
        realRemove(type, fn, o as EventListenerOptions);
      }) as typeof window.removeEventListener);
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a); });
      const store = window.localStorage;
      const removeItem = store.removeItem.bind(store);
      vi.spyOn(store, 'removeItem').mockImplementation((k: string) => { rec('localStorage.removeItem', k); removeItem(k); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
