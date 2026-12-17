// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/widgets/dataWidget/dataWidgetSpec.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** What a number on a kpi, a bar or a point MEANS: how many rows, or the sum / mean of one field. */
export const MEASURE_OPS = ['count', 'sum', 'avg'] as const;

export type MeasureOp = typeof MEASURE_OPS[number];
