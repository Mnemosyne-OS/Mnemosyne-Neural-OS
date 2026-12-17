// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notionVerifyCache — when this window last asked Notion who the token belongs
 * to, and what it answered (doc 197, rule 15).
 *
 * Every mount of the Notion section used to call Notion: the onboarding card
 * and the Settings card each paid a round trip, and offline the first thing
 * seen was a red line. The answer is kept for VERIFY_EVERY_MS; a save or a
 * refused import asks again at once.
 *
 * Its own module so the section file exports its component alone (Fast
 * Refresh), and so tests can start from an empty cache.
 *
 * @module settings/pages/notionVerifyCache
 */

type Account = NonNullable<Awaited<ReturnType<Window['mnemo']['notion']['status']>>['data']>['account'];

export const VERIFY_EVERY_MS = 10 * 60_000;

let verifiedAt = 0;
let lastAccount: Account = null;

/** Whether the token should be checked with Notion now. */
export function shouldVerify(force: boolean, now: number = Date.now()): boolean {
  return force || now - verifiedAt > VERIFY_EVERY_MS;
}

/** Keeps the answer of a check just made. */
export function rememberVerify(account: Account, now: number = Date.now()): void {
  verifiedAt = now;
  lastAccount = account;
}

/** The last answer of this window, or null when none was asked yet. */
export function lastVerifiedAccount(): Account {
  return lastAccount;
}

/** Tests only: an empty cache. */
export function __resetNotionVerifyCacheForTests(): void {
  verifiedAt = 0;
  lastAccount = null;
}
