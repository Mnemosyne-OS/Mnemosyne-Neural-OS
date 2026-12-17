// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetCsv.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type CsvWarning =
  | { file: string; reason: 'mojibake' }
  | { file: string; reason: 'ambiguous-dates'; column: string }
  | { file: string; reason: 'ambiguous-numbers'; column: string; count: number }
  | { file: string; reason: 'no-header' }
  /** Every day of this file was ≤ 12: the order was taken from a sibling file with the same columns. */
  | { file: string; reason: 'dates-from-folder'; column: string; order: 'dmy' | 'mdy'; from: string }
  /** The last row was a total line (« TOTAL », « Sous-total »…): left out of every sum. */
  | { file: string; reason: 'total-row'; line: number };
