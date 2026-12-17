// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summonedOrbPlaceStore — where the person put the orb the rail's button calls
 * (doc 159 §10, Tony 2026-10-15: « faut pouvoir déplacer l'orbe »).
 *
 * Absent = she sits where the board puts her (summonedOrbCentre): the middle of
 * an empty desktop, else the bottom centre. Dragged by her ring, she stays where
 * she was left, across calls and restarts, until her right click puts her back.
 * The centre is stored in window pixels, as the pinned orb's is (screenOrbStore);
 * orbWindowBounds keeps her box inside the window when it shrinks. Garbage or
 * a non-number reads as absent, never as a corner.
 *
 * localStorage, followed across the shell's windows by the native `storage`
 * event, like orbTypedStore.
 *
 * @module shell/floatingOrb/summonedOrbPlaceStore
 */
import { useCallback, useEffect, useState } from 'react';

const KEY = 'mnemo:orb_summoned_place';
/** Fired on every write, so every open orb follows the place at once. */
export const SUMMONED_ORB_PLACE_EVENT = 'mnemo:orb-summoned-place-changed';

export interface SummonedOrbPlace { cx: number; cy: number }

function coerce(raw: unknown): SummonedOrbPlace | null {
  const p = raw as Partial<SummonedOrbPlace> | null;
  return p && Number.isFinite(p.cx) && Number.isFinite(p.cy) ? { cx: p.cx as number, cy: p.cy as number } : null;
}

/** Where the person put her, or null: the board decides. */
export function readSummonedOrbPlace(): SummonedOrbPlace | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? coerce(JSON.parse(raw)) : null;
  } catch (err) {
    console.warn('[orb] summoned orb place unreadable, using the board\'s place:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** null forgets the place. @returns false when it could not be saved (it still applies to this session). */
export function writeSummonedOrbPlace(place: SummonedOrbPlace | null): boolean {
  let saved = true;
  try {
    if (place) localStorage.setItem(KEY, JSON.stringify(place));
    else localStorage.removeItem(KEY);
  } catch (err) {
    saved = false;
    console.warn('[orb] summoned orb place not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<SummonedOrbPlace | null>(SUMMONED_ORB_PLACE_EVENT, { detail: place }));
  return saved;
}

/** The place, followed live across this window and the others of the app. */
export function useSummonedOrbPlace(): { place: SummonedOrbPlace | null; setPlace: (place: SummonedOrbPlace | null) => void } {
  const [place, setState] = useState<SummonedOrbPlace | null>(readSummonedOrbPlace);
  useEffect(() => {
    const on = (e: Event) => setState(coerce((e as CustomEvent<unknown>).detail));
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) setState(readSummonedOrbPlace()); };
    window.addEventListener(SUMMONED_ORB_PLACE_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SUMMONED_ORB_PLACE_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setPlace = useCallback((next: SummonedOrbPlace | null) => { setState(next); writeSummonedOrbPlace(next); }, []);
  return { place, setPlace };
}
