// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbMind — the chat's answer modes on the orb (doc 159 §15), as stored.
 *
 * - The thinking mode (rigorous / balanced / visionary) is the chat's own key,
 *   SHARED: it already drove the orb's retrieval (voiceRetrieval), it now
 *   drives her prompt too, and a mode chosen on the ring is the chat's next
 *   mode as well (writeThinkingMode).
 * - « Open mind » is the orb's OWN switch, ON by default. The chat's is off by
 *   default and means memory-only: a spoken assistant asked the time in Tokyo
 *   must not answer « I do not have that in memory », which is what sharing
 *   the chat's default would have made her say from this day on.
 *
 * Read at every turn, like the tone (orbTone): the floating orb is another
 * window on the same storage.
 *
 * @module components/shell/voice/orbMind
 */
import { useCallback, useSyncExternalStore } from 'react';
import { readThinkingMode, RETRIEVAL_PREFS_EVENT, writeThinkingMode } from '../../widgets/chat/retrievalPrefs';
import { DEFAULT_THINKING_MODE, type ThinkingMode } from '../../widgets/chat/thinkingModes';

export const ORB_OPEN_MIND_KEY = 'mnemo:orb_open_mind';
/** Fired on this window after a write of the open-mind switch. */
export const ORB_MIND_EVENT = 'mnemo:orbMindChanged';

/** The orb's open-mind switch. Absent is ON; a store that cannot be read answers ON too. */
export function readOrbOpenMind(): boolean {
  try {
    return localStorage.getItem(ORB_OPEN_MIND_KEY) !== '0';
  } catch (err) {
    console.warn('[orb-mind] could not read the open-mind switch, open mind:', err);
    return true;
  }
}

/** Records the switch and tells this window's ring. A refused write leaves it as it was. */
export function writeOrbOpenMind(on: boolean): void {
  try {
    localStorage.setItem(ORB_OPEN_MIND_KEY, on ? '1' : '0');
  } catch (err) {
    console.warn('[orb-mind] could not save the open-mind switch, it stays as it was:', err);
  }
  window.dispatchEvent(new CustomEvent(ORB_MIND_EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(ORB_MIND_EVENT, cb);
  window.addEventListener(RETRIEVAL_PREFS_EVENT, cb);
  // Another window of the same origin (the floating orb) learns of a write this way.
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(ORB_MIND_EVENT, cb);
    window.removeEventListener(RETRIEVAL_PREFS_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** The two switches, live. */
export function useOrbMind(): {
  mode: ThinkingMode;
  setMode: (id: ThinkingMode) => void;
  openMind: boolean;
  setOpenMind: (on: boolean) => void;
} {
  const mode = useSyncExternalStore(subscribe, readThinkingMode, () => DEFAULT_THINKING_MODE);
  const openMind = useSyncExternalStore(subscribe, readOrbOpenMind, () => true);
  const setMode = useCallback((id: ThinkingMode) => writeThinkingMode(id), []);
  const setOpenMind = useCallback((on: boolean) => writeOrbOpenMind(on), []);
  return { mode, setMode, openMind, setOpenMind };
}
