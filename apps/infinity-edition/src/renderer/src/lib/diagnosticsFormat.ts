// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * diagnosticsFormat — the numbers the diagnostics panel puts in front of a human.
 *
 * Extracted from the widget because this is the layer that has already been
 * wrong twice in one day: raw bytes rendered as `1572864/2449331371 B`, and a
 * fabricated `0 B/s` standing in for a counter the platform never reported.
 * Formatting looks like decoration until it makes a working system look broken —
 * so it belongs somewhere it can be tested without mounting React.
 *
 * @module lib/diagnosticsFormat
 */

/** How a percentage should read: fine, warming, or a problem. */
export type Load = 'ok' | 'warn' | 'hot';

export function loadLevel(pct: number): Load {
  if (pct > 80) return 'hot';
  if (pct > 50) return 'warn';
  return 'ok';
}

/** CSS variables with literal fallbacks — the panel renders before a theme loads. */
export const LOAD_COLOR: Record<Load, string> = {
  ok: 'var(--accent-success-text, #00ff88)',
  warn: 'var(--accent-warning-text, #f59e0b)',
  hot: 'var(--accent-error-text, #ef4444)',
};

/**
 * Bytes per second → "1.2 MB/s". Throughput is only ever read at a glance.
 *
 * A negative or non-finite input yields "—", never a number: those come from a
 * counter the platform could not read, and rendering them as 0 B/s would claim
 * a measurement that was never taken.
 */
export function perSecond(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B/s`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB/s`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB/s`;
}

/**
 * Cumulative bytes → "4.2 MB". Deliberately a different unit from perSecond:
 * the panel shows machine-wide RATES next to Mnemosyne's own TOTALS, and the
 * two must never be mistaken for each other.
 */
export function totalBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** The minimum a GPU entry has to expose to be ranked. */
interface RankableGpu { vramTotal?: number }

/**
 * The GPU worth charting: the one with the most VRAM, i.e. the discrete card
 * local inference runs on. Ranking by VRAM rather than taking the first entry,
 * because the integrated chip is usually listed first and would draw a flat
 * line through every model load.
 */
export function primaryGpu<T extends RankableGpu>(controllers: readonly T[] | undefined): T | null {
  let best: T | null = null;
  for (const c of controllers ?? []) {
    if (!best || (c.vramTotal ?? 0) > (best.vramTotal ?? 0)) best = c;
  }
  return best;
}
