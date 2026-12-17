// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * updateDownloadFormat.ts — the numbers on the update card, as pure functions.
 *
 * Separate from the component on purpose: a .tsx that exports both a component
 * and plain values is the pair React Fast Refresh refuses, and every save above
 * it reloads the whole shell. It also means the one rule that matters here —
 * an unknown never renders as a zero — is pinned by a test.
 *
 * The units (B/KB/MB/GB, s/min/h) are left untranslated: they read the same in
 * the seven bundles we ship, and inventing localised abbreviations for them
 * would be seven chances to say something wrong.
 */

/** 1024-based, labelled the way every desktop OS labels it. */
const STEP = 1024;
const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/**
 * `null` in, em dash out. A download whose size the feed never reported must
 * not be drawn as "0 MB" — that is a measurement nobody made.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= STEP && unit < UNITS.length - 1) {
    value /= STEP;
    unit += 1;
  }
  // Bytes and kilobytes have no useful fraction; megabytes and up get one.
  const digits = unit >= 2 ? 1 : 0;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

/** Same contract: an unmeasured duration is a dash, never "0 s". */
export function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = Math.floor(s / 3600);
  const min = Math.round((s % 3600) / 60);
  return min ? `${h} h ${min} min` : `${h} h`;
}

/** Width of the bar, in percent. An unknown percentage fills nothing — the
 *  component draws its indeterminate sweep instead. */
export function barWidth(pct: number | null): number {
  if (pct === null || !Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, pct));
}
