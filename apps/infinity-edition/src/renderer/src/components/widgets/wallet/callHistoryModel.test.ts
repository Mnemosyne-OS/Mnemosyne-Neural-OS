// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * callHistoryModel.test.ts — the per-call cost sheet may never turn an unknown
 * cost into a cheap one, in the chart or in the total.
 */
import { describe, it, expect } from 'vitest';
import { chartBars, groupByDay, routeTotals, toCallPoints, totalFigure, totalOf, type JournalEntry } from './callHistoryModel';

const entry = (over: Partial<JournalEntry>): JournalEntry => ({
  ts: 1_000, model: 'm', route: 'sponsored', ok: true, costUsd: null, ...over,
});

describe('toCallPoints', () => {
  it('prices each call with the far view rule (gate debit, local estimate, local zero, unknown)', () => {
    const pts = toCallPoints([
      entry({ route: 'sponsored', billedUsdMicro: 20_000 }),
      entry({ route: 'byok', costUsd: 0.003 }),
      entry({ route: 'local' }),
      entry({ route: 'selfhosted' }),
    ]);
    expect(pts.map(p => p.cost)).toEqual([
      { kind: 'value', usdMicro: 20_000 },
      { kind: 'value', usdMicro: 3_000 },
      { kind: 'value', usdMicro: 0 },
      { kind: 'unknown' },
    ]);
  });

  it('drops a row it cannot place in time, never dates it 1970', () => {
    const pts = toCallPoints([entry({ ts: NaN }), entry({ ts: 5 })]);
    expect(pts.map(p => p.ts)).toEqual([5]);
  });

  it('keeps a verification tagged as such, and nothing else (doc 129)', () => {
    const pts = toCallPoints([entry({ purpose: 'verify' }), entry({})]);
    expect(pts.map(p => p.purpose)).toEqual(['verify', undefined]);
  });

  it('reads an unread journal as no points', () => {
    expect(toCallPoints(undefined)).toEqual([]);
  });
});

describe('the total', () => {
  it('is a floor when a call could not be priced', () => {
    const pts = toCallPoints([entry({ billedUsdMicro: 10_000 }), entry({})]);
    const total = totalOf(pts);
    expect(total).toEqual({ usdMicro: 10_000, pricedCalls: 1, unknownCalls: 1 });
    expect(totalFigure(total)).toEqual({ kind: 'value', usdMicro: 10_000, partial: true });
  });

  it('is exact when every call is priced', () => {
    const pts = toCallPoints([entry({ billedUsdMicro: 1 }), entry({ billedUsdMicro: 2 })]);
    expect(totalFigure(totalOf(pts))).toEqual({ kind: 'value', usdMicro: 3, partial: false });
  });

  it('is unknown, never $0, when nothing could be priced', () => {
    expect(totalFigure(totalOf(toCallPoints([entry({})])))).toEqual({ kind: 'unknown' });
    expect(totalFigure(totalOf([]))).toEqual({ kind: 'absent' });
  });
});

describe('chartBars', () => {
  it('draws the most recent calls oldest-first, scaled to the dearest shown', () => {
    // Journal order is newest first.
    const pts = toCallPoints([
      entry({ ts: 3, billedUsdMicro: 40 }),
      entry({ ts: 2 }),
      entry({ ts: 1, billedUsdMicro: 10 }),
    ]);
    const bars = chartBars(pts);
    expect(bars.map(b => b.point.ts)).toEqual([1, 2, 3]);
    expect(bars.map(b => b.height)).toEqual([0.25, null, 1]);
  });

  it('keeps only the most recent `max` calls', () => {
    const pts = toCallPoints([entry({ ts: 3 }), entry({ ts: 2 }), entry({ ts: 1 })]);
    expect(chartBars(pts, 2).map(b => b.point.ts)).toEqual([2, 3]);
  });

  it('draws a run of free calls as a flat line, not scaled to an invented peak', () => {
    const pts = toCallPoints([entry({ route: 'local' }), entry({ route: 'local' })]);
    expect(chartBars(pts).map(b => b.height)).toEqual([0, 0]);
  });
});

describe('groupByDay', () => {
  const at = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h).getTime();

  it('folds calls into local days, newest day first, each with its own total', () => {
    const pts = toCallPoints([
      entry({ ts: at(2026, 10, 4, 13), billedUsdMicro: 3_000 }),
      entry({ ts: at(2026, 10, 4, 9), route: 'selfhosted' }),
      entry({ ts: at(2026, 10, 3, 22), billedUsdMicro: 5_000 }),
    ]);
    const days = groupByDay(pts);
    expect(days.map(d => [d.key, d.points.length])).toEqual([['2026-10-04', 2], ['2026-10-03', 1]]);
    expect(days[0]?.total).toEqual({ usdMicro: 3_000, pricedCalls: 1, unknownCalls: 1 });
    expect(days[1]?.total).toEqual({ usdMicro: 5_000, pricedCalls: 1, unknownCalls: 0 });
  });

  it('never splits a day in two when an older call sits between newer ones', () => {
    const pts = toCallPoints([
      entry({ ts: at(2026, 10, 4, 13) }),
      entry({ ts: at(2026, 10, 3, 22) }),
      entry({ ts: at(2026, 10, 4, 8) }),
    ]);
    expect(groupByDay(pts).map(d => [d.key, d.points.length])).toEqual([['2026-10-04', 2], ['2026-10-03', 1]]);
  });
});

describe('routeTotals', () => {
  it('totals each route present, in a fixed order, and leaves an absent route out', () => {
    const pts = toCallPoints([
      entry({ route: 'byok', costUsd: 0.002 }),
      entry({ route: 'sponsored', billedUsdMicro: 3_000 }),
      entry({ route: 'byok', costUsd: null }),
    ]);
    expect(routeTotals(pts)).toEqual([
      { route: 'sponsored', total: { usdMicro: 3_000, pricedCalls: 1, unknownCalls: 0 } },
      { route: 'byok', total: { usdMicro: 2_000, pricedCalls: 1, unknownCalls: 1 } },
    ]);
  });
});
