// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbTypedStore — the text field under the called orb (doc 159 C): shown or not.
 *
 * Hidden is the default (Tony, 2026-10-15). Only a stored `'true'`, the
 * person's own « Afficher le champ écrit » from the orb's right click, shows it;
 * absent, unreadable or garbage reads as hidden. A machine with no speech engine
 * shows the field whatever this says (SummonedOrb): an orb that cannot hear and
 * offers no other way in is a dead button.
 *
 * localStorage, followed across the shell's windows by the native `storage`
 * event, like orbBareStore.
 *
 * @module shell/floatingOrb/orbTypedStore
 */
import { useCallback, useEffect, useState } from 'react';

const KEY = 'mnemo:orb_typed';
export const ORB_TYPED_EVENT = 'mnemo:orb-typed-changed';

/** Is the text field shown under the called orb? Only when the person asked for it. */
export function readOrbTyped(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch (err) {
    console.warn('[orb] text field choice unreadable, using the default (hidden):', err instanceof Error ? err.message : err);
    return false;
  }
}

/** @returns false when the choice could not be saved (it still applies to this session). */
export function writeOrbTyped(typed: boolean): boolean {
  let saved = true;
  try {
    localStorage.setItem(KEY, typed ? 'true' : 'false');
  } catch (err) {
    saved = false;
    console.warn('[orb] text field choice not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<boolean>(ORB_TYPED_EVENT, { detail: typed }));
  return saved;
}

/** The choice, followed live across this window and the others of the app. */
export function useOrbTyped(): { typed: boolean; setTyped: (typed: boolean) => void } {
  const [typed, setState] = useState<boolean>(readOrbTyped);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<boolean>).detail === true);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setState(readOrbTyped()); };
    window.addEventListener(ORB_TYPED_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ORB_TYPED_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setTyped = useCallback((next: boolean) => { setState(next); writeOrbTyped(next); }, []);
  return { typed, setTyped };
}
