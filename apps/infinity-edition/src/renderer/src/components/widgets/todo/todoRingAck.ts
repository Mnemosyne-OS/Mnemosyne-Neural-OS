// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoRingAck — the one signal that ends a ring.
 *
 * 🚨 A RING DOES NOT END BECAUSE THE CLOCK MOVED ON. It ends because a human
 * answered it. Those two were the same thing in the first build, and they are
 * not: the engine pushes the schedule forward the instant it rings (that is
 * what stops the same reminder firing twice), so "the next ring is in the
 * future" became true one second after the alert appeared — and the alert
 * removed itself. A reminder that shows itself for a second and vanishes is
 * worse than no reminder, because the person saw something and cannot say what.
 *
 * So the schedule answers ONE question — should a ring start — and this module
 * answers the other: has this one been dealt with. It is a channel and not a
 * flag on the task: an acknowledgement is a moment, it has no business being
 * written to the file and read back next week.
 *
 * It is fired from {@link module:todoActions}, not from the buttons, so every
 * surface that can snooze or dismiss (the rail, a pinned card, a widget row)
 * gets it without having to remember to.
 */

type AckListener = (taskId: string) => void;

const listeners = new Set<AckListener>();

/**
 * "This ring has been answered." Safe to call when nothing is ringing — the
 * engine ignores an id it is not ringing for.
 */
export function acknowledgeRing(taskId: string): void {
  // A copy: a listener that unsubscribes itself while we iterate must not
  // change the set under the loop.
  for (const listen of Array.from(listeners)) {
    try {
      listen(taskId);
    } catch (err) {
      // One broken listener must not stop the others from silencing the alarm.
      console.warn('[TodoRingAck] listener failed:', err);
    }
  }
}

/** Subscribes the engine. Returns the unsubscribe. */
export function onRingAcknowledged(listen: AckListener): () => void {
  listeners.add(listen);
  return () => { listeners.delete(listen); };
}

/** Test seam: drop every subscriber between cases. */
export function resetRingAck(): void {
  listeners.clear();
}
