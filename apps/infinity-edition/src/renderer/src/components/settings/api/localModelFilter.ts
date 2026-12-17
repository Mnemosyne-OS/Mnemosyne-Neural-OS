// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localModelFilter.ts — which local models the list shows, and which wait behind
 * « show the others ».
 *
 * Field report 2026-09-26: the list had grown to 23 rows and nothing told an 8 GB
 * laptop that a 16 GB download would never load on it. The default view is now
 * the models THIS machine can host; a size selector narrows by weight; the rest
 * is one button away, never deleted from sight.
 *
 * Pure on purpose (no React, no IPC): every rule below is a claim about what a
 * person gets to see, so each one is pinned by a test.
 *
 * @module settings/api/localModelFilter
 */

/**
 * The selector's positions. `fits` is the default: « for my machine ».
 * `downloaded` (2026-11-14, INT-14) keeps what sits on this disk: the view
 * someone short of space needs, which no size band gave them.
 */
export type SizeFilter = 'fits' | 'light' | 'standard' | 'large' | 'all' | 'downloaded';
/** The selector's positions, in the order the list draws them. */
export const SIZE_FILTERS: readonly SizeFilter[] = ['fits', 'light', 'standard', 'large', 'all', 'downloaded'];

/** Weight bands, on the DOWNLOAD size: light < 3 GB ≤ standard < 8 GB ≤ large. */
export type SizeTier = 'light' | 'standard' | 'large';
export function tierOf(sizeGb: number): SizeTier {
  if (sizeGb < 3) return 'light';
  if (sizeGb < 8) return 'standard';
  return 'large';
}

/**
 * Can a machine with `totalRamGb` of physical memory host a model that asks for
 * `minRamGb`? `null` when the machine's memory is unknown.
 *
 * 🎭 Unknown is not « too heavy »: a probe that failed must never hide a model
 * the machine may well run (the voice gate's rule, doc 31 §8).
 *
 * 🪤 The OS reports LESS than the RAM printed on the box — firmware and an
 * integrated GPU reserve some. Comparing raw, every « RAM min 16 GB » row would
 * be hidden on the very machines sold as 16 GB. The reading is rounded UP: the
 * dev laptop reports 31.37 of 32 (0.63 reserved), and the same reserve on a
 * 16 GB laptop reads 15.37, which rounding to the NEAREST turned into 15 and
 * hid gpt-oss 20B (cold verification T8). The OS never reports more than is
 * installed, so rounding up cannot invent memory.
 */
export function fitsMachine(minRamGb: number, totalRamGb: number | null): boolean | null {
  if (totalRamGb === null || !Number.isFinite(totalRamGb) || totalRamGb <= 0) return null;
  return minRamGb <= Math.ceil(totalRamGb);
}

/** The shape the filter needs from a row. Custom models carry no numbers. */
export interface FilterableRow {
  value: string;
  sizeGb?: number;
  minRamGb?: number;
  legacy?: boolean;
}

export interface PartitionInput<R extends FilterableRow> {
  rows: R[];
  filter: SizeFilter;
  /** Physical memory, or null when not measured. */
  totalRamGb: number | null;
  /**
   * Rows that are ALWAYS shown whatever the filter says: the selected model, the
   * ones on disk, the ones downloading. A filter that hides the active model
   * reads as « my model disappeared », and one that hides a running download is
   * the exact failure the per-row progress chip was built to end.
   */
  pinned: ReadonlySet<string>;
  /** Model ids on this disk. Read by the `downloaded` position only; absent = none known. */
  downloaded?: ReadonlySet<string>;
}

export interface Partition<R> {
  shown: R[];
  hidden: R[];
}

/**
 * Splits the rows into what the list shows now and what waits behind the
 * « show the N others » button. Catalogue order is kept inside each half.
 *
 * - `all` hides nothing, superseded rows included.
 * - Every other position hides superseded (`legacy`) rows.
 * - `fits` keeps the rows this machine can host; RAM unknown keeps them all.
 * - `light` / `standard` / `large` keep one weight band, whatever the RAM:
 *   someone asking for large models wants to see them, and the row itself says
 *   when one is too heavy.
 * - A row with no numbers (a custom model the person added) is always shown:
 *   they put it there, and there is nothing to filter it on.
 * - `downloaded` keeps the rows on disk, custom ones included, and nothing else:
 *   it answers « what takes my space », not « what could I run ».
 */
export function partitionLocalRows<R extends FilterableRow>(
  { rows, filter, totalRamGb, pinned, downloaded }: PartitionInput<R>,
): Partition<R> {
  const shown: R[] = [];
  const hidden: R[] = [];
  for (const row of rows) {
    if (keep(row, filter, totalRamGb, downloaded) || pinned.has(row.value)) shown.push(row);
    else hidden.push(row);
  }
  return { shown, hidden };
}

function keep(row: FilterableRow, filter: SizeFilter, totalRamGb: number | null, downloaded?: ReadonlySet<string>): boolean {
  if (filter === 'downloaded') return downloaded?.has(row.value) ?? false;
  if (filter === 'all') return true;
  if (row.sizeGb === undefined || row.minRamGb === undefined) return true;
  if (row.legacy) return false;
  if (filter === 'fits') return fitsMachine(row.minRamGb, totalRamGb) !== false;
  return tierOf(row.sizeGb) === filter;
}
