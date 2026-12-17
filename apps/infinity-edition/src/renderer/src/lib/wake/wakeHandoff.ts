// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeHandoff — the woken sentence, from the wake listener to the orb (doc 165 §5).
 *
 * The listener confirms the name with the orb's own transcription, then hands
 * over the WHOLE sentence, name included (« Irina, ouvre l'agenda »): the router
 * expects the name first, and the conversation must read it exactly as if the
 * orb had been open before (doc 165 §5, point 4). A name said alone hands over
 * nothing: the orb opens and listens.
 *
 * A module store, not a DOM event: the orb that takes the sentence may mount
 * AFTER the hand-off (the board summons her first), and a missed event is a
 * sentence lost.
 *
 * @module lib/wake/wakeHandoff
 */
import { useSyncExternalStore } from 'react';

let seq = 0;
let pending: { sentence: string; at: number } | null = null;

/** A sentence nobody took within this long belongs to no conversation. */
export const WAKE_SENTENCE_TTL_MS = 10_000;
const listeners = new Set<() => void>();

/** Hands a confirmed wake to the orb. `sentence` = '' or undefined when the name came alone. */
export function handOffWake(sentence?: string, now = Date.now()): void {
  seq += 1;
  pending = sentence?.trim() ? { sentence: sentence.trim(), at: now } : null;
  for (const l of [...listeners]) l();
}

/** The sentence waiting for the orb, without taking it (null when none or stale). */
export function peekWakeSentence(now = Date.now()): string | null {
  if (!pending) return null;
  if (now - pending.at > WAKE_SENTENCE_TTL_MS) { pending = null; return null; }
  return pending.sentence;
}

/** The sentence waiting for the orb, taken once (null when none, stale, or already taken). */
export function takeWakeSentence(now = Date.now()): string | null {
  const s = peekWakeSentence(now);
  pending = null;
  return s;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Bumps on every hand-off; 0 until the first one. */
export function useWakeSeq(): number {
  return useSyncExternalStore(subscribe, () => seq, () => seq);
}

/** Tests: forget every hand-off. */
export function resetWakeHandoff(): void {
  seq = 0;
  pending = null;
  listeners.clear();
}
