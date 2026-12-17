// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationBriefModel.test.ts — the brief chat's pure half (doc 283): the text
 * the code's questions assemble, the cost as it is shown (unknown stays
 * unknown, never 0), the pro mode kept or not.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FALLBACK_QUESTIONS, PRO_MODE_KEY, assembleFallback, briefCost, readProMode, usdText, writeProMode } from './creationBriefModel';

describe('creationBriefModel', () => {
  afterEach(() => { window.localStorage.removeItem(PRO_MODE_KEY); vi.restoreAllMocks(); });

  it('asks the five families of doc 283 §3, units first', () => {
    expect(FALLBACK_QUESTIONS).toEqual(['units', 'format', 'edit', 'item', 'keys']);
  });

  it('assembles the wish and one line per answer, a blank one left out', () => {
    const line = (q: string, a: string) => `${q}: ${a}.`;
    expect(assembleFallback(' a clock ', [{ q: 'units', answer: 'hours' }, { q: 'edit', answer: '  ' }, { q: 'format', answer: ' −6 h ' }], line))
      .toBe('a clock\nunits: hours.\nformat: −6 h.');
    expect(assembleFallback('a clock', [], line)).toBe('a clock');
  });

  it('sums the known costs, says unknown once a turn said nothing, and nothing before a turn', () => {
    expect(briefCost([])).toBeNull();
    expect(briefCost([0.0004, 0.0006])).toEqual({ usd: 0.001, unknown: false });
    expect(briefCost([0.0004, null])).toEqual({ usd: 0.0004, unknown: true });
  });

  it('writes a small amount without rounding it to 0', () => {
    expect(usdText(0.00042, 'en')).toBe('$0.00042');
  });

  it('keeps the pro mode, and stays on the chat when the storage refuses', () => {
    expect(readProMode()).toBe(false);
    writeProMode(true);
    expect(window.localStorage.getItem(PRO_MODE_KEY)).toBe('1');
    expect(readProMode()).toBe(true);
    writeProMode(false);
    expect(readProMode()).toBe(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readProMode()).toBe(false);
  });
});
