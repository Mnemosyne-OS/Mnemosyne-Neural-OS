// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * humanBytes — the ONE "how big is this file" for the renderer.
 *
 * The chat import and the cartridge backup each had their own, rounding
 * differently (conventions pass, 2026-09-25, doc 118): the same file could
 * read « 12 MB » in one window and « 12.3 MB » in another.
 */

/**
 * A size in bytes, rounded for a human.
 *
 * 🎭 A size nobody measured renders as a dash, never as `0 B` — the two say
 * opposite things about whether the file was read.
 */
export function humanBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}
