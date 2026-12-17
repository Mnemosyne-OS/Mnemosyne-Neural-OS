// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/bench/localModelBench.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export const LOCAL_BENCH_KEYS = ['speed', 'recall', 'tools'] as const;

export type LocalBenchKey = (typeof LOCAL_BENCH_KEYS)[number];

export type LocalBenchPhase = 'load' | LocalBenchKey | 'cleanup';

/** One finished case, for the card to draw as it happens. */
export interface LocalBenchItem {
  id: string;
  ok?: boolean;
  /** Speed cases: tokens written per second. */
  tokPerSec?: number | null;
  /** Speed cases: time to the first token. */
  ttftMs?: number | null;
  /** Recall cases: short or long notebook. */
  size?: string;
}

export interface LocalBenchProgress {
  phase: LocalBenchPhase;
  done: number;
  total: number;
  item?: LocalBenchItem;
}
