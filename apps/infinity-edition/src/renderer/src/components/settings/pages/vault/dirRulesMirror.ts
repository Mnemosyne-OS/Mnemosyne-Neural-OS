// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dirRulesMirror.ts — sends one vault's typed folder rules to main.
 *
 * The rules live in this window's localStorage (`mnemo:dir_rules:<vaultId>`),
 * which main cannot read. Mirrored, every DocWatch ingest door applies them
 * like the Reclassify button does (doc 57 §11.3). Kept out of SpineManager.tsx:
 * a .tsx that exports a component AND a function is refused by Fast Refresh.
 */

/** Rule 9: a mirror that never answers must not hold the panel. */
const MIRROR_TIMEOUT_MS = 15_000;

/**
 * Mirrors the rules. Resolves `true` once main says it WROTE them, `false` on
 * any failure (refused, timed out, bridge missing): the caller tells the person,
 * because the next ingest would file notes without a rule they believe is on.
 */
export async function mirrorDirRules(vaultId: string, rules: Record<string, string>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call = window.mnemo?.vault?.setDirRules?.(vaultId, rules);
    if (!call) {
      console.warn('[SPINE] the folder-rules mirror bridge is unavailable');
      return false;
    }
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer after ${MIRROR_TIMEOUT_MS} ms`)), MIRROR_TIMEOUT_MS);
    });
    const res = await Promise.race([call, timeout]);
    if (!res?.success) {
      console.warn('[SPINE] main refused the folder rules:', res?.error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[SPINE] could not mirror the folder rules to main:', err);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
