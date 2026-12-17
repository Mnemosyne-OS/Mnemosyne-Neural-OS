// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditPurchaseIntent — "open my wallet with the credit purchase ready".
 *
 * Field 2026-12-10: a turn refused for want of credit (`no_account`, a spent
 * balance) told the person what was wrong and offered no way out. The chat now
 * offers to buy, and the press must not land on a wallet the person then has
 * to search: it fronts the wallet, and whichever of its views is mounted (far
 * or full) opens its own « Add credit » sheet. Nothing is bought here: the
 * sheet's confirmation still stands between the press and Stripe.
 *
 * The same one-shot flag with a short life as lib/licensePurchaseIntent: a
 * wallet that mounts a moment after the event TAKES the flag at mount, and a
 * flag nobody takes expires instead of opening the sheet on some later,
 * unrelated visit to the wallet.
 *
 * @module lib/creditPurchaseIntent
 */
import { useEffect, useRef } from 'react';

/** Raised after `mnemo:open-wallet`; the wallet's views listen. */
export const CREDIT_PURCHASE_EVENT = 'mnemo:wallet-add-credit';

/** How long a press stays a request. Long enough for the wallet to mount. */
export const CREDIT_INTENT_TTL_MS = 30_000;

let pendingAt: number | null = null;

/** Front the wallet and ask it to open its « Add credit » sheet. */
export function requestCreditPurchase(now: number = Date.now()): void {
  pendingAt = now;
  window.dispatchEvent(new CustomEvent('mnemo:open-wallet'));
  window.dispatchEvent(new CustomEvent(CREDIT_PURCHASE_EVENT));
}

/** Consume the request: true once per press, then false. */
export function takeCreditPurchaseIntent(now: number = Date.now()): boolean {
  const live = pendingAt !== null && now - pendingAt <= CREDIT_INTENT_TTL_MS;
  pendingAt = null;
  return live;
}

/**
 * Opens the caller's « Add credit » sheet when a purchase was asked for: at
 * mount (the wallet was hidden and is mounting now) and on the event (it was
 * already on screen).
 */
export function useCreditPurchaseIntent(open: () => void): void {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (takeCreditPurchaseIntent()) openRef.current();
    const onIntent = () => { if (takeCreditPurchaseIntent()) openRef.current(); };
    window.addEventListener(CREDIT_PURCHASE_EVENT, onIntent);
    return () => window.removeEventListener(CREDIT_PURCHASE_EVENT, onIntent);
  }, []);
}
