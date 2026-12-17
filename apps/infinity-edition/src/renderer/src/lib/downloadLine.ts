// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * downloadLine.ts — the one line under a download bar: how much has landed,
 * how fast, and how long it has been going.
 *
 * Pure, and shared by the two surfaces that install the image engine, because
 * the failure it exists to prevent is a per-surface failure: a percentage on
 * its own cannot tell "slow" from "dead". 1.5 GB of weights on a modest link
 * spends minutes inside a single integer, and a tester on an M1 read that as
 * « moteur theia qui reste bloqué à 11 % de download » (field 2026-09-03).
 * A clock that keeps moving is the cheapest possible proof of life — the
 * lesson doc 86 §v8 already paid for on the matting chip.
 *
 * Reuses the update card's formatters (doc 91 §7) rather than growing a second
 * set: they already keep the rule that an unmeasured number renders as a dash.
 */
import { formatBytes, formatDuration } from '../components/shell/updateDownloadFormat';

export interface DownloadTelemetry {
  bytes?: number;
  total?: number;
  bps?: number | null;
}

/**
 * Build the line, or `null` when there is genuinely nothing measured to say —
 * in which case the caller shows the bar alone rather than a row of dashes.
 *
 * `t` is the caller's translator; the two byte keys are borrowed from the
 * update card's namespace on purpose. They are already translated in all seven
 * bundles and say exactly this; a private copy would be seven chances to drift.
 */
export function downloadLine(
  tel: DownloadTelemetry | null | undefined,
  elapsedMs: number | null,
  t: (key: string) => string,
): string | null {
  const parts: string[] = [];

  const { bytes, total, bps } = tel ?? {};
  if (typeof bytes === 'number' && Number.isFinite(bytes) && typeof total === 'number' && total > 0) {
    parts.push(t('appUpdate.ofTotal').replace('{done}', formatBytes(bytes)).replace('{total}', formatBytes(total)));
  }

  // A rate of zero is not a slow download, it is the assertion that nothing is
  // arriving — and over a twenty-second window that assertion is wrong often
  // enough to be cruel. Unknown and zero both render as nothing; the clock
  // below carries the liveness instead.
  if (typeof bps === 'number' && Number.isFinite(bps) && bps > 0) {
    parts.push(t('appUpdate.rate').replace('{rate}', formatBytes(bps)));
  }

  if (typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) && elapsedMs >= 1000) {
    parts.push(t('theia.elapsed').replace('{time}', formatDuration(elapsedMs / 1000)));
  }

  return parts.length ? parts.join(' · ') : null;
}
