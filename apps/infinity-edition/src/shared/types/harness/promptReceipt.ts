// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/harness/promptReceipt.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One block of the prompt: where it sits, what it is called, what it weighs. */
export interface ReceiptBlock {
  role: 'system' | 'user';
  /** The block's own marker (`COMMANDS`, `Mnemosyne OS manual`), or a name for unmarked text. */
  label: string;
  chars: number;
  /** Estimated with the window budget's own estimator (pessimistic, script by script). */
  tokens: number;
}

/** What one turn sent. */
export interface TurnReceipt {
  /** ISO time the turn was sent. */
  at: string;
  /** Who sent it: `orb` for a spoken turn, else the turn's origin (`chat`, `routine`, …). */
  surface: string;
  blocks: ReceiptBlock[];
  totalChars: number;
  totalTokens: number;
}
