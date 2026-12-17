// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * screenOrbStore — the orb fixed on Mnemosyne's screen (doc 156 lot 3): on or
 * off, and where its centre sits in the window.
 *
 * Same shape as the floating orb's place (`OrbPlace`, coerced the same way): a
 * centre never stored is ABSENT, never (0, 0), and half a centre is no centre.
 * localStorage, so ONE place for every shell window of this origin (a copy on a
 * second display included): each follows the others through the native
 * `storage` event, as useOrbFace does. Losing it only puts the orb back in its
 * default corner.
 *
 * @module shell/floatingOrb/screenOrbStore
 */
import { useCallback, useEffect, useState } from 'react';
import { coerceOrbPlace, type OrbPlace } from '../../../../../shared/windows/floatingOrbModel';

const KEY = 'mnemo:orb_screen';
export const SCREEN_ORB_EVENT = 'mnemo:orb-screen-changed';
/**
 * Starts a conversation in the orb fixed on the screen (doc 159 A). The rail's
 * button calls the orb; when one is already pinned here, it is THAT one that
 * answers, so two orbs never share a screen.
 */
export const SCREEN_ORB_START_EVENT = 'mnemo:orb-screen-start';

/** The stored place, coerced: garbage reads as « not pinned, no place ». */
export function readScreenOrb(): OrbPlace {
  try {
    const raw = localStorage.getItem(KEY);
    return coerceOrbPlace(raw ? JSON.parse(raw) : null);
  } catch (err) {
    console.warn('[orb] screen orb place unreadable, using the default:', err instanceof Error ? err.message : err);
    return coerceOrbPlace(null);
  }
}

/** @returns false when the place could not be saved (it still applies to this session). */
export function writeScreenOrb(place: OrbPlace): boolean {
  let saved = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(place));
  } catch (err) {
    saved = false;
    console.warn('[orb] screen orb place not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<OrbPlace>(SCREEN_ORB_EVENT, { detail: place }));
  return saved;
}

/** The screen orb, followed live across every surface of this window. */
export function useScreenOrb(): { place: OrbPlace; setPlace: (p: OrbPlace) => void } {
  const [place, setState] = useState<OrbPlace>(readScreenOrb);
  useEffect(() => {
    const on = (e: Event) => setState(coerceOrbPlace((e as CustomEvent<OrbPlace>).detail));
    // Another window of the app moved or removed it.
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setState(readScreenOrb()); };
    window.addEventListener(SCREEN_ORB_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SCREEN_ORB_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setPlace = useCallback((p: OrbPlace) => { setState(p); writeScreenOrb(p); }, []);
  return { place, setPlace };
}
