// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetRecords.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CsvWarning } from './dataWidgetCsv';

export type Scalar = string | number | boolean;

export type Row = { readonly file: string; readonly values: Readonly<Record<string, Scalar>> };

export type SkipReason = 'unreadable' | 'too-large' | 'not-json' | 'not-object' | 'no-front-matter';

export interface RecordsResult {
  rows: Row[];
  skipped: Array<{ file: string; reason: SkipReason; detail?: string }>;
  /** Files of a kind this reader does not know (not .json/.md/.csv). Counted, not errors. */
  ignored: number;
  /** What a CSV held that was read but not trusted (ambiguous dates or numbers, lost accents). */
  warnings: CsvWarning[];
  /** CSV lines beyond MAX_ROWS, not read. 0 when none. */
  rowsNotRead: number;
}
