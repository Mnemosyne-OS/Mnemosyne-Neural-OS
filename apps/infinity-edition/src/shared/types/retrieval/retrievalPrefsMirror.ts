// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/retrieval/retrievalPrefsMirror.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { FocusStrategy } from './ragFocusSelect';

/**
 * What the renderer mirrors. Every field optional, and an absent one means
 * "nothing readable was mirrored for it" — never "the human chose the default".
 */
export interface RetrievalPrefs {
  /** Memory context (K). */
  topK?: number;
  queryMode?: 'HYBRID' | 'UNIFIED';
  /** MMR lambda: 1 is top-K, 0.5 balanced, towards 0 exploratory. */
  lambda?: number;
  /** Already resolved — 'auto' never reaches this file. */
  focusStrategy?: FocusStrategy;
  /** Absent leaves the size to main's gearbox, which is what 'auto' means. */
  focusK?: number;
}
