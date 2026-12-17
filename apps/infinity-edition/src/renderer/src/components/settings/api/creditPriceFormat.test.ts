// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { choosableDoors, countryKey, effectiveDoors, formatPriceUsd, leavesNoOpenDoor, type CreditPriceProvider } from './creditPriceFormat';

const provider = (door: string, over: Partial<CreditPriceProvider> = {}): CreditPriceProvider => ({
  door, company: door, country: 'China', open: true, usedByDefault: false, textOnly: door !== 'google',
  models: [{ model: `${door}-m`, inputPerMTokUsd: 1, outputPerMTokUsd: 2 }], ...over,
});

describe('formatPriceUsd — a price per million tokens, honestly', () => {
  it('keeps the digits that carry money and drops the ones that do not', () => {
    expect(formatPriceUsd(0.405)).toBe('$0.405');
    expect(formatPriceUsd(1.62)).toBe('$1.62');
    expect(formatPriceUsd(12.15)).toBe('$12.15');
    expect(formatPriceUsd(0.3375)).toBe('$0.3375');
    expect(formatPriceUsd(0.04536)).toBe('$0.04536');
    expect(formatPriceUsd(2)).toBe('$2.00');
  });
  it('a value that is not a number is a dash, never $NaN', () => {
    expect(formatPriceUsd(Number.NaN)).toBe('—');
  });
});

describe('countryKey', () => {
  it('names the key of a country the gate writes in English', () => {
    expect(countryKey('China')).toBe('api.creditsTab.countries.china');
    expect(countryKey('United States')).toBe('api.creditsTab.countries.unitedStates');
  });
});

describe('the provider choice', () => {
  const list = [provider('google', { open: false, usedByDefault: true }), provider('deepseek', { usedByDefault: true }), provider('minimax', { open: false })];

  it('Google is never a box to tick: it was the only door anybody ever had', () => {
    expect(choosableDoors(list).map((p) => p.door)).toEqual(['deepseek', 'minimax']);
  });

  it('never chose = the providers the gate uses by default', () => {
    expect([...effectiveDoors(list, null)].sort()).toEqual(['deepseek', 'google']);
  });

  it('an explicit choice is taken as is, even empty', () => {
    expect([...effectiveDoors(list, [])]).toEqual([]);
    expect([...effectiveDoors(list, ['minimax'])]).toEqual(['minimax']);
  });

  it('unticking the only OPEN provider is said before it is saved', () => {
    expect(leavesNoOpenDoor(list, new Set(['google', 'minimax']))).toBe(true);
    expect(leavesNoOpenDoor(list, new Set(['deepseek']))).toBe(false);
  });

  it('an open Google keeps chat alive whatever is ticked', () => {
    const withGoogle = [provider('google', { open: true }), provider('deepseek')];
    expect(leavesNoOpenDoor(withGoogle, new Set())).toBe(false);
  });
});
