// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { labelVocabulary, lendableTerms } from './intentDescription';

describe('labelVocabulary — the words a cartridge name matches by', () => {
  it('drops the filler words of a name of several words', () => {
    expect(labelVocabulary('Lab Watch')).toBe('lab');
  });

  it('keeps a one-word name whole, filler or not', () => {
    expect(labelVocabulary('Watch')).toBe('watch');
  });

  it('keeps every word when all of them are filler', () => {
    expect(labelVocabulary('Open Memory')).toBe('open memory');
  });

  it('keeps a name with no filler as it is', () => {
    expect(labelVocabulary('Mnemo Roots')).toBe('mnemo root'); // folded: the plural goes
  });
});

describe('lendableTerms — « proche » is everyday French', () => {
  it('lends no « proche » from a description', () => {
    expect(lendableTerms('sa famille proche')).toEqual(['famille']);
  });
});
