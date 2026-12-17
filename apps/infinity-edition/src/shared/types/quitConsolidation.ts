// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/quitConsolidation.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What the human ticked to consolidate at close. */
export interface QuitConsolidationOptions {
  /** Extract durable facts of live conversations (fast, local). */
  facts: boolean;
  /** Run a deep dream of consolidation (longer, opt-in). */
  dream: boolean;
}

export interface QuitConsolidationConfig {
  /** Ask before closing (when there is pending content). */
  promptEnabled: boolean;
  /** Run the saved options silently on every close, no prompt. */
  auto: boolean;
  options: QuitConsolidationOptions;
}
