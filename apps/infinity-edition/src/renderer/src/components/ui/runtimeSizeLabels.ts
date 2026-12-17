// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * runtimeSizeLabels — the size column of the resident-runtime list.
 *
 * Out of RuntimeRows.tsx (conventions pass 2026-09-30): a .tsx that exports a
 * component AND functions is refused by React Fast Refresh, so every save
 * reloaded the panels that import it.
 *
 * @module components/ui/runtimeSizeLabels
 */

/**
 * Bytes → "1.4 GB", or "—" when the size is unknown.
 *
 * 🚨 GB-only on purpose: the resident-runtime column compares things that
 * weigh gigabytes and reads better in one unit. Anything smaller goes through
 * `humanBytes` (lib/humanBytes), which picks the unit — reused for a 26 MB
 * model this one printed "0 GB", a MEASURED value rendered as zero.
 */
export function runtimeSizeLabel(approxBytes: number | null): string {
  if (approxBytes == null || !Number.isFinite(approxBytes)) return '—';
  return `${Math.round((approxBytes / 1024 ** 3) * 10) / 10} GB`;
}
