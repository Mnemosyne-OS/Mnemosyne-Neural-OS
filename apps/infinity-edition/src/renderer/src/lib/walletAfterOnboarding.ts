// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * walletAfterOnboarding — « open the Wallet when Mnemosyne OS opens » ticked on
 * the intelligence step (Mnemosyne credits), kept until the board exists to
 * open the Wallet in. Same shape as avatarStudioAfterOnboarding: the board is
 * not mounted while the onboarding runs, so the ask is a flag the canvas takes
 * once, on its first mount.
 *
 * @module lib/walletAfterOnboarding
 */

const KEY = 'mnemo:open_wallet_after_onboarding';

/** Ask (or take back) the Wallet for the end of the onboarding. */
export function setWalletAfterOnboarding(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch (err) {
    console.warn('[walletAfterOnboarding] could not keep the ask:', err);
  }
}

/** True while the Wallet is asked for the end of the onboarding. */
export function isWalletAfterOnboarding(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch (err) {
    console.warn('[walletAfterOnboarding] ask unreadable:', err);
    return false;
  }
}

/** True once if the Wallet was asked; the ask is spent by reading it. */
export function takeWalletAfterOnboarding(): boolean {
  const asked = isWalletAfterOnboarding();
  if (asked) setWalletAfterOnboarding(false);
  return asked;
}
