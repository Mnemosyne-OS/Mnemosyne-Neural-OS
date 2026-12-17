// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditRefusal — whether a refusal is one that buying Mnemosyne credits fixes.
 *
 * Every surface that draws the credit packs under a refusal (the renderer's
 * screens through lib/creditRefusal, and main's capture window) asks here,
 * on the RAW code, never on the translated sentence. Two families of codes say it:
 *  - the text route (model:infer): `no_account`, `CLOUD_CREDITS_EXHAUSTED`;
 *  - the image and video routes (models/imageCredits): `CREDITS_NO_ACCOUNT`,
 *    `CREDITS_EXHAUSTED`, possibly followed by `: <detail>`.
 *
 * Deliberately left out: a suspended account (buying does not lift it), a
 * provider's own quota or rate limit (it refills), an HTTP 402 from a person's
 * own key (their provider's bill, not ours) and the places lookup's
 * `NO_CREDIT` (an Apify balance).
 *
 * @module shared/lib/creditRefusal
 */

export type CreditRefusal = 'no_account' | 'exhausted';

const BY_CODE: Record<string, CreditRefusal> = {
  no_account: 'no_account',
  CLOUD_CREDITS_EXHAUSTED: 'exhausted',
  CREDITS_NO_ACCOUNT: 'no_account',
  CREDITS_EXHAUSTED: 'exhausted',
};

/**
 * @param code - the raw error code a route returned (`errorCode`, or an image job's `error`)
 * @returns why the packs are drawn, or null when buying credits would not help
 */
export function creditRefusalOf(code: string | null | undefined): CreditRefusal | null {
  if (!code) return null;
  const cut = code.indexOf(': ');
  const head = (cut > 0 ? code.slice(0, cut) : code).trim();
  return Object.prototype.hasOwnProperty.call(BY_CODE, head) ? (BY_CODE[head] ?? null) : null;
}
