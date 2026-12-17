// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFinishedDockPosition — where the finished-cards dock sits on screen.
 *
 * Module state + `useSyncExternalStore`, like the palette: the snapshot is a
 * plain string, so there is no cache to keep, but the `storage` listener must
 * exist — another window of the app can move the dock, and a board that keeps
 * it at the old spot until the next reload is a stale cache by another name.
 */
import { useSyncExternalStore } from 'react';
import {
  parseDockPlacement, serializeDockPlacement, DOCK_POSITION_KEY, DOCK_POSITION_EVENT, DEFAULT_DOCK_POSITION,
  type DockPlacement,
} from './finishedDockModel';

/**
 * 🚨 The snapshot is CACHED by its raw string: a dragged spot is an object,
 * and `useSyncExternalStore` compares by reference — a fresh object on every
 * read loops the render (the notification prefs paid this exactly).
 */
let cacheRaw: string | null | undefined;
let cacheValue: DockPlacement = DEFAULT_DOCK_POSITION;

function read(): DockPlacement {
  try {
    const raw = localStorage.getItem(DOCK_POSITION_KEY);
    if (raw !== cacheRaw) {
      cacheRaw = raw;
      cacheValue = parseDockPlacement(raw);
    }
    return cacheValue;
  } catch (err) {
    // Blocked storage: the dock stays where it always was.
    console.warn('[cockpit] could not read the dock position:', err);
    return DEFAULT_DOCK_POSITION;
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(DOCK_POSITION_EVENT, listener);
  const onStorage = (e: StorageEvent) => {
    // A null key is a `clear()` — everything is stale then.
    if (e.key !== DOCK_POSITION_KEY && e.key !== null) return;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(DOCK_POSITION_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useFinishedDockPosition(): DockPlacement {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_DOCK_POSITION);
}

export function setFinishedDockPosition(pos: DockPlacement): void {
  try {
    localStorage.setItem(DOCK_POSITION_KEY, serializeDockPlacement(pos));
  } catch (err) {
    // The move still applies to this session; only its memory is lost.
    console.warn('[cockpit] could not persist the dock position:', err);
  }
  window.dispatchEvent(new Event(DOCK_POSITION_EVENT));
}

/** Tests only. */
export function resetFinishedDockPositionForTests(): void {
  cacheRaw = undefined;
  cacheValue = DEFAULT_DOCK_POSITION;
  try {
    localStorage.removeItem(DOCK_POSITION_KEY);
  } catch (err) {
    console.warn('[cockpit] test reset: no storage to clear:', err);
  }
}
