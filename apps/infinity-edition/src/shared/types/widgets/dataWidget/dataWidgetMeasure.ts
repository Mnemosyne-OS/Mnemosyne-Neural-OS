// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetMeasure.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { MeasureOp } from './dataWidgetSpec';

export interface Measure { op: MeasureOp; field?: string }

export interface SeriesBucket {
  /** First day of the bucket, ISO. */
  start: string;
  value: number | null;
  rows: number;
  /** The bucket that contains today: not over yet. */
  partial: boolean;
}
