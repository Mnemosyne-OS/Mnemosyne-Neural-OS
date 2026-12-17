// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * myDayClient — the renderer's copy of what main keeps for the My Day screen
 * (doc 282): the modules and settings, ♡ and ★, and the feeds. One external
 * store, read by every module of the screen and by the dock's badge.
 *
 * Loaded on first use, then kept fresh: main pushes `myDay:feedsChanged` after
 * a pass, an add or a removal. Every write goes to main, and the store takes
 * main's answer (never a local guess of what was saved).
 *
 * Three states per half: `loading`, `error` (with the reason), `ready`.
 *
 * @module widgets/agenda/myDay/myDayClient
 */
import { useSyncExternalStore } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { MyDayModule, MyDaySettings, MyDayState } from '../../../../../../shared/myDay/myDayTypes';
import type { FeedState } from '../../../../../../shared/types/feeds/feedTypes';

export type FeedsView = Pick<FeedState, 'sources' | 'items' | 'status' | 'intervalMin'>;
export type Half<D> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; data: D };

interface ClientState {
  state: Half<MyDayState>;
  feeds: Half<FeedsView>;
}

let snapshot: ClientState = { state: { status: 'loading' }, feeds: { status: 'loading' } };
const listeners = new Set<() => void>();
let started = false;
let unsubscribeFeeds: (() => void) | null = null;

function set(patch: Partial<ClientState>): void {
  snapshot = { ...snapshot, ...patch };
  for (const l of listeners) l();
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Reads the state from main. */
export async function reloadState(): Promise<void> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.get(), 'myDay.get');
    if (res?.success && res.data) set({ state: { status: 'ready', data: res.data } });
    else set({ state: { status: 'error', error: res?.error ?? 'NO_ANSWER' } });
  } catch (err) {
    console.warn('[MY-DAY] state not read:', reason(err));
    set({ state: { status: 'error', error: reason(err) } });
  }
}

/** Reads the feeds from main. */
export async function reloadFeeds(): Promise<void> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.feeds(), 'myDay.feeds');
    if (res?.success && res.data) set({ feeds: { status: 'ready', data: res.data } });
    else set({ feeds: { status: 'error', error: res?.error ?? 'NO_ANSWER' } });
  } catch (err) {
    console.warn('[MY-DAY] feeds not read:', reason(err));
    set({ feeds: { status: 'error', error: reason(err) } });
  }
}

function start(): void {
  if (started) return;
  started = true;
  void reloadState();
  void reloadFeeds();
  try {
    unsubscribeFeeds = window.mnemo.myDay.onFeedsChanged(() => { void reloadFeeds(); });
  } catch (err) {
    console.warn('[MY-DAY] feed changes not followed:', reason(err));
  }
}

function subscribe(l: () => void): () => void {
  start();
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The live client state; the first reader starts the loads. */
export function useMyDayClient(): ClientState {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

export function readMyDayClient(): ClientState {
  return snapshot;
}

/** The state as it is now, or null while it is not read. */
function current(): MyDayState | null {
  return snapshot.state.status === 'ready' ? snapshot.state.data : null;
}

/** Writes the modules; the store takes main's cleaned list. */
export async function saveModules(modules: MyDayModule[]): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.setModules(modules), 'myDay.setModules');
    const cur = current();
    if (res?.success && res.data && cur) { set({ state: { status: 'ready', data: { ...cur, modules: res.data } } }); return null; }
    return res?.error ?? 'NO_ANSWER';
  } catch (err) {
    console.warn('[MY-DAY] modules not saved:', reason(err));
    return reason(err);
  }
}

export async function saveSettings(patch: Partial<MyDaySettings>): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.setSettings(patch), 'myDay.setSettings');
    const cur = current();
    if (res?.success && res.data && cur) { set({ state: { status: 'ready', data: { ...cur, settings: res.data } } }); return null; }
    return res?.success ? null : (res?.error ?? 'NO_ANSWER');
  } catch (err) {
    console.warn('[MY-DAY] settings not saved:', reason(err));
    return reason(err);
  }
}

/** ♡ on or off; the list is read back from main. */
export async function setLiked(item: unknown, on: boolean): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.myDay.like({ item, on }), 'myDay.like');
    if (!res?.success) return res?.error ?? 'NO_ANSWER';
    await reloadState();
    return null;
  } catch (err) {
    console.warn('[MY-DAY] like not saved:', reason(err));
    return reason(err);
  }
}

/** Test seam: forget everything, as a fresh window would. */
export function resetMyDayClientForTests(): void {
  unsubscribeFeeds?.();
  unsubscribeFeeds = null;
  started = false;
  snapshot = { state: { status: 'loading' }, feeds: { status: 'loading' } };
  listeners.clear();
}
