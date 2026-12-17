// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * walletFarFigures.test.ts — an unknown cost is not a small cost.
 *
 * The whole module exists for one failure: a big confident "$0.00" read from
 * across the board, which nobody zooms in to verify. Every case below is a
 * place where a zero would have looked perfectly reasonable and been false.
 */
import { describe, it, expect } from 'vitest';
import {
  lastCallFigure, todayFigure, remainingFigure, figureText,
  type CallCost,
} from './walletFarFigures';

describe('lastCallFigure', () => {
  it('takes the gate debit on a sponsored call', () => {
    // The local estimator returns null there on purpose — only the gate prices
    // it — so a reader that only knew `costUsd` would say "unknown" about the
    // one route that actually knows.
    const call: CallCost = { route: 'sponsored', billedUsdMicro: 4200, costUsd: null };
    expect(lastCallFigure(call)).toEqual({ kind: 'value', usdMicro: 4200 });
  });

  it('takes the local estimate on a personal key', () => {
    expect(lastCallFigure({ route: 'byok', costUsd: 0.0031 }))
      .toEqual({ kind: 'value', usdMicro: 3100 });
  });

  it('says unknown for a sponsored call that carried no debit', () => {
    // A charge the gate did not report is not a free call.
    expect(lastCallFigure({ route: 'sponsored', costUsd: null }).kind).toBe('unknown');
  });

  it('says zero for a local call, because that zero is measured', () => {
    expect(lastCallFigure({ route: 'local', costUsd: null })).toEqual({ kind: 'value', usdMicro: 0 });
  });

  it('shows nothing at all when the journal is empty', () => {
    // "No calls yet" and "the last one was free" are different sentences.
    expect(lastCallFigure(undefined).kind).toBe('absent');
  });

  it('refuses a cost that is not a number rather than folding it to zero', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(lastCallFigure({ route: 'byok', costUsd: bad }).kind, String(bad)).toBe('unknown');
      expect(lastCallFigure({ route: 'sponsored', billedUsdMicro: bad, costUsd: null }).kind, String(bad)).toBe('unknown');
    }
  });
});

describe('todayFigure', () => {
  it('totals a day whose calls were all priced', () => {
    expect(todayFigure({ spentUsdMicro: 12_000, pricedCalls: 4, sponsoredCalls: 4 }))
      .toEqual({ kind: 'value', usdMicro: 12_000, partial: false });
  });

  it('marks the total a FLOOR when some calls could not be priced', () => {
    // A total that quietly omits what it could not price lies about its own
    // coverage; the "≥" is what stops it.
    const f = todayFigure({ spentUsdMicro: 12_000, pricedCalls: 3, sponsoredCalls: 5 });
    expect(f).toEqual({ kind: 'value', usdMicro: 12_000, partial: true });
    expect(figureText(f)).toMatch(/^≥ /);
  });

  it('says unknown when today had calls and none of them was priced', () => {
    expect(todayFigure({ spentUsdMicro: 0, pricedCalls: 0, sponsoredCalls: 3 }).kind).toBe('unknown');
  });

  it('shows nothing when nothing went through the sponsored route today', () => {
    // "$0.00" here is indistinguishable from a day of free calls.
    expect(todayFigure({ spentUsdMicro: 0, pricedCalls: 0, sponsoredCalls: 0 }).kind).toBe('absent');
    expect(todayFigure(undefined).kind).toBe('absent');
  });
});

describe('remainingFigure', () => {
  it('is what the grant has left', () => {
    expect(remainingFigure({ grantedUsdMicro: 30_000_000, usedUsdMicro: 5_290_000 }))
      .toEqual({ kind: 'value', usdMicro: 24_710_000 });
  });

  it('never goes negative on an overdrawn account', () => {
    // One request may slightly overdraw a near-empty balance; a negative
    // number would read as a debt this wallet does not model.
    expect(remainingFigure({ grantedUsdMicro: 1_000, usedUsdMicro: 1_500 }))
      .toEqual({ kind: 'value', usdMicro: 0 });
  });

  it('shows nothing without a grant, rather than an empty balance', () => {
    // "$0.00" reads as "you have run out"; the truth is "this does not apply to
    // you". Same sentence, opposite meanings.
    expect(remainingFigure(null).kind).toBe('absent');
    expect(remainingFigure({ grantedUsdMicro: 0, usedUsdMicro: 0 }).kind).toBe('absent');
  });
});

describe('figureText', () => {
  it('renders an unknown and an absence the same way: as nothing', () => {
    expect(figureText({ kind: 'unknown' })).toBe('—');
    expect(figureText({ kind: 'absent' })).toBe('—');
  });

  it('keeps enough digits for a cost smaller than a cent', () => {
    // A chat turn on the credit tier costs a fraction of a cent. Rounded to
    // cents it prints "$0.00" — the same lie by another route.
    expect(figureText({ kind: 'value', usdMicro: 4_200 })).toBe('$0.0042');
    expect(figureText({ kind: 'value', usdMicro: 24_710_000 })).toBe('$24.71');
  });

  it('keeps a measured zero at two digits', () => {
    expect(figureText({ kind: 'value', usdMicro: 0 })).toBe('$0.00');
  });
});
