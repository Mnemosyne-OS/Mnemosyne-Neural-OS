// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceLibraryModel.test.ts — what the Voices screen lists (doc 181 §13.3):
 * the tiles, their counts under a search, and the three orders.
 */
import { describe, expect, it } from 'vitest';
import { madeAt, shownVoices, voiceCounts, voiceFilters } from './voiceLibraryModel';

const made = (name: string, over: Partial<DesignedVoice> = {}): DesignedVoice => ({
  name, label: name, lang: 'fr', instruct: '', traits: [], free: '', seed: 1, seconds: 7, at: '2026-10-27T10:00:00.000Z', favorite: false, ...over,
});
const iris = made('Iris', { at: '2026-10-20T10:00:00.000Z', instruct: 'warm female voice' });
const bruno = made('Bruno', { lang: 'de', at: '2026-10-28T09:00:00.000Z', favorite: true });
const amy = made('amy', { lang: 'en', at: '2026-10-25T09:00:00.000Z' });
const odd = made('Zed', { lang: 'fr', at: 'not a date' });
const all = [iris, bruno, amy, odd];
const names = (vs: DesignedVoice[]) => vs.map(v => v.name);

describe('voiceFilters', () => {
  it('all, then the favorites, then each language in the app’s order', () => {
    expect(voiceFilters(all)).toEqual(['all', 'favorites', 'en', 'fr', 'de']);
  });

  it('no tile for what holds nothing', () => {
    expect(voiceFilters([iris])).toEqual(['all', 'fr']);
    expect(voiceFilters([])).toEqual(['all']);
  });
});

describe('voiceCounts', () => {
  it('counts each tile under the search typed', () => {
    const c = voiceCounts(all, '');
    expect([c.all, c.favorites, c.fr, c.de, c.en, c.es]).toEqual([4, 1, 2, 1, 1, 0]);
    // The search reads the label and what the model was told, accents and case folded.
    expect(voiceCounts(all, 'WARM').all).toBe(1);
    expect(voiceCounts(all, 'brúno').favorites).toBe(1);
  });
});

describe('shownVoices', () => {
  it('the newest first, and a date that does not read last', () => {
    expect(names(shownVoices(all, 'all', '', 'recent'))).toEqual(['Bruno', 'amy', 'Iris', 'Zed']);
    expect(madeAt(odd)).toBe(-Infinity);
  });

  it('by name, case folded', () => {
    expect(names(shownVoices(all, 'all', '', 'name'))).toEqual(['amy', 'Bruno', 'Iris', 'Zed']);
  });

  it('by language in the app’s order, the newest first inside one', () => {
    expect(names(shownVoices(all, 'all', '', 'lang'))).toEqual(['amy', 'Iris', 'Zed', 'Bruno']);
  });

  it('one tile at a time: the favorites, a language', () => {
    expect(names(shownVoices(all, 'favorites', '', 'recent'))).toEqual(['Bruno']);
    expect(names(shownVoices(all, 'fr', '', 'recent'))).toEqual(['Iris', 'Zed']);
    expect(names(shownVoices(all, 'fr', 'warm', 'recent'))).toEqual(['Iris']);
  });
});
