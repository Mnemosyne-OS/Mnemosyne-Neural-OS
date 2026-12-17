// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRingAck — the one signal that ends an appointment's ring.
 *
 * Same seam as todo/todoRingAck, for the same reason (doc 96 §3): the
 * schedule answers "should a ring start", and only a human answers "is this
 * one dealt with". The engine writes `lastFiredKey` the instant it rings, so
 * asking the schedule whether the ring is still on would say "no" one second
 * later and take the alert off the screen before anyone read it.
 *
 * Its own channel, not the Todo's: an acknowledgement carries an EVENT id
 * here and a TASK id there, and the two engines must never silence each
 * other's rings by accident.
 *
 * Fired from {@link module:agendaActions}, not from the buttons, so every
 * surface that can snooze or dismiss gets it without having to remember to.
 */

type AckListener = (eventId: string) => void;

const listeners = new Set<AckListener>();

/** "This ring has been answered." Safe when nothing is ringing. */
export function acknowledgeAgendaRing(eventId: string): void {
  for (const listen of Array.from(listeners)) {
    try {
      listen(eventId);
    } catch (err) {
      // One broken listener must not stop the others from silencing the alarm.
      console.warn('[AgendaRingAck] listener failed:', err);
    }
  }
}

/** Subscribes the engine. Returns the unsubscribe. */
export function onAgendaRingAcknowledged(listen: AckListener): () => void {
  listeners.add(listen);
  return () => { listeners.delete(listen); };
}

/** Test seam: drop every subscriber between cases. */
export function resetAgendaRingAck(): void {
  listeners.clear();
}
