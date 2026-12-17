// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * licensePurchaseIntent — "open my wallet with the license purchase ready".
 *
 * A press that hit a license wall (the Hub's spent external slot) should not
 * land on a wallet the person then has to search: it fronts the wallet, opens
 * its full view, and the Buy button raises its own confirmation. Nothing is
 * bought here — the confirmation still stands between the press and Stripe,
 * exactly as when the button is pressed by hand.
 *
 * The intent is a one-shot flag with a short life, not a standing state: the
 * wallet may mount its Buy button only after the gate's offer arrives, so the
 * button TAKES the flag when it is ready. A flag nobody takes (license already
 * active, no offer on sale) expires instead of opening a confirmation on some
 * later, unrelated visit to the wallet.
 *
 * @module lib/licensePurchaseIntent
 */

/** Raised after `mnemo:open-wallet`; the wallet and its Buy button listen. */
export const LICENSE_PURCHASE_EVENT = 'mnemo:wallet-buy-license';

/** How long a press stays a request. Long enough for a cold gate read. */
export const LICENSE_INTENT_TTL_MS = 30_000;

let pendingAt: number | null = null;

/** Front the wallet and ask it to prepare the license purchase. */
export function requestLicensePurchase(now: number = Date.now()): void {
  pendingAt = now;
  window.dispatchEvent(new CustomEvent('mnemo:open-wallet'));
  window.dispatchEvent(new CustomEvent(LICENSE_PURCHASE_EVENT));
}

/** True while a request is waiting, without consuming it. */
export function hasLicensePurchaseIntent(now: number = Date.now()): boolean {
  if (pendingAt === null) return false;
  if (now - pendingAt > LICENSE_INTENT_TTL_MS) { pendingAt = null; return false; }
  return true;
}

/** Consume the request: true once per press, then false. */
export function takeLicensePurchaseIntent(now: number = Date.now()): boolean {
  const live = hasLicensePurchaseIntent(now);
  pendingAt = null;
  return live;
}
