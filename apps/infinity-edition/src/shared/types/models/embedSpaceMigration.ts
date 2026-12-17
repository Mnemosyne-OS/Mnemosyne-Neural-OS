// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/models/embedSpaceMigration.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { LocalPrecision } from './embedSpace';

/** What the settings card is told, pushed on `embedSpace:progress`. */
export interface MigrationProgress {
  running: boolean;
  target: LocalPrecision;
  /** Rows counted not in the target space when the pass started, all vaults. */
  total: number;
  done: number;
  failed: number;
  vaultsDone: number;
  vaultsTotal: number;
  /** The vault being walked, or null. */
  current: string | null;
  startedAt: string | null;
  /** Rows per second, measured. Null until 25 rows are through. */
  rate: number | null;
  /** How the last pass ended: done, stopped (with reason), refused. Null while running or never run. */
  outcome: { phase: 'done' | 'stopped' | 'refused'; reason?: string; error?: string } | null;
}
