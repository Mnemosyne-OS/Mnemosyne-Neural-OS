// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/carrier/cartridgeFormat.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What a reader concluded about a cartridge, before anything is imported. */
export type CartridgeVerdict =
  /** Contents match the manifest. `signer` is null when nobody signed. */
  | { ok: true; signer: string | null }
  /** Written by a newer app; refused rather than half-read. */
  | { ok: false; reason: 'FORMAT_NEWER'; format: number }
  /** The manifest is not a manifest we can read at all. */
  | { ok: false; reason: 'MANIFEST_UNREADABLE' }
  /** The manifest describes files that are not what is on the drive. */
  | { ok: false; reason: 'DIGEST_MISMATCH' }
  /** A file the manifest claims is absent. */
  | { ok: false; reason: 'FILE_MISSING'; file: string }
  /** A file is present but its bytes are not the ones that were exported. */
  | { ok: false; reason: 'FILE_CHANGED'; file: string }
  /**
   * The manifest names a file under a name the format never writes — a vault
   * file that is not `memory/<slug>-vault.db`, a sidecar that is not its
   * `-wal`/`-shm`, a config entry that is nested or climbs. Checked BEFORE any
   * path is built from the name; the bytes may well match, that is the point.
   */
  | { ok: false; reason: 'FILE_NAME_INVALID'; file: string }
  /** The signature is valid but belongs to another wallet than it claims. */
  | { ok: false; reason: 'SIGNATURE_MISMATCH'; wallet: string };
