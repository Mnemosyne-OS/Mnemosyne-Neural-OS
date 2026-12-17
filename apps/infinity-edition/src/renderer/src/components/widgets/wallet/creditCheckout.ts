// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditCheckout — what pressing « Continue » on a credit pack does, wherever
 * the pack is shown: the wallet's « Add credit » sheet, and the chat under a
 * turn refused for want of credit (chat/ChatCreditDoors). One place, so the two
 * cannot drift apart on the stamp or the balance re-read.
 *
 * Nothing here handles money: it opens the link main built, in the system
 * browser. Amount, price and credit granted are decided server-side.
 *
 * @module wallet/creditCheckout
 */
import { stampPurchase, PURCHASE_CREDITS_KEY } from '../../gifts/giftWatchModel';

/** The facts the confirmation lists before a pack's browser opens (wallet.addCredit.confirm.*). */
export const CREDIT_CONFIRM_ROWS = ['browser', 'stripe', 'delay', 'privacy'] as const;

/**
 * Opens a pack's checkout. The stamp lets the celebration thank a buyer when
 * the pack lands (giftWatchModel). The fresh read tells main a person is
 * buying: it re-reads the balance when they come back, even on an install it
 * had stopped asking about (license/creditBalanceOwner, ATTENTIVE_MS).
 */
export function openCreditCheckout(url: string, now: number = Date.now()): void {
  stampPurchase(PURCHASE_CREDITS_KEY, now);
  void window.mnemo.credits.status({ fresh: true })
    .catch((err: unknown) => console.warn('[creditCheckout] balance re-read failed:', err));
  window.mnemo.openExternal(url);
}
