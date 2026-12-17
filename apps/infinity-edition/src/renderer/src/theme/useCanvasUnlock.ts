// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCanvasUnlock.ts — the "endless canvas" switch.
 *
 * ON (the standard): the canvas is an unbounded plane. Dragging the empty
 * background pans the view, widgets may be placed anywhere, and a recenter
 * control brings the view back to the origin. Onboarding has unlocked every
 * newcomer's board since 2026-10-16 (doc 31 §14.14), so an absent key reads
 * as ON too (doc 59 §6.12, 2026-10-26).
 * OFF: the canvas is exactly the viewport — widgets are clamped to its edges
 * on drag/resize, the bounded board of the first releases. Only the exact
 * stored word 'off' locks it: it is a choice, never a default.
 *
 * Persisted to localStorage under 'mnemo_canvas_unlocked' ('on' | 'off').
 * Mirrors the no-Context, storage-event-sync pattern of usePerfMode: any hook
 * instance (the Appearance toggle, the canvas controller, every WidgetShell)
 * sees a change live via the same-window custom event.
 */

import { useState, useEffect, useCallback } from 'react';

const LS_KEY = 'mnemo_canvas_unlocked';
/** Same-window live-sync between hook instances. */
const CHANGE_EVENT = 'mnemo:canvas-unlock-changed';

/**
 * Non-hook reader for module-level placement code.
 *
 * Only the exact word 'off' locks the board. An absent key, an unrecognised
 * word or a storage that cannot be read all mean that no choice was made,
 * and the standard is the endless board (doc 59 §6.12).
 */
export function readCanvasUnlocked(): boolean {
  try {
    return localStorage.getItem(LS_KEY) !== 'off';
  } catch (err) {
    console.warn('[useCanvasUnlock] failed to read canvas-unlock flag:', err);
    return true;
  }
}

/**
 * [DOC-31 §14.14] Writes the flag outside React (the end of onboarding unlocks
 * the board for a newcomer) and tells every reader. Says whether it was kept.
 */
export function writeCanvasUnlocked(on: boolean): boolean {
  try {
    localStorage.setItem(LS_KEY, on ? 'on' : 'off');
  } catch (err) {
    console.warn('[useCanvasUnlock] failed to persist canvas-unlock flag:', err);
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function useCanvasUnlock() {
  const [unlocked, setUnlockedState] = useState<boolean>(readCanvasUnlocked);

  // Cross-window (storage) + same-window (custom event) sync.
  useEffect(() => {
    const sync = () => setUnlockedState(readCanvasUnlocked());
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const setUnlocked = useCallback((on: boolean) => {
    setUnlockedState(on);
    try {
      localStorage.setItem(LS_KEY, on ? 'on' : 'off');
    } catch (err) {
      console.warn('[useCanvasUnlock] failed to persist canvas-unlock flag:', err);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { unlocked, setUnlocked };
}
