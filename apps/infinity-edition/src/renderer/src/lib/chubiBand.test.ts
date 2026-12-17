// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { beforeEach, describe, expect, it } from 'vitest';
import { CHUBI_BAND_KEY, DEFAULT_CHUBI_BAND, parseChubiBand, readChubiBand, resetChubiBand, setBandMember } from './chubiBand';

beforeEach(() => {
  window.localStorage.removeItem(CHUBI_BAND_KEY);
  resetChubiBand();
});

describe('chubiBand', () => {
  it('starts with everyone ticked', () => {
    expect(readChubiBand()).toEqual(['chubi', 'one', 'chuba', 'random']);
    expect(readChubiBand()).toBe(DEFAULT_CHUBI_BAND);
  });

  it('keeps the canonical order, drops unknown members, reads empty as random', () => {
    expect(parseChubiBand(['random', 'chuba', 'ghost', 'chuba', 3])).toEqual(['chuba', 'random']);
    expect(parseChubiBand([])).toEqual(['random']);
    expect(parseChubiBand('chubi')).toBeNull();
  });

  it('unticking the last member leaves random, and the choice survives a reload', () => {
    for (const m of ['chubi', 'one', 'chuba', 'random'] as const) setBandMember(m, false);
    expect(readChubiBand()).toEqual(['random']);
    setBandMember('one', true);
    setBandMember('random', false);
    resetChubiBand();
    expect(readChubiBand()).toEqual(['one']);
  });

  it('an unreadable stored value is the default', () => {
    window.localStorage.setItem(CHUBI_BAND_KEY, '{not json');
    expect(readChubiBand()).toBe(DEFAULT_CHUBI_BAND);
  });
});
