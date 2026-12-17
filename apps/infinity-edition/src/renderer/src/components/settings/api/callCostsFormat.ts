// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * callCostsFormat — the pure formatters of the cost journal panel.
 *
 * A sibling `.ts` on purpose: CallCostsPanel.tsx exports a component, and a
 * component file that also exports a function is a Fast Refresh boundary
 * ([[fast-refresh-mixed-exports]]).
 *
 * @module components/settings/api/callCostsFormat
 */

/** Latency as the eye reads it; a value nobody measured is a dash, never "0 ms" (sweep A5). */
export function fmtMs(ms: unknown): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
