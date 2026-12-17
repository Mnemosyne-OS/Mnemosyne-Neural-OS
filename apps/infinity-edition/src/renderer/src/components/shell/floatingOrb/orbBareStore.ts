// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbBareStore — the pinned orb without words (doc 156 §6): on or off.
 *
 * Field 2026-10-14 (Tony, over a YouTube page): the orb out of Mnemosyne talked
 * in a dark panel full of words and buttons; he wanted to see the effect alone,
 * the orb and its motion over whatever is behind. On: no panel, no status, no
 * starters, no « Terminer », the ring shows only under the pointer, and the
 * window keeps its small size while she talks. Off: the orb with her words.
 *
 * On is the default (Tony, the same evening: « fais de l'orbe seule le
 * défaut »). Only a stored `'false'`, the person's own « Afficher les mots »,
 * turns it off; absent, unreadable or garbage reads as the default. The words
 * still come back when the conversation needs them (VoiceAssistant `bare`).
 *
 * localStorage, so ONE choice for the floating orb's window and every shell
 * window of this origin (the orb fixed on the screen reads it too): each
 * follows the others through the native `storage` event, as useScreenOrb does.
 *
 * @module shell/floatingOrb/orbBareStore
 */
import { useCallback, useEffect, useState } from 'react';

const KEY = 'mnemo:orb_bare';
export const ORB_BARE_EVENT = 'mnemo:orb-bare-changed';

/** Is the pinned orb drawn without words? Yes unless the person asked for the words. */
export function readOrbBare(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch (err) {
    console.warn('[orb] « orb only » choice unreadable, using the default (orb only):', err instanceof Error ? err.message : err);
    return true;
  }
}

/** @returns false when the choice could not be saved (it still applies to this session). */
export function writeOrbBare(bare: boolean): boolean {
  let saved = true;
  try {
    localStorage.setItem(KEY, bare ? 'true' : 'false');
  } catch (err) {
    saved = false;
    console.warn('[orb] « orb only » choice not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<boolean>(ORB_BARE_EVENT, { detail: bare }));
  return saved;
}

/** The choice, followed live across this window and the others of the app. */
export function useOrbBare(): { bare: boolean; setBare: (bare: boolean) => void } {
  const [bare, setState] = useState<boolean>(readOrbBare);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<boolean>).detail === true);
    // The floating orb's window and the shell's share the choice.
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setState(readOrbBare()); };
    window.addEventListener(ORB_BARE_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ORB_BARE_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setBare = useCallback((next: boolean) => { setState(next); writeOrbBare(next); }, []);
  return { bare, setBare };
}
