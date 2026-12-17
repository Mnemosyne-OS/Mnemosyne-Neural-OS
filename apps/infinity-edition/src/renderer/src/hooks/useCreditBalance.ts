// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCreditBalance — the credit balance as main pushes it, shared by every
 * screen of this window.
 *
 * Main owns the figure (license/creditBalanceOwner, doc 284 §10 line 3): it
 * reads the gate on one cadence, after a spend and on focus, and pushes each
 * answer on `credits:balanceChanged`. A screen subscribes here and never polls.
 *
 * One subscription per window, whatever the number of screens: the first
 * subscriber attaches the push listener and asks `credits.status()` ONCE for a
 * snapshot (main answers from its cache when it can), so a screen mounted
 * between two pushes is not left on "loading". The last one to leave detaches
 * and forgets, so the next mount starts from a fresh snapshot.
 *
 * What a failure does to the figure: `no_account` is the gate's verdict and
 * clears it; any other failure (offline, timeout) keeps the last known figure
 * beside the error, since the money did not move because the network did.
 *
 * @module hooks/useCreditBalance
 */
import { useSyncExternalStore } from 'react';
import { withIpcTimeout } from '../lib/ipcTimeout';

/** The balance as `credits:status` carries it (declared in global.d.ts). */
export type CreditBalanceInfo = NonNullable<Awaited<ReturnType<Window['mnemo']['credits']['status']>>['data']>;

/** The gate's word that this wallet has no credit account. */
const NO_ACCOUNT = 'no_account';

export interface CreditBalanceState {
  /** No answer yet (neither the snapshot nor a push). */
  loading: boolean;
  /** The latest failure, or null when the latest answer was a balance. */
  error: string | null;
  /** The last balance the gate gave, or null (none yet, or `no_account`). */
  data: CreditBalanceInfo | null;
}

type Answer = { success: boolean; data?: CreditBalanceInfo; error?: string };
type Listener = (state: CreditBalanceState) => void;

const INITIAL: CreditBalanceState = { loading: true, error: null, data: null };

let state: CreditBalanceState = INITIAL;
const listeners = new Set<Listener>();
let detachPush: (() => void) | null = null;
/** Bumped when the last subscriber leaves: a snapshot from before is dropped. */
let generation = 0;
/** A push arrived in this generation: the snapshot is older than it. */
let pushSeen = false;

function apply(answer: Answer | undefined): void {
  if (answer?.success && answer.data) {
    state = { loading: false, error: null, data: answer.data };
  } else {
    const error = answer?.error ?? 'UNKNOWN';
    state = { loading: false, error, data: error === NO_ACCOUNT ? null : state.data };
  }
  for (const fn of [...listeners]) fn(state);
}

function attach(): void {
  const gen = generation;
  pushSeen = false;
  const credits = window.mnemo?.credits;
  detachPush = credits?.onBalanceChanged?.((answer) => {
    if (gen !== generation) return;
    pushSeen = true;
    apply(answer);
  }) ?? null;
  if (!credits?.status) {
    apply({ success: false, error: 'BRIDGE_MISSING' });
    return;
  }
  withIpcTimeout(credits.status(), 'credits.status')
    .then((answer) => { if (gen === generation && !pushSeen) apply(answer); })
    .catch((err: unknown) => {
      console.warn('[useCreditBalance] snapshot failed:', err);
      if (gen === generation && !pushSeen) apply({ success: false, error: err instanceof Error ? err.message : String(err) });
    });
}

function detach(): void {
  detachPush?.();
  detachPush = null;
  generation += 1;
  state = INITIAL;
}

/**
 * Be told every balance this window learns. The first call takes the snapshot;
 * the listener is NOT called with the current state (read it with
 * {@link getCreditBalanceState}). Returns the unsubscribe.
 */
export function subscribeCreditBalance(fn: Listener): () => void {
  listeners.add(fn);
  if (listeners.size === 1) attach();
  return () => {
    if (!listeners.delete(fn)) return;
    if (listeners.size === 0) detach();
  };
}

/** The balance as this window knows it right now. */
export function getCreditBalanceState(): CreditBalanceState {
  return state;
}

const noopSubscribe = (): (() => void) => () => {};

/**
 * The balance, with its three states. `enabled: false` subscribes to nothing
 * (a screen that has settled its question pays for no snapshot).
 */
export function useCreditBalance(enabled = true): CreditBalanceState {
  return useSyncExternalStore(enabled ? subscribeCreditBalance : noopSubscribe, enabled ? getCreditBalanceState : getInitial);
}

function getInitial(): CreditBalanceState {
  return INITIAL;
}

/** Tests only: drop every subscriber and the figure. */
export function __resetCreditBalanceStoreForTests(): void {
  listeners.clear();
  detach();
}
