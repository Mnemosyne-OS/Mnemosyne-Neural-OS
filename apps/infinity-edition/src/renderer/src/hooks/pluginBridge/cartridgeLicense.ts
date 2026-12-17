// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeLicense — what a cartridge may know about the Engramm license.
 *
 * A cartridge that keeps a feature for licensed installs (MnemoCRM: the PDF
 * catalogue import, and books past a size) needs ONE fact: is this install
 * licensed. It gets a verdict word and nothing else — no wallet address, no
 * token, no expiry.
 *
 * 🚨 Three states, never two. `unknown` means nobody could check (the chain
 * unreachable and no offline token, the call timing out, the bridge failing).
 * A cartridge that reads `unknown` as "no license" refuses a paying customer
 * the day their wifi drops — the same accusation `readLicenseVerdict` exists
 * to avoid (doc 63 §13.5).
 *
 * ⚠️ A gate a cartridge applies is COMMERCIAL, not a security boundary: the
 * cartridge's code is public and a fork removes it. Accepted
 * (2026-09-25): a forked build is side-loaded, and side-loading spends the one
 * free external slot (`dev.linkExtra`), so the leak is bounded by the host.
 */

export type CartridgeLicenseVerdict = 'active' | 'inactive' | 'unknown';

/** The reply `window.mnemo.license.getStatus()` gives, as far as we read it. */
export interface LicenseStatusReply {
  success?: boolean;
  data?: { licensed?: boolean; unverified?: boolean };
}

/** Fold a status reply into the three-state verdict. Anything unreadable is `unknown`. */
export function verdictOf(reply: LicenseStatusReply | null | undefined): CartridgeLicenseVerdict {
  if (!reply || reply.success !== true || !reply.data) return 'unknown';
  if (reply.data.licensed === true) return 'active';
  if (reply.data.unverified === true) return 'unknown';
  if (reply.data.licensed === false) return 'inactive';
  return 'unknown';
}

/** Rule 9: the status call is bounded. A timeout is an unknown, never a refusal. */
export const LICENSE_STATUS_TIMEOUT_MS = 15_000;

/**
 * The verdict a cartridge receives for `license.status`. Never throws: a
 * failed or slow status call is `unknown`, because a cartridge that reads a
 * failure as "no license" refuses a paying customer whose wifi dropped.
 */
export async function readCartridgeLicense(
  getStatus: () => Promise<LicenseStatusReply>,
  timeoutMs = LICENSE_STATUS_TIMEOUT_MS,
): Promise<{ verdict: CartridgeLicenseVerdict }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try {
    const reply = await Promise.race([getStatus(), timeout]);
    if (reply === null) console.warn('[cartridgeLicense] license status timed out → unknown');
    return { verdict: verdictOf(reply) };
  } catch (err) {
    console.warn('[cartridgeLicense] license status failed → unknown', err);
    return { verdict: 'unknown' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
