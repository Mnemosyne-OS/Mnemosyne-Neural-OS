// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbHelpStore — « ne plus afficher » for the help card above the called orb
 * (doc 159 §8): what to say to her, and what to do.
 *
 * Shown by default: the card is how someone who has never met her learns that
 * she opens apps. Only a stored `'true'`, the person's own « Ne plus afficher »
 * or her ring's « ? » turned off (useOrbHelpSwitch), hides it for good; absent, unreadable or garbage reads as shown. The card's
 * « Fermer » writes nothing to disk and lasts until the app restarts
 * (useOrbHelpClosed), and the orb's right click brings it back from either.
 *
 * And where the card was dragged (useOrbHelpPlace, doc 159 §12).
 *
 * And the app its example names (exampleAppName): one this machine HAS, and
 * whose sentence the orb's router really opens it with.
 *
 * localStorage, followed across the shell's windows by the native `storage`
 * event, like orbTypedStore.
 *
 * @module shell/floatingOrb/orbHelpStore
 */
import { useCallback, useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { loadIntentCatalogue } from '../../../lib/intentCatalogue';
import { ALL_ACTIONS } from '../../../lib/keybindings';
import type { LangCode } from '../../../i18n/useI18n';
import { topLaunchedIds } from '../../widgets/launchApp';
import { interpretVoice } from '../voice/voiceCommands';

/** "Never show" of the orb's welcome cards (the browser preview presets it, renderer/src/preview). */
export const ORB_HELP_HIDDEN_KEY = 'mnemo:orb_help_hidden';
/** Fired on every write, so every open orb follows the choice at once. */
export const ORB_HELP_EVENT = 'mnemo:orb-help-changed';

/** Did the person ask never to see the help card again? */
export function readOrbHelpHidden(): boolean {
  try {
    return localStorage.getItem(ORB_HELP_HIDDEN_KEY) === 'true';
  } catch (err) {
    console.warn('[orb] help card choice unreadable, using the default (shown):', err instanceof Error ? err.message : err);
    return false;
  }
}

/** @returns false when the choice could not be saved (it still applies to this session). */
export function writeOrbHelpHidden(hidden: boolean): boolean {
  let saved = true;
  try {
    localStorage.setItem(ORB_HELP_HIDDEN_KEY, hidden ? 'true' : 'false');
  } catch (err) {
    saved = false;
    console.warn('[orb] help card choice not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<boolean>(ORB_HELP_EVENT, { detail: hidden }));
  return saved;
}

/** The choice, followed live across this window and the others of the app. */
export function useOrbHelpHidden(): { hidden: boolean; setHidden: (hidden: boolean) => void } {
  const [hidden, setState] = useState<boolean>(readOrbHelpHidden);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<boolean>).detail === true);
    const onStorage = (e: StorageEvent) => { if (e.key === ORB_HELP_HIDDEN_KEY) setState(readOrbHelpHidden()); };
    window.addEventListener(ORB_HELP_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ORB_HELP_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setHidden = useCallback((next: boolean) => { setState(next); writeOrbHelpHidden(next); }, []);
  return { hidden, setHidden };
}

// ── « Fermer » (doc 159 §12) ─────────────────────────────────────────────────
//
// Tony, 2026-10-15: the card must « pas revenir tout seul par-dessus ce que je
// regarde ». « Fermer » used to last one call: the board unmounts the called
// orb between two calls, so a component state came back true at every call.
// Now it lasts until the app restarts, in this window's memory and never on
// disk (that is « Ne plus afficher »), and the orb's right click is the only
// way back before then.

let closedThisSession = false;
/** Fired when « Fermer » is pressed or undone, so every open orb follows. */
export const ORB_HELP_CLOSED_EVENT = 'mnemo:orb-help-closed';

/** Was the card closed since the app started? */
export function readOrbHelpClosed(): boolean {
  return closedThisSession;
}

/** Closes the card for the rest of the session, or brings it back (her right click). */
export function writeOrbHelpClosed(closed: boolean): void {
  closedThisSession = closed;
  window.dispatchEvent(new CustomEvent<boolean>(ORB_HELP_CLOSED_EVENT, { detail: closed }));
}

/** « Fermer », followed live by every orb of this window. */
export function useOrbHelpClosed(): { closed: boolean; setClosed: (closed: boolean) => void } {
  const [closed, setState] = useState<boolean>(readOrbHelpClosed);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<boolean>).detail === true);
    window.addEventListener(ORB_HELP_CLOSED_EVENT, on);
    return () => window.removeEventListener(ORB_HELP_CLOSED_EVENT, on);
  }, []);
  return { closed, setClosed: writeOrbHelpClosed };
}

// ── Its place (doc 159 §12) ──────────────────────────────────────────────────
//
// Absent = beside her (orbHelpPlacement). Dragged by its header, the card stays
// where the person left it, across calls and restarts: its top-left in window
// pixels, as the person dropped it. The push off her box is a drawing rule and
// is never written here. Garbage or a non-number reads as absent.

const PLACE_KEY = 'mnemo:orb_help_place';
/** Fired on every write, so every open orb follows the place at once. */
export const ORB_HELP_PLACE_EVENT = 'mnemo:orb-help-place-changed';

export interface OrbHelpPlace { x: number; y: number }

function coercePlace(raw: unknown): OrbHelpPlace | null {
  const p = raw as Partial<OrbHelpPlace> | null;
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x as number, y: p.y as number } : null;
}

/** Where the person left the card, or null: beside her. */
export function readOrbHelpPlace(): OrbHelpPlace | null {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    return raw ? coercePlace(JSON.parse(raw)) : null;
  } catch (err) {
    console.warn('[orb] help card place unreadable, the card goes beside her:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** null forgets the place. @returns false when it could not be saved (it still applies to this session). */
export function writeOrbHelpPlace(place: OrbHelpPlace | null): boolean {
  let saved = true;
  try {
    if (place) localStorage.setItem(PLACE_KEY, JSON.stringify(place));
    else localStorage.removeItem(PLACE_KEY);
  } catch (err) {
    saved = false;
    console.warn('[orb] help card place not saved:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<OrbHelpPlace | null>(ORB_HELP_PLACE_EVENT, { detail: place }));
  return saved;
}

/** The place, followed live across this window and the others of the app. */
export function useOrbHelpPlace(): { place: OrbHelpPlace | null; setPlace: (place: OrbHelpPlace | null) => void } {
  const [place, setState] = useState<OrbHelpPlace | null>(readOrbHelpPlace);
  useEffect(() => {
    const on = (e: Event) => setState(coercePlace((e as CustomEvent<unknown>).detail));
    const onStorage = (e: StorageEvent) => { if (e.key === PLACE_KEY) setState(readOrbHelpPlace()); };
    window.addEventListener(ORB_HELP_PLACE_EVENT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ORB_HELP_PLACE_EVENT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setPlace = useCallback((next: OrbHelpPlace | null) => { setState(next); writeOrbHelpPlace(next); }, []);
  return { place, setPlace };
}

/** The windows the orb's router knows by name, as the orb hands them over (PinnedOrbView). */
const WIDGETS = ALL_ACTIONS.filter(a => a.group === 'widget').map(a => ({ id: a.id, label: a.label ?? a.id }));

/**
 * The installed app to name in the example: the most launched one, else the
 * first by name, among those the card's OWN sentence opens. The router is
 * asked, with the catalogue the orb uses: « Ouvre Memory Explorer » opened the
 * Neural Map (the alias « memory » was read before the cartridges, verifier pass
 * 2026-10-15; the router now lets a whole multi-word name win), and a card that
 * names a sentence opening another window lies. Asking stays the rule: a
 * one-word name that is a built-in's alias still opens the built-in.
 *
 * null = no installed app, none whose sentence opens it, or the list came back
 * refused; rejects when the read times out or throws (the caller leaves the
 * example out).
 *
 * @param sentence - The card's sentence for a name, in the reader's language
 */
export async function exampleAppName(lang: LangCode, sentence: (name: string) => string): Promise<string | null> {
  const catalogue = await withIpcTimeout(loadIntentCatalogue(lang), 'orb.helpApps');
  if (catalogue.cartridgesUnread) {
    console.warn('[orb] help card: installed apps unreadable, the app example is left out');
    return null;
  }
  const apps = catalogue.entries.flatMap(e => (e.kind === 'installed' && e.appId ? [{ id: e.appId, label: e.label }] : []));
  const opensItself = (app: { id: string; label: string }) => {
    const heard = interpretVoice(sentence(app.label), WIDGETS, undefined, catalogue.entries);
    return heard?.kind === 'action' && heard.appId === app.id;
  };
  const launched = topLaunchedIds(5).flatMap(id => apps.filter(a => a.id === id));
  const byName = [...apps].sort((a, b) => a.label.localeCompare(b.label));
  return [...launched, ...byName].find(opensItself)?.label ?? null;
}
