// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeStateStore — what the primary window's wake listener is doing, for the
 * Settings section's live test (doc 165 §6: « l'interrupteur se prouve »).
 *
 * In-memory, this window only. A Settings page opened on another display has
 * no listener and reads `wake:get` alone; it never shows a speech bar it could
 * not measure.
 *
 * @module lib/wake/wakeStateStore
 */
import { useSyncExternalStore } from 'react';
import type { WakeListenerState } from './wakeListener';

let state: WakeListenerState | null = null;
const listeners = new Set<() => void>();

/** Published by the listener at every change; null when no listener runs here. */
export function setWakeListenerState(next: WakeListenerState | null): void {
  state = next;
  for (const l of [...listeners]) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** The listener's state, or null when no listener runs in this window. */
export function useWakeListenerState(): WakeListenerState | null {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Asks the listener to read main's status again (after an install, a spelling saved). */
export const WAKE_REFRESH_EVENT = 'mnemo:wake-refresh';
