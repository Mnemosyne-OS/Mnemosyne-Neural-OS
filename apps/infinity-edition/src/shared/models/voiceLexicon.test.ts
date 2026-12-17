// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pronunciation lexicon: one replacement rule for the window AND for the
 * agent voice door, and a guard on what a mirrored file may carry.
 */
import { describe, it, expect } from 'vitest';
import { applyLexiconMap, sanitizeLexicon, isCapitalsEntry, LEXICON_MAX_ENTRIES } from './voiceLexicon';

describe('applyLexiconMap', () => {
  it('replaces whole words, in any case for an entry with a lowercase letter', () => {
    expect(applyLexiconMap('Mnemosyne, MNEMOSYNE et mnemosyne.', { Mnemosyne: 'nemozine' }))
      .toBe('nemozine, nemozine et nemozine.');
  });

  it('an entry in capitals only matches its own case: « OS » is not « un os »', () => {
    // The real rule of the dev machine, 2026-09-30.
    expect(applyLexiconMap('Mnemosyne OS. Un os de chien, OSSUAIRE.', { OS: 'Ô Esse' }))
      .toBe('Mnemosyne Ô Esse. Un os de chien, OSSUAIRE.');
  });

  it('a word with no letter at all is not a capitals entry', () => {
    expect(isCapitalsEntry('42')).toBe(false);
    expect(isCapitalsEntry('IA')).toBe(true);
    expect(isCapitalsEntry('Ia')).toBe(false);
  });

  it('a spoken form holding $ patterns is text, never a replacement pattern', () => {
    expect(applyLexiconMap('say OS', { OS: '$& and $1' })).toBe('say $& and $1');
  });

  it('a word with regex characters matches literally', () => {
    expect(applyLexiconMap('C.I. vs CXI', { 'C.I': 'cé i' })).toBe('cé i. vs CXI');
  });

  it('the longer entry wins over a shorter one it contains, whatever the order taught', () => {
    expect(applyLexiconMap('Mnemosyne OS et OS', { OS: 'O S', 'Mnemosyne OS': 'nemozine O S' }))
      .toBe('nemozine O S et O S');
  });

  it('an empty map leaves the text untouched', () => {
    expect(applyLexiconMap('Mnemosyne OS', {})).toBe('Mnemosyne OS');
  });
});

describe('sanitizeLexicon', () => {
  it('keeps string pairs, drops blanks, non-strings and oversized entries', () => {
    expect(sanitizeLexicon({ OS: 'Ô Esse', ' ': 'x', A: '  ', B: 3, [`${'w'.repeat(81)}`]: 'x', C: 'y'.repeat(201) }))
      .toEqual({ OS: 'Ô Esse' });
  });

  it('anything that is not an object gives an empty map', () => {
    for (const raw of [null, undefined, 'OS', 3, ['OS']]) expect(sanitizeLexicon(raw)).toEqual({});
  });

  it('caps the number of entries', () => {
    const big = Object.fromEntries(Array.from({ length: LEXICON_MAX_ENTRIES + 20 }, (_, i) => [`w${i}`, `s${i}`]));
    expect(Object.keys(sanitizeLexicon(big))).toHaveLength(LEXICON_MAX_ENTRIES);
  });
});
