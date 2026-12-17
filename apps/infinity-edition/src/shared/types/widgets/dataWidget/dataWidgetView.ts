// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetView.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { Measure, SeriesBucket } from './dataWidgetMeasure';
import type { RecordsResult, Row, Scalar } from './dataWidgetRecords';

export interface ViewHonesty {
  /** Rows that passed the filters, before the limit. */
  total: number;
  /** Rows actually shown (≤ total). */
  shown: number;
  /** Files set aside, by reason. */
  skipped: RecordsResult['skipped'];
  /** Readable rows before any filter. */
  readable: number;
  /** What a CSV held that was read but not trusted. */
  warnings: RecordsResult['warnings'];
  /** CSV lines beyond the row cap, not read. */
  rowsNotRead: number;
}

/** What the measured views share: the measure and what it could not use. */
export interface MeasureHonesty {
  measure: Measure;
  unit: string | null;
  /** Rows whose measured field is not a number: left out of every sum and mean. */
  unmeasured: number;
}

export type DataWidgetModel =
  | ({ view: 'table' | 'list'; fields: string[]; rows: Row[] } & ViewHonesty)
  | ({ view: 'counter'; count: number } & ViewHonesty)
  | ({ view: 'bars'; field: string; groups: Array<{ key: Scalar | null; count: number; value: number | null }> } & ViewHonesty & MeasureHonesty)
  | ({
      view: 'kpi';
      /** The current period up to today (or every row, when there is no date field). */
      value: number | null;
      rows: number;
      /** The same elapsed span of the period before; null value when it holds no row. Absent without a date field. */
      compare: null | {
        period: 'week' | 'month' | 'year';
        current: { from: string; to: string };
        previous: { from: string; to: string; value: number | null; rows: number };
      };
      undated: number;
    } & ViewHonesty & MeasureHonesty)
  | ({ view: 'timeseries'; bucket: 'day' | 'week' | 'month'; buckets: SeriesBucket[]; undated: number; outOfRange: number } & ViewHonesty & MeasureHonesty);
