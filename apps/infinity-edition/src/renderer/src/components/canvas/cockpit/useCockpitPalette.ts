// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCockpitPalette — the store behind the state-colour choice.
 *
 * Module state + `useSyncExternalStore`, exactly like `useCockpitFields`: the
 * two layers and the menu must see the same choice, and a second copy would be
 * a second board that silently disagrees with the first.
 *
 * 🚨 The snapshot is a plain string, so no caching problem here — but the
 * `storage` listener still has to exist: another window of the same app can
 * change the palette, and a board that keeps painting the old one until the
 * next reload is the same class of bug as a stale cache.
 */
import { useSyncExternalStore } from 'react';
import { parsePaletteId, PALETTE_KEY, PALETTE_CHANGE_EVENT, type PaletteId } from './cockpitPalette';

function read(): PaletteId {
  try {
    return parsePaletteId(localStorage.getItem(PALETTE_KEY));
  } catch (err) {
    // A private window or blocked storage: the board keeps the default, which
    // is the one nobody had to ask for.
    console.warn('[cockpit] could not read the palette:', err);
    return 'default';
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(PALETTE_CHANGE_EVENT, listener);
  const onStorage = (e: StorageEvent) => {
    // A null key is a `clear()` — everything is stale then.
    if (e.key !== PALETTE_KEY && e.key !== null) return;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PALETTE_CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useCockpitPalette(): PaletteId {
  return useSyncExternalStore(subscribe, read, () => 'default');
}

export function getCockpitPalette(): PaletteId {
  return read();
}

/** Choose how every card paints its state, and remember it. */
export function setCockpitPalette(id: PaletteId): void {
  try {
    localStorage.setItem(PALETTE_KEY, parsePaletteId(id));
  } catch (err) {
    // The choice cannot apply at all if it was not written: unlike the field
    // switches there is no in-memory copy, so this one is reported and the
    // board stays on whatever it was showing.
    console.warn('[cockpit] could not persist the palette:', err);
  }
  window.dispatchEvent(new Event(PALETTE_CHANGE_EVENT));
}

/** Tests only: forget what was persisted. */
export function resetCockpitPaletteForTests(): void {
  try {
    localStorage.removeItem(PALETTE_KEY);
  } catch (err) {
    console.warn('[cockpit] test reset: no storage to clear:', err);
  }
}
