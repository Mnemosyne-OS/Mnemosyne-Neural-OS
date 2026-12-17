// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoArrivalStore — the one slot the arrival card reads.
 *
 * The bridge that receives an agent's filing (`todoBridge`) is mounted on the
 * CANVAS layer, and the card that announces it lives in `ShellCardStack`, up in
 * `App.tsx`. They are two different trees, so the notice has to travel through
 * a module rather than through props.
 *
 * ⛔ NOT the activityBus. That one is a single slot with last-write-wins
 * (doc 104): two apps filing in the same second would silently erase one
 * another, and losing the notice is the exact failure this card exists to end.
 * This keeps a list, and {@link mergeArrival} decides what collapses.
 *
 * 🚨 The snapshot is referentially stable while nothing changes —
 * `useSyncExternalStore` re-renders forever otherwise.
 *
 * @module widgets/todo/todoArrivalStore
 */
import { mergeArrival, dismissArrival, type TodoArrival } from './todoArrival';

let arrivals: readonly TodoArrival[] = [];
const listeners = new Set<() => void>();

function emit(next: readonly TodoArrival[]): void {
  arrivals = next;
  for (const fn of listeners) {
    try { fn(); } catch (err) { console.warn('[TodoArrival] listener failed:', err); }
  }
}

/** Adds one notice, merging it into its twin when one is already up. */
export function pushArrival(a: TodoArrival): void {
  emit(mergeArrival(arrivals, a));
}

/**
 * Builds a notice and puts it up — and never throws, whatever happens inside.
 *
 * 🚨 EVERY caller is a BRIDGE, and by the time it gets here the file is already
 * written. It answers the agent from the same promise, so an exception raised
 * while building a card told that agent WRITE_FAILED for a write that had just
 * SUCCEEDED — the one answer that makes an agent retry and file everything
 * twice. `agendaPlan.ts` carries that exact story in a comment ("the arrival
 * notice threw — inside a bridge, which answers the agent WRITE_FAILED for a
 * write that had just SUCCEEDED"), written after it happened; nothing in the
 * code enforced it. This is the line that does.
 *
 * The BUILD is inside the guard and not just the push, because the build is
 * where that failure was: `filedAgendaArrivalFrom` threw on a caller that had
 * not forwarded its list.
 *
 * ⛔ Not a silent catch (rule 7): the failure is logged, and the only thing lost
 * is a card. What it was announcing is on disk either way.
 */
export function announceArrival(build: () => TodoArrival | null): void {
  try {
    const notice = build();
    if (notice) pushArrival(notice);
  } catch (err) {
    console.error('[TodoArrival] could not announce a write that DID happen:', err);
  }
}

/** The human closed a card. */
export function closeArrival(key: string): void {
  const next = dismissArrival(arrivals, key);
  if (next.length !== arrivals.length) emit(next);
}

/** `useSyncExternalStore` subscribe. */
export function subscribeArrivals(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** `useSyncExternalStore` snapshot — the same array until something changes. */
export function readArrivals(): readonly TodoArrival[] {
  return arrivals;
}

/** Test seam — drops everything between cases. */
export function resetArrivals(): void {
  arrivals = [];
  listeners.clear();
}
