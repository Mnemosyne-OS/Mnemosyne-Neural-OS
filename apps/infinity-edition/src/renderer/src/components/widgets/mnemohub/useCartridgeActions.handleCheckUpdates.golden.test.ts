// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeActions.handleCheckUpdates, pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * The manual update check against scripted answers from the catalog, the
 * installed list and the repository check: refused, empty, thrown, held,
 * versions newer / equal / unread, dev copies, local cards, a catalog that
 * does not know an app, two batches, and a second press while one runs.
 * After every step: the banners, the progress, the cards, and the ordered
 * journal of calls to main.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useState } from 'react';
import { join } from 'node:path';
import { useCartridgeActions } from './useCartridgeActions';
import type { AppItem } from './appCatalog';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown;
const HOLD = 'hold';

function card(id: string, version: string, extra: Partial<AppItem> = {}): AppItem {
  return {
    id, name: id, displayName: id.toUpperCase(), developer: 'x', version, icon: '◆',
    description: '', category: 'Productivity', type: 'widget', status: 'installed', gitUrl: '', ...extra,
  };
}

interface Scenario {
  name: string;
  apps: AppItem[];
  catalog: Answer;
  installed: Answer;
  repo: Answer;
  /** Press a second time once the first press has rendered `checking`. */
  again?: boolean;
}

const journal: unknown[] = [];
let held: Array<() => void> = [];

function answer(name: string, a: Answer, args: unknown[]): Promise<unknown> {
  journal.push(['call', name, ...args]);
  if (a === HOLD) {
    return new Promise((resolve) => { held.push(() => { journal.push(['release', name]); resolve(OK_CATALOG); }); });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

const OK_CATALOG = { success: true, data: { apps: [{ id: 'a', version: '2.0.0' }, { id: 'b', version: '1.0.0' }] } };
const INST = (plugins: unknown[]) => ({ success: true, plugins });
const REPO_NONE = { success: true, data: { results: [] } };
const many = Array.from({ length: 11 }, (_, i) => card(`m${i}`, '1.0.0'));

const SCENARIOS: Scenario[] = [
  { name: 'catalog refused', apps: [card('a', '1.0.0')], catalog: { success: false, error: 'E_CAT' }, installed: INST([{ id: 'a', version: '1.0.0' }]), repo: REPO_NONE },
  { name: 'catalog without data or reason', apps: [card('a', '1.0.0')], catalog: { success: true }, installed: INST([{ id: 'a', version: '1.0.0' }]), repo: REPO_NONE },
  { name: 'installed refused', apps: [card('a', '1.0.0')], catalog: OK_CATALOG, installed: { success: false, error: 'E_INST' }, repo: REPO_NONE },
  { name: 'installed without plugins or reason', apps: [card('a', '1.0.0')], catalog: OK_CATALOG, installed: { success: true }, repo: REPO_NONE },
  { name: 'catalog throws an Error', apps: [card('a', '1.0.0')], catalog: { throws: new Error('boom') }, installed: INST([]), repo: REPO_NONE },
  { name: 'catalog throws a string', apps: [card('a', '1.0.0')], catalog: { throws: 'plain' }, installed: INST([]), repo: REPO_NONE },
  { name: 'one update found', apps: [card('a', '1.0.0'), card('b', '1.0.0'), card('c', '1.0.0', { status: 'available' })], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '1.0.0' }, { id: 'b', version: '1.0.0' }]), repo: REPO_NONE },
  { name: 'all up to date', apps: [card('a', '2.0.0'), card('b', '1.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '2.0.0' }, { id: 'b', version: '1.0.0' }]), repo: REPO_NONE },
  { name: 'dev copy never updatable, unread version unchecked', apps: [card('a', '1.0.0'), card('b', '0.1.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '1.0.0', dev: true }, { id: 'b' }]), repo: REPO_NONE },
  { name: 'dev copy with no version is not unread', apps: [card('a', '1.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', dev: true }]), repo: REPO_NONE },
  { name: 'catalog does not know the app: its known version kept', apps: [card('z', '3.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'z', version: '2.0.0' }]), repo: REPO_NONE },
  { name: 'repo check refused: local cards count as unchecked', apps: [card('a', '2.0.0'), card('l', '1.0.0', { local: true } as Partial<AppItem>), card('d', '1.0.0', { local: true, isDev: true } as Partial<AppItem>)], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '2.0.0' }, { id: 'l', version: '1.0.0' }]), repo: { success: false, error: 'E_REPO' } },
  { name: 'repo check found one and missed one', apps: [card('a', '2.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '2.0.0' }]), repo: { success: true, data: { results: [{ id: 'l', status: 'update' }, { id: 'k', status: 'unknown' }] } } },
  { name: 'repo found plus catalog found', apps: [card('a', '1.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '1.0.0' }]), repo: { success: true, data: { results: [{ id: 'l', status: 'update' }] } } },
  { name: 'repo check throws', apps: [card('a', '2.0.0')], catalog: OK_CATALOG, installed: INST([{ id: 'a', version: '2.0.0' }]), repo: { throws: new Error('net') } },
  { name: 'two batches', apps: many, catalog: { success: true, data: { apps: many.map((m, i) => ({ id: m.id, version: i % 3 ? '1.0.0' : '1.1.0' })) } }, installed: INST(many.map(m => ({ id: m.id, version: '1.0.0' }))), repo: REPO_NONE },
  { name: 'nothing installed', apps: [card('a', '1.0.0', { status: 'available' })], catalog: OK_CATALOG, installed: INST([]), repo: REPO_NONE },
  { name: 'a second press while checking does nothing', apps: [card('a', '1.0.0')], catalog: HOLD, installed: INST([{ id: 'a', version: '1.0.0' }]), repo: REPO_NONE, again: true },
];

async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
}

async function play(s: Scenario): Promise<unknown> {
  journal.length = 0;
  held = [];
  const mnemo = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  mnemo.catalog = { ...mnemo.catalog, get: vi.fn((...a: unknown[]) => answer('catalog.get', s.catalog, a)) };
  mnemo.plugins = {
    ...mnemo.plugins,
    getInstalled: vi.fn((...a: unknown[]) => answer('plugins.getInstalled', s.installed, a)),
    running: vi.fn((...a: unknown[]) => answer('plugins.running', { success: true, data: { windows: [] } }, a)),
    checkUpdates: vi.fn((...a: unknown[]) => answer('plugins.checkUpdates', s.repo, a)),
  };
  const view = renderHook(() => {
    const [apps, setApps] = useState<AppItem[]>(s.apps);
    return { apps, ...useCartridgeActions(apps, setApps, true) };
  });
  const out: unknown[] = [];
  const snap = (step: string) => {
    const c = view.result.current;
    out.push(plain({
      step,
      errorMessage: c.errorMessage, notice: c.notice, checking: c.checking, checkProgress: c.checkProgress,
      cards: c.apps.map(a => [a.id, a.status, a.version, a.installedVersion, a.updateAvailable, a.isDev]),
      journal: journal.splice(0),
    }));
  };
  await flush();
  snap('mount');
  let done: Promise<void> | undefined;
  await act(async () => { done = view.result.current.handleCheckUpdates(); });
  await flush();
  snap('pressed');
  if (s.again) {
    await act(async () => { await view.result.current.handleCheckUpdates(); });
    await flush();
    snap('pressed again');
    for (const release of held.splice(0)) release();
    await flush();
    snap('released');
  }
  for (let i = 0; i < 3; i++) {
    await act(async () => { vi.advanceTimersByTime(150); });
    await flush();
    snap(`+150 ms #${i + 1}`);
  }
  await act(async () => { await done; });
  snap('settled');
  view.unmount();
  return out;
}

const GOLDEN = join(__dirname, 'useCartridgeActions.handleCheckUpdates.golden.json');

describe('useCartridgeActions.handleCheckUpdates, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { journal.push(['warn', String(a[0])]); });
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { journal.push(['error', String(a[0])]); });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('every scripted check speaks and stamps exactly as it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
