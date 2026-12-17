// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * localModelFilter.test.ts — each rule is a claim about what a person sees.
 */
import { describe, expect, it } from 'vitest';
import { fitsMachine, partitionLocalRows, tierOf, type FilterableRow } from './localModelFilter';

const small: FilterableRow = { value: 'small', sizeGb: 2.1, minRamGb: 5 };
const mid: FilterableRow = { value: 'mid', sizeGb: 5.2, minRamGb: 10 };
const big: FilterableRow = { value: 'big', sizeGb: 16.5, minRamGb: 24 };
const old: FilterableRow = { value: 'old', sizeGb: 4.7, minRamGb: 6, legacy: true };
const custom: FilterableRow = { value: 'custom' };
const ROWS = [small, mid, big, old, custom];
const none = new Set<string>();

const ids = (rows: FilterableRow[]) => rows.map(r => r.value);

describe('tierOf', () => {
  it('cuts at 3 GB and 8 GB, on the download size', () => {
    expect(tierOf(2.99)).toBe('light');
    expect(tierOf(3)).toBe('standard');
    expect(tierOf(7.99)).toBe('standard');
    expect(tierOf(8)).toBe('large');
  });
});

describe('fitsMachine', () => {
  it('rounds the reading UP, so a 16 GB laptop reporting 15.7 or 15.37 fits « RAM min 16 GB »', () => {
    expect(fitsMachine(16, 15.7)).toBe(true);
    expect(fitsMachine(16, 15.37)).toBe(true);
    expect(fitsMachine(24, 15.7)).toBe(false);
  });

  it('answers null, never false, when the machine could not be measured', () => {
    expect(fitsMachine(24, null)).toBeNull();
    expect(fitsMachine(24, 0)).toBeNull();
    expect(fitsMachine(24, Number.NaN)).toBeNull();
  });
});

describe('partitionLocalRows', () => {
  it('« for my machine » keeps what fits and hides the rest and the superseded rows', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'fits', totalRamGb: 16, pinned: none });
    expect(ids(p.shown)).toEqual(['small', 'mid', 'custom']);
    expect(ids(p.hidden)).toEqual(['big', 'old']);
  });

  it('hides nothing on the strength of an unknown reading', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'fits', totalRamGb: null, pinned: none });
    expect(ids(p.shown)).toEqual(['small', 'mid', 'big', 'custom']);
    expect(ids(p.hidden)).toEqual(['old']);
  });

  it('a size band shows its models whatever the RAM — the row says when one is too heavy', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'large', totalRamGb: 8, pinned: none });
    expect(ids(p.shown)).toEqual(['big', 'custom']);
  });

  it('« all » hides nothing, superseded rows included', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'all', totalRamGb: 8, pinned: none });
    expect(ids(p.hidden)).toEqual([]);
  });

  it('a pinned row is shown whatever the filter: selected, on disk or downloading', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'light', totalRamGb: 8, pinned: new Set(['old', 'big']) });
    expect(ids(p.shown)).toEqual(['small', 'big', 'old', 'custom']);
  });

  it('a custom model, with no numbers to filter on, is always shown', () => {
    for (const filter of ['fits', 'light', 'standard', 'large'] as const) {
      const p = partitionLocalRows({ rows: [custom], filter, totalRamGb: 4, pinned: none });
      expect(ids(p.shown), filter).toEqual(['custom']);
    }
  });

  // INT-14, 2026-11-14: « what takes my disk » had no view; « for this machine »
  // means « fits in RAM », not « downloaded ».
  it('« downloaded » keeps what sits on disk, custom rows included, and nothing else', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'downloaded', totalRamGb: 16, pinned: none, downloaded: new Set(['big', 'custom']) });
    expect(ids(p.shown)).toEqual(['big', 'custom']);
    expect(ids(p.hidden)).toEqual(['small', 'mid', 'old']);
  });

  it('« downloaded » with nothing known on disk shows only the pinned rows', () => {
    const p = partitionLocalRows({ rows: ROWS, filter: 'downloaded', totalRamGb: 16, pinned: new Set(['mid']) });
    expect(ids(p.shown)).toEqual(['mid']);
  });
});
