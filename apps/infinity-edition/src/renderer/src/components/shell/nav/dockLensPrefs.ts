// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockLensPrefs — how the menu's icons behave (doc 59 §8.1), chosen in
 * Settings › Appearance › Style, in the Icons card.
 *
 * One key, one object:
 *  - `motion`: `off`, `smooth` (the default, the lens that shipped first) or
 *    `elastic` (a spring that overshoots and settles);
 *  - `blur`, `halo`: two effects added on top, off by default;
 *  - `align`: where the icons sit along the rail, `start` (the default, the
 *    layout that shipped first), `center` (on the middle of the whole bar) or
 *    `end`. Start and end, not left and right: a rail docked on a side is a
 *    column, and its start is the top.
 *
 * A module store, the titleBarMode idiom: the rail and the Settings preview
 * read the same choice, and the `storage` event carries it to other windows.
 * The key is in DESK_PREF_KEYS (doc 194), so a wiped localStorage gets it back
 * from the layout file; the read is lazy so that boot restore lands first.
 *
 * 🪤 The snapshot is CACHED, and the same object comes back until it changes:
 * `useSyncExternalStore` re-renders forever on a fresh object per read.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

export type DockLensMotion = 'off' | 'smooth' | 'elastic';

/** The motions, in the order the Settings card shows them; also the only values a stored choice may take. */
export const DOCK_LENS_MOTIONS: readonly DockLensMotion[] = ['off', 'smooth', 'elastic'];

/** Where the menu's icons sit along the rail: its start, the middle of the whole bar, or its end. */
export type DockAlign = 'start' | 'center' | 'end';

/** The alignments, in the order the Settings card shows them; also the only values a stored choice may take. */
export const DOCK_ALIGNS: readonly DockAlign[] = ['start', 'center', 'end'];

/** The whole setting, stored as one JSON object so its parts change together. */
export interface DockLensPrefs {
  motion: DockLensMotion;
  blur: boolean;
  halo: boolean;
  align: DockAlign;
}

/** localStorage key of the choice. */
export const DOCK_LENS_PREFS_KEY = 'mnemo:dock-lens';

/**
 * What everyone gets until they choose: the magnify that shipped first, no
 * effect ticked, the icons at the rail's start. Also what « reset all
 * appearance » puts back.
 */
export const DEFAULT_DOCK_LENS_PREFS: Readonly<DockLensPrefs> = Object.freeze({ motion: 'smooth', blur: false, halo: false, align: 'start' });

/** Reads a stored value; anything unknown or unreadable falls back field by field. */
export function parseDockLensPrefs(raw: string | null): DockLensPrefs {
  if (!raw) return { ...DEFAULT_DOCK_LENS_PREFS };
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof DockLensPrefs, unknown>> | null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_DOCK_LENS_PREFS };
    return {
      motion: DOCK_LENS_MOTIONS.includes(v.motion as DockLensMotion) ? (v.motion as DockLensMotion) : DEFAULT_DOCK_LENS_PREFS.motion,
      blur: typeof v.blur === 'boolean' ? v.blur : DEFAULT_DOCK_LENS_PREFS.blur,
      halo: typeof v.halo === 'boolean' ? v.halo : DEFAULT_DOCK_LENS_PREFS.halo,
      align: DOCK_ALIGNS.includes(v.align as DockAlign) ? (v.align as DockAlign) : DEFAULT_DOCK_LENS_PREFS.align,
    };
  } catch (err) {
    console.warn('[dockLensPrefs] stored value unreadable, defaults used:', err);
    return { ...DEFAULT_DOCK_LENS_PREFS };
  }
}

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

function readStored(): DockLensPrefs {
  try {
    return parseDockLensPrefs(store()?.getItem(DOCK_LENS_PREFS_KEY) ?? null);
  } catch (err) {
    console.warn('[dockLensPrefs] could not read the dock lens setting:', err);
    return { ...DEFAULT_DOCK_LENS_PREFS };
  }
}

/** `null` until first read, so a boot restore (or a test's `localStorage.clear()`) comes first. */
let cached: DockLensPrefs | null = null;
const listeners = new Set<() => void>();

/**
 * The current setting, read from storage when the cache is empty: on the first call, and after a reload.
 * The same object comes back until a change or a reload, which `useSyncExternalStore` needs.
 */
export function getDockLensPrefs(): DockLensPrefs {
  if (cached === null) cached = readStored();
  return cached;
}

/** Changes part of the setting; the rest keeps its value. */
export function setDockLensPrefs(patch: Partial<DockLensPrefs>): void {
  const next = parseDockLensPrefs(JSON.stringify({ ...getDockLensPrefs(), ...patch }));
  cached = next;
  try {
    store()?.setItem(DOCK_LENS_PREFS_KEY, JSON.stringify(next));
  } catch (err) {
    // The choice still applies to this window; it just will not survive a restart.
    console.warn('[dockLensPrefs] could not save the dock lens setting:', err);
  }
  for (const listener of listeners) listener();
}

/** Drops the cache so the next read comes off storage (tests, other windows). */
export function reloadDockLensPrefs(): void {
  cached = null;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key === DOCK_LENS_PREFS_KEY || e.key === null) reloadDockLensPrefs();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** The setting, live in every window. */
export function useDockLensPrefs(): DockLensPrefs {
  return useSyncExternalStore(subscribe, getDockLensPrefs, getDockLensPrefs);
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Whether the system asks for reduced motion, live. Every lens (the rail, the
 * Settings preview, the Settings list) is off while it does. One reading for
 * the three, so they can never disagree.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    try { return window.matchMedia?.(REDUCED_MOTION_QUERY).matches === true; }
    catch (err) { console.warn('[dockLensPrefs] reduced-motion preference unreadable:', err); return false; }
  });
  useEffect(() => {
    const mq = window.matchMedia?.(REDUCED_MOTION_QUERY);
    if (!mq?.addEventListener) return undefined;
    const sync = () => setReduced(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return reduced;
}
