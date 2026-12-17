// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPinOffer — what happens to a task's CARD when the task is finished.
 *
 * Checking off a pinned task leaves a card on the board saying "done", and the
 * board fills up with things nobody has to look at any more. Removing the card
 * by itself would be worse: the person pinned it on purpose, and a card that
 * disappears on its own is the app deciding something about their plane.
 *
 * So the app ASKS, once, and remembers the answer if the person says to:
 *   - `ask`    — the offer appears every time (the default)
 *   - `always` — the card is taken off the board the moment the task is done
 *   - `never`  — the card stays, and nothing is ever asked again
 *
 * ⚠️ THE STANDING CHOICE IS REVERSIBLE AND VISIBLE. It is shown as three
 * buttons in the widget's list manager, not only as a checkbox seen once in a
 * dialog: a preference a person cannot find again is a preference they cannot
 * undo.
 *
 * 🚨 Nothing here deletes anything. "Remove from the canvas" unpins — the task,
 * its text, its reminder and its place in the list are untouched, and pinning
 * it again puts the card back.
 */

import { useState, useEffect } from 'react';

export type PinOnDone = 'ask' | 'always' | 'never';

const PREF_KEY = 'mnemo_todo_pin_on_done';

const VALUES: PinOnDone[] = ['ask', 'always', 'never'];

/**
 * What should happen to the card of a task being checked off right now.
 *
 * Anything unreadable is `ask` — this is localStorage, another build or a
 * person with the devtools open can have written anything into it, and the only
 * safe reading of a value we do not understand is "do not act, ask".
 */
export function readPinOnDone(): PinOnDone {
  try {
    const raw = window.localStorage.getItem(PREF_KEY);
    return VALUES.includes(raw as PinOnDone) ? (raw as PinOnDone) : 'ask';
  } catch (err) {
    console.warn('[TodoPinOffer] stored preference unreadable:', err);
    return 'ask';
  }
}

/** Remembers the choice. Failing to store it costs the next completion one
 *  question and nothing else, so it never throws. */
export function writePinOnDone(value: PinOnDone): void {
  try {
    window.localStorage.setItem(PREF_KEY, value);
  } catch (err) {
    console.warn('[TodoPinOffer] could not store preference:', err);
  }
  notify();
}

// ── The queue ────────────────────────────────────────────────────────────────
//
// A completion can come from a widget row, a pinned card or the alert rail, and
// the dialog is mounted at the canvas root in none of them — so the offer
// travels as an event, exactly like the cheer.

const EVENT = 'mnemo:todo-pin-offer';

/** How many unanswered offers are held at once. Past this, a new one is
 *  DROPPED and its card simply stays pinned — the conservative outcome, and
 *  the one nobody has to undo. */
const MAX_PENDING = 5;

export interface PinOffer {
  id: string;
  taskId: string;
  /** The task's text, captured at completion so the dialog can name it even if
   *  the task is edited behind it. */
  text: string;
}

let queue: PinOffer[] = [];
let seq = 0;

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** Asks about one task's card. A second completion of the same task while its
 *  offer is still up does not stack a duplicate. */
export function enqueuePinOffer(taskId: string, text: string): void {
  if (queue.some(o => o.taskId === taskId)) return;
  if (queue.length >= MAX_PENDING) return;
  seq += 1;
  queue = [...queue, { id: `pin-offer-${seq}`, taskId, text }];
  notify();
}

export function readPinOffers(): PinOffer[] {
  return queue;
}

/** Drops one offer — it has been answered. */
export function resolvePinOffer(id: string): void {
  const next = queue.filter(o => o.id !== id);
  if (next.length === queue.length) return;
  queue = next;
  notify();
}

/**
 * Drops every offer about one task.
 *
 * Called when the answer has been given somewhere else: the task was reopened,
 * deleted, archived, or unpinned by hand. A dialog asking about a card that is
 * already gone is a dialog whose buttons both do nothing.
 */
export function dropPinOffersFor(taskId: string): void {
  const next = queue.filter(o => o.taskId !== taskId);
  if (next.length === queue.length) return;
  queue = next;
  notify();
}

export function subscribePinOffers(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

/** Test seam: empty the queue between cases. */
export function resetPinOffers(): void {
  queue = [];
  seq = 0;
}

/** The offers waiting for an answer, and the standing choice as it stands now.
 *  Both change on the same event, so one subscription carries them. */
export function usePinOffers(): { offers: PinOffer[]; pref: PinOnDone } {
  const [snapshot, setSnapshot] = useState(() => ({
    offers: readPinOffers(),
    pref: readPinOnDone(),
  }));

  useEffect(() => {
    const sync = () => setSnapshot({ offers: readPinOffers(), pref: readPinOnDone() });
    const off = subscribePinOffers(sync);
    // The queue may have filled between the first render and this effect.
    sync();
    return off;
  }, []);

  return snapshot;
}
