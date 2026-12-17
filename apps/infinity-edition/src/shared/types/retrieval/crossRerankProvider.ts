// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/retrieval/crossRerankProvider.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export interface CrossRerankState {
  /** What the human asked for, on disk. */
  enabled: boolean;
  /** Whether the weights are there. */
  installed: boolean;
  /** Whether a provider is registered on the core RIGHT NOW — the fact that matters. */
  active: boolean;
}
