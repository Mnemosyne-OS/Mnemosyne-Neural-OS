// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/crossRerankHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CrossRerankState } from '../retrieval/crossRerankProvider';

export interface CrossRerankStatus extends CrossRerankState {
  /** True while the weights are being fetched. */
  installing: boolean;
  modelId: string;
  licence: string;
  /** What the download weighs, so the row can say it before asking. */
  downloadBytes: number;
  /** What it actually weighs on disk, or null when absent. Never a stand-in 0. */
  installedBytes: number | null;
}
