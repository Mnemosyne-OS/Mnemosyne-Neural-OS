// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { setAside, monthHistogram, scanCells, percent, REASON_KEYS, gapLabel, GAP_CHOICES, DEFAULT_GAP } from './scanModel';

describe('setAside', () => {
  it('joins regenerated replies to the skips, largest first, each with its words', () => {
    const rows = setAside({ abandoned: 5, skippedBy: [{ reason: 'hidden', count: 2 }, { reason: 'tool-call', count: 9 }] });
    expect(rows.map(r => [r.reason, r.count])).toEqual([['tool-call', 9], ['regenerated', 5], ['hidden', 2]]);
    expect(rows.every(r => r.key === REASON_KEYS[r.reason])).toBe(true);
  });

  it('🎭 a reason nobody wrote words for keeps a null key, so the screen shows the raw code', () => {
    expect(setAside({ abandoned: 0, skippedBy: [{ reason: 'brand-new', count: 1 }] })).toEqual([
      { reason: 'brand-new', count: 1, key: null },
    ]);
  });

  it('nothing set aside is an empty list, not a row of zero', () => {
    expect(setAside({ abandoned: 0, skippedBy: [{ reason: 'empty', count: 0 }] })).toEqual([]);
  });
});

describe('monthHistogram', () => {
  it('an empty month between two is a bar of 0, so the gap is seen', () => {
    const h = monthHistogram([{ startedAt: '2025-11-03T10:00:00' }, { startedAt: '2026-01-20T10:00:00' }, { startedAt: null }]);
    expect(h.bars).toEqual([
      { month: '2025-11', count: 1 }, { month: '2025-12', count: 0 }, { month: '2026-01', count: 1 },
    ]);
    expect(h.undated).toBe(1);
  });

  it('keeps the most recent months and counts what it left out', () => {
    const h = monthHistogram([{ startedAt: '2020-01-01' }, { startedAt: '2026-01-01' }], 3);
    expect(h.bars.map(b => b.month)).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(h.olderLeftOut).toBe(1);
  });

  it('no date anywhere gives no bars, never an invented month', () => {
    expect(monthHistogram([{ startedAt: null }])).toEqual({ bars: [], undated: 1, olderLeftOut: 0 });
  });
});

describe('scanCells', () => {
  it('one cell per conversation, weighted by its share of messages', () => {
    expect(scanCells([{ turns: 10 }, { turns: 5 }])).toEqual({ cells: [{ weight: 1 }, { weight: 0.5 }], per: 1 });
  });

  it('past the ceiling, a cell stands for several and says how many', () => {
    const r = scanCells(Array.from({ length: 500 }, () => ({ turns: 1 })), 100);
    expect(r.per).toBe(5);
    expect(r.cells).toHaveLength(100);
  });
});

it('a gap reads in minutes under an hour, in hours from one hour', () => {
  expect(gapLabel(10)).toBe('10 min');
  expect(gapLabel(60)).toBe('1 h');
  expect(gapLabel(180)).toBe('3 h');
  expect(gapLabel(90)).toBe('90 min');
  expect(GAP_CHOICES).toContain(DEFAULT_GAP);
});

it('percent never divides by zero', () => {
  expect(percent(3, 0)).toBe(0);
  expect(percent(1, 3)).toBe(33);
});
