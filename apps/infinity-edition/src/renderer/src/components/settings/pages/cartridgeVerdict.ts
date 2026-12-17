// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeVerdict — the reader's verdict turned into one locale key.
 *
 * Its own module, not a helper inside the panel: a `.tsx` that exports both a
 * component and a plain function is the pair React Fast Refresh refuses, and
 * every save above it would reload the whole settings tree.
 *
 * Every refusal keeps its OWN key. Folding them into "this cartridge is
 * invalid" would send someone to check a drive when their app is simply older
 * than the cartridge — a different next step entirely.
 *
 * @module settings/pages/cartridgeVerdict
 */
export function verdictKey(verdict: CartridgeVerdictDTO | undefined): string {
  if (!verdict) return 'backup.cartridge.verdictUnknown';
  if (verdict.ok) return verdict.signer ? 'backup.cartridge.verdictSigned' : 'backup.cartridge.verdictOk';
  switch (verdict.reason) {
    case 'FORMAT_NEWER':         return 'backup.cartridge.verdictNewer';
    case 'MANIFEST_UNREADABLE':  return 'backup.cartridge.verdictNoManifest';
    case 'DIGEST_MISMATCH':      return 'backup.cartridge.verdictTampered';
    case 'FILE_MISSING':         return 'backup.cartridge.verdictMissing';
    case 'FILE_CHANGED':         return 'backup.cartridge.verdictChanged';
    case 'SIGNATURE_MISMATCH':   return 'backup.cartridge.verdictBadSignature';
    default:                     return 'backup.cartridge.verdictUnknown';
  }
}

/** Bytes as a human reads them: the shared rule (lib/humanBytes). */
export { humanBytes } from '../../../lib/humanBytes';

/** The locale key for a vault that stayed home. */
export function skipKey(reason: 'NO_SLUG' | 'DB_MISSING' | 'DB_UNREADABLE'): string {
  switch (reason) {
    // 2026-11-14, cartridge-prose-pointers-no-links: « its database is still named
    // after this machine » said nothing a person can do. The new sentence says
    // what it takes, and the panel puts « Rename these vaults » under it.
    case 'NO_SLUG':   return 'backup.cartridgeSkipNoSlug';
    case 'DB_MISSING': return 'backup.cartridge.skipMissing';
    default:          return 'backup.cartridge.skipUnreadable';
  }
}
