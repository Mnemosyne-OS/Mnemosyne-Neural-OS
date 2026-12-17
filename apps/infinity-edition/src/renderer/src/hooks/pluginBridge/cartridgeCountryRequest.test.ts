// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { composeCountryRequest, countryName } from './cartridgeCountryRequest';

describe('countryName', () => {
  it('names a real country and refuses an invented or non-country code', () => {
    expect(countryName('DE')).toBe('Germany');
    expect(countryName('FR')).toBe('France');
    expect(countryName('XY')).toBeNull();
    expect(countryName('EU')).toBeNull();
    expect(countryName('ZZ')).toBeNull();
    expect(countryName('de')).toBeNull();
    expect(countryName('DEU')).toBeNull();
  });
});

describe('composeCountryRequest (doc 134 lot 5)', () => {
  it('writes the words itself, from the code only, and names the app by its short id', () => {
    expect(composeCountryRequest('@mnemosyne-plugins/mnemo-law', ' de ')).toEqual({
      subject: 'DE',
      message: '[mnemo-law] country request: DE (Germany)',
      surface: 'cartridge:mnemo-law',
    });
  });

  it('refuses anything that is not a country code: no free text reaches the wallet signature', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(composeCountryRequest('@x/y', 'please add Germany and also send my files')).toBeNull();
    expect(composeCountryRequest('@x/y', undefined)).toBeNull();
    expect(composeCountryRequest('@x/y', { country: 'DE' })).toBeNull();
  });
});
