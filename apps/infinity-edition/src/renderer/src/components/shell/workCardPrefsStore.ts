// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * workCardPrefsStore — the work readout's preferences, in ONE place.
 *
 * The readout can now live in two surfaces at once — floating over the board,
 * or docked in the window header — and "which one am I" is a single fact both
 * of them read. Held in `useState` on each side it would be two facts: anchor
 * it from the card and the header would not know, and the next render of either
 * would re-read localStorage and disagree with the other for as long as nobody
 * remounted. That is the same failure doc 77 §8 names for the chat's scope —
 * one stored fact, every surface a projection of it.
 *
 * A module store rather than a context because the two consumers sit in
 * different branches of the tree (the header is chrome, the card is in the
 * shell's card stack) and a provider around both would be the whole app.
 *
 * 🪤 The snapshot is CACHED. `useSyncExternalStore` compares snapshots by
 * identity and re-renders forever if `getSnapshot` builds a new object each
 * call (doc 110 §11 paid for this once already).
 */
import { useSyncExternalStore } from 'react';
import { readWorkPrefs, writeWorkPrefs, type WorkCardPrefs } from './workCardModel';

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** `null` until first read: a module-load read would run before a test's own
 *  `localStorage.clear()`, and before the shell has a window at all. */
let cached: WorkCardPrefs | null = null;
const listeners = new Set<() => void>();

export function getWorkPrefs(): WorkCardPrefs {
  if (cached === null) cached = readWorkPrefs(store());
  return cached;
}

export function setWorkPrefs(next: WorkCardPrefs): void {
  cached = next;
  writeWorkPrefs(store(), next);
  for (const listener of listeners) listener();
}

/** Change one field without the caller having to carry the other three. */
export function patchWorkPrefs(patch: Partial<WorkCardPrefs>): void {
  setWorkPrefs({ ...getWorkPrefs(), ...patch });
}

export function subscribeWorkPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Drop the cache so the next read comes off storage again.
 *
 * For tests, which clear localStorage between cases: without this the first
 * case in a file decides the value for every case after it, which is a green
 * that depends on the order they happen to run in.
 */
export function reloadWorkPrefs(): void {
  cached = null;
  for (const listener of listeners) listener();
}

/** The prefs, live: every surface re-renders when any surface changes them. */
export function useWorkPrefs(): WorkCardPrefs {
  return useSyncExternalStore(subscribeWorkPrefs, getWorkPrefs, getWorkPrefs);
}
