// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creditsBalance — the ONLY view of the cloud-credit wallet a cartridge may have.
 *
 * Requested in doc 66 §1 so Muse can show "Crédits Mnemosyne" before the user
 * spends. The host's own `credits:status` answers with the whole account —
 * `{ wallet, status, grantedUsdMicro, usedUsdMicro }` — and the wallet ADDRESS
 * must never cross into an iframe. So this projects it down to a number and a
 * timestamp, and nothing else: no address, no transaction history, no JWT.
 *
 * The projection lives here (not in the action entry) so there is one place to
 * audit what leaves the host, and one cache both the action and the inference
 * path can reach.
 *
 * @module hooks/pluginBridge/creditsBalance
 */

/** What a cartridge receives. `credits` is USD — the unit the app displays. */
export interface CartridgeCreditBalance {
  /** Remaining balance in USD, e.g. 3.5. Rounded for display. */
  credits: number;
  /**
   * Same figure as an exact integer in micro-USD. Money in floats drifts, so a
   * cartridge doing arithmetic (a cost estimate, a threshold) should use this.
   */
  creditsUsdMicro: number;
  /** When the host read this from the gate (epoch ms). */
  updatedAt: number;
}

/**
 * Session cache (CLAUDE.md rule 15). A widget that polls must not hammer the
 * gate, but a stale balance right after spending would be a lie — hence the
 * short TTL AND the explicit invalidation on inference.
 */
const TTL_MS = 30_000;
let cached: { value: CartridgeCreditBalance; at: number } | null = null;

/** Drop the cache — called after a cartridge inference, which may have spent. */
export function invalidateCartridgeCreditCache(): void {
  cached = null;
}

/**
 * Remaining credits for the cartridge bridge.
 *
 * Throws when the balance is genuinely unknown (offline, wallet not ready, no
 * credit account). Reporting 0 there would read as "you are out of credits" and
 * push the user to top up for nothing — the cartridge should keep its placeholder
 * instead. The gate's reason is passed through, capped, since a cartridge dev
 * needs it to diagnose; it carries no secret.
 */
export async function readCartridgeCreditBalance(): Promise<CartridgeCreditBalance> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;

  const res = await window.mnemo.credits.status();
  if (!res?.success || !res.data) {
    throw new Error(`credits-unavailable: ${String(res?.error ?? 'unknown').slice(0, 120)}`);
  }

  const { grantedUsdMicro, usedUsdMicro } = res.data;
  const remainingMicro = Math.max(0, Math.round(grantedUsdMicro - usedUsdMicro));
  const value: CartridgeCreditBalance = {
    credits: Math.round(remainingMicro / 100) / 10_000, // micro-USD → USD, 4 decimals
    creditsUsdMicro: remainingMicro,
    updatedAt: Date.now(),
  };
  cached = { value, at: value.updatedAt };
  return value;
}
