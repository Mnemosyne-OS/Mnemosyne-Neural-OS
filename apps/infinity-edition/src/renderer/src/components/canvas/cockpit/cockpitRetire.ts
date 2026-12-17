// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitRetire — a card that has done its job leaves the board with a short
 * exit, then is forgotten (doc 130: the data-widget proposal, once answered).
 *
 * Field, 27/09: « quand j'ai validé, la pop de l'agent ne sert plus, fais-la
 * disparaître avec un effet sympa ». Until now a card left in one frame
 * (`forgetSource`), or stayed for ever as « Posé sur le plateau ».
 *
 * The exit is a CLASS on the card view for EXIT_MS, then the source is
 * forgotten — the store stays the one truth, and a card that is animating out
 * is still a card in it (so nothing else fights over its spot meanwhile).
 * Under prefers-reduced-motion the CSS plays no animation; the card is still
 * forgotten after the same delay, so the board does not keep a stale card.
 *
 * @module canvas/cockpit/cockpitRetire
 */
import { useSyncExternalStore } from 'react';
import { forgetSource } from './cockpitStore';

/** How long the exit plays. Mirrors the keyframes in cockpitCss. */
export const EXIT_MS = 650;

const retiring = new Set<string>();
const scheduled = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };

/**
 * Plays the exit of `cardId` after `delayMs`, then forgets `sourceId`.
 * Asking twice for the same card is one exit, not two.
 */
export function retireCard(sourceId: string, cardId: string, delayMs = 0, deps: { forget?: (id: string) => void } = {}): void {
  if (scheduled.has(cardId)) return;
  scheduled.add(cardId);
  const forget = deps.forget ?? forgetSource;
  setTimeout(() => {
    retiring.add(cardId);
    notify();
    setTimeout(() => {
      retiring.delete(cardId);
      scheduled.delete(cardId);
      forget(sourceId);
      notify();
    }, EXIT_MS);
  }, delayMs);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Whether this card is playing its exit right now. */
export function useRetiring(cardId: string): boolean {
  return useSyncExternalStore(subscribe, () => retiring.has(cardId), () => false);
}

/** Tests only. */
export function __resetRetire(): void {
  retiring.clear();
  scheduled.clear();
}
