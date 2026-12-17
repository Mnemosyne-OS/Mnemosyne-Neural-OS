// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCockpitFields — the store behind the per-line switches (doc 110 §11).
 *
 * Module state + `useSyncExternalStore`, like the ornaments' prefs: the two
 * layers and the menu must see the same choice, and a second copy would be a
 * second board that silently disagrees.
 *
 * 🚨 The snapshot is CACHED. `useSyncExternalStore` compares by reference, so
 * re-reading localStorage on every call would hand React a new object each
 * time and loop the render (the notification prefs paid this exactly).
 * `setCockpitField` replaces the cache BEFORE it broadcasts.
 *
 * Its own module so the pure half (`cockpitFields`) stays import-free and the
 * components stay Fast Refresh boundaries.
 */
import { useSyncExternalStore } from 'react';
import {
  parseFieldPrefs, parseCloseKept, FIELDS_KEY, CLOSE_KEPT_KEY, FIELDS_CHANGE_EVENT,
  FIELD_DEFAULTS,
  type CockpitField, type CockpitFieldPrefs,
} from './cockpitFields';

let cache: CockpitFieldPrefs | null = null;

function read(): CockpitFieldPrefs {
  if (cache) return cache;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(FIELDS_KEY);
  } catch (err) {
    // A private window or blocked storage: every line stays visible.
    console.warn('[cockpit] could not read the field prefs:', err);
  }
  cache = parseFieldPrefs(raw);
  return cache;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(FIELDS_CHANGE_EVENT, listener);
  // Another window of the same app changed them. The cache is dropped BEFORE
  // the listener runs: `read()` returns the cache unconditionally, so a bare
  // notification re-read the old object and the other window's choice never
  // arrived here. A null key is a `clear()` — everything is stale then.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== FIELDS_KEY && e.key !== CLOSE_KEPT_KEY && e.key !== null) return;
    cache = null;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(FIELDS_CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useCockpitFields(): CockpitFieldPrefs {
  return useSyncExternalStore(subscribe, read, () => FIELD_DEFAULTS);
}

export function getCockpitFields(): CockpitFieldPrefs {
  return read();
}

/** Show or hide one line, everywhere, and remember it. */
export function setCockpitField(field: CockpitField, on: boolean): void {
  const next: CockpitFieldPrefs = { ...read(), [field]: on };
  cache = next;
  try {
    localStorage.setItem(FIELDS_KEY, JSON.stringify(next));
  } catch (err) {
    // The choice still applies to this session; only its memory is lost.
    console.warn('[cockpit] could not persist the field prefs:', err);
  }
  window.dispatchEvent(new Event(FIELDS_CHANGE_EVENT));
}

/** Put every line back. Named, so "I broke my card" is one press. */
export function showAllCockpitFields(): void {
  cache = { ...FIELD_DEFAULTS };
  try {
    localStorage.setItem(FIELDS_KEY, JSON.stringify(cache));
  } catch (err) {
    console.warn('[cockpit] could not persist the field prefs:', err);
  }
  window.dispatchEvent(new Event(FIELDS_CHANGE_EVENT));
}

/** Tests only: forget the cache and what was persisted. */
export function resetCockpitFieldsForTests(): void {
  cache = null;
  try {
    localStorage.removeItem(CLOSE_KEPT_KEY);
    localStorage.removeItem(FIELDS_KEY);
  } catch (err) {
    console.warn('[cockpit] test reset: no storage to clear:', err);
  }
}

/**
 * The "close the kept ones too" checkbox. A boolean, so it rides the same
 * change event as the switches and needs no cache: `useSyncExternalStore`
 * compares primitives by value, and re-reading a boolean cannot loop a render
 * the way returning a fresh object would.
 */
export function useCockpitCloseKept(): boolean {
  return useSyncExternalStore(subscribe, readCloseKept, () => false);
}

function readCloseKept(): boolean {
  try {
    return parseCloseKept(localStorage.getItem(CLOSE_KEPT_KEY));
  } catch (err) {
    // Blocked storage: the safe answer is the one that leaves a hand-pinned
    // card alone.
    console.warn('[cockpit] could not read the close-kept choice:', err);
    return false;
  }
}

export function getCockpitCloseKept(): boolean {
  return readCloseKept();
}

export function setCockpitCloseKept(on: boolean): void {
  try {
    localStorage.setItem(CLOSE_KEPT_KEY, on ? 'true' : 'false');
  } catch (err) {
    console.warn('[cockpit] could not persist the close-kept choice:', err);
  }
  window.dispatchEvent(new Event(FIELDS_CHANGE_EVENT));
}
