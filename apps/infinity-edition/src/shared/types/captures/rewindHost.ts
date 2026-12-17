// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/captures/rewindHost.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { RewindStats } from './rewindRing';

export interface RewindState {
  on: boolean;
  /** The display recorded, when on. */
  display: { id: string; label: string } | null;
  stats: RewindStats | null;
  /** Why it stopped on its own (LOCKED, SUSPENDED, RECORDER_GONE…), null otherwise. */
  stopped: string | null;
}
