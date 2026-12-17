// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * titleBarMode — whether the title bar's pills speak in words or in icons.
 *
 * The bar carries up to eight live pills (the orb's voice, open microphones,
 * the Guard, the remote agents door, the work readout, the vectorisation
 * pause, the centred activity line, the window controls). Each one is a
 * sentence, and on a narrow window the sentences ran over each other (field,
 * Tony, 2026-11-10). In icons mode a pill keeps its icon, its colour and its
 * count, and its sentence moves to the tooltip.
 *
 * Three settings, chosen in Settings › Appearance › Board:
 *  - `auto` (default): icons once the bar is narrower than
 *    {@link TITLE_BAR_COMPACT_BELOW_PX}, words otherwise;
 *  - `icons`: always icons;
 *  - `text`: always words, whatever the width.
 *
 * A module store rather than per-component state: every window of the app has
 * its own title bar, and one choice must reach all of them. The `storage`
 * event carries it to the other windows, the listeners to this one.
 *
 * 🪤 The snapshot is CACHED: `useSyncExternalStore` re-renders forever if the
 * read hands back a fresh value each call (same rule as workCardPrefsStore).
 */
import { useSyncExternalStore } from 'react';

export type TitleBarMode = 'auto' | 'icons' | 'text';

export const TITLE_BAR_MODES: readonly TitleBarMode[] = ['auto', 'icons', 'text'];

/** localStorage key of the choice. */
export const TITLE_BAR_MODE_KEY = 'mnemo_titlebar_mode';

/**
 * Below this bar width, `auto` switches to icons. Measured against the bar
 * itself, never against whether the pills overflow: the pills shrink once
 * compact, so an overflow test would flip back and forth.
 */
export const TITLE_BAR_COMPACT_BELOW_PX = 1000;

const DEFAULT_MODE: TitleBarMode = 'auto';

/** Reads the stored choice; anything unknown or unreadable is `auto`. */
export function readTitleBarMode(storage: Storage | null): TitleBarMode {
  if (!storage) return DEFAULT_MODE;
  try {
    const raw = storage.getItem(TITLE_BAR_MODE_KEY);
    return TITLE_BAR_MODES.includes(raw as TitleBarMode) ? (raw as TitleBarMode) : DEFAULT_MODE;
  } catch (err) {
    console.warn('[titleBarMode] could not read the title bar mode:', err);
    return DEFAULT_MODE;
  }
}

/**
 * Whether the bar draws icons. An unmeasured bar (null, or 0 px as in a test
 * DOM with no layout) is never compact under `auto`: no measurement is no
 * evidence of a narrow window.
 */
export function isTitleBarCompact(mode: TitleBarMode, barWidth: number | null): boolean {
  if (mode === 'icons') return true;
  if (mode === 'text') return false;
  return barWidth !== null && barWidth > 0 && barWidth < TITLE_BAR_COMPACT_BELOW_PX;
}

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** `null` until first read, so a test's own `localStorage.clear()` comes first. */
let cached: TitleBarMode | null = null;
const listeners = new Set<() => void>();

export function getTitleBarMode(): TitleBarMode {
  if (cached === null) cached = readTitleBarMode(store());
  return cached;
}

export function setTitleBarMode(next: TitleBarMode): void {
  cached = next;
  try {
    store()?.setItem(TITLE_BAR_MODE_KEY, next);
  } catch (err) {
    // The choice still applies to this window; it just will not survive a restart.
    console.warn('[titleBarMode] could not save the title bar mode:', err);
  }
  for (const listener of listeners) listener();
}

/** Drops the cache so the next read comes off storage (tests, other windows). */
export function reloadTitleBarMode(): void {
  cached = null;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another window wrote the key: this window's cache is stale.
  const onStorage = (e: StorageEvent): void => {
    if (e.key === TITLE_BAR_MODE_KEY || e.key === null) reloadTitleBarMode();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** The choice, live in every window. */
export function useTitleBarMode(): TitleBarMode {
  return useSyncExternalStore(subscribe, getTitleBarMode, getTitleBarMode);
}
