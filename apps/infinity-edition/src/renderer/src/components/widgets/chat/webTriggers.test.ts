// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * webTriggers.test.ts — the user's own web-search trigger words.
 *
 * These exist because the built-in keyword layers only cover EN/FR/ES. What matters is
 * that a word the user typed fires PREDICTABLY (their language, their casing, their
 * accents) and does not fire on a longer word that merely contains it — a trigger that
 * misfires silently sends every question to the web and burns their search quota.
 */
import { describe, it, expect } from 'vitest';
import { parseTriggerList, matchFirstTrigger } from './webTriggers';

describe('parseTriggerList', () => {
  it('accepts one per line, commas, or a mix — users will do either', () => {
    expect(parseTriggerList('morgen\nWetter')).toEqual(['morgen', 'Wetter']);
    expect(parseTriggerList('morgen, Wetter')).toEqual(['morgen', 'Wetter']);
    expect(parseTriggerList('morgen,Wetter\nPreis; Kurs')).toEqual(['morgen', 'Wetter', 'Preis', 'Kurs']);
  });

  it('keeps multi-word phrases intact', () => {
    expect(parseTriggerList('flight status\nstock price')).toEqual(['flight status', 'stock price']);
  });

  it('drops blanks and collapses duplicates, ignoring case and accents', () => {
    expect(parseTriggerList('  \n\nmeteo\n , \nMÉTÉO\n')).toEqual(['meteo']);
  });

  it('preserves the user\'s own spelling for display', () => {
    expect(parseTriggerList('Wetter')).toEqual(['Wetter']);
  });

  it('survives empty input', () => {
    expect(parseTriggerList('')).toEqual([]);
    expect(parseTriggerList('   ')).toEqual([]);
  });
});

describe('matchFirstTrigger', () => {
  it('fires on the user\'s own language — the reason this exists', () => {
    const de = ['morgen', 'Wetter'];
    // Both words are present; the verdict is the first CONFIGURED trigger, not the
    // first one to appear in the sentence, so the reason shown never wobbles.
    expect(matchFirstTrigger('Wie wird das Wetter morgen?', de)).toBe('morgen');
    expect(matchFirstTrigger('Wie wird das Wetter heute?', de)).toBe('Wetter');
    expect(matchFirstTrigger('Was gibt es morgen?', de)).toBe('morgen');
  });

  it('ignores case and accents in both directions', () => {
    expect(matchFirstTrigger('quelle METEO demain', ['météo'])).toBe('météo');
    expect(matchFirstTrigger('la météo du jour', ['meteo'])).toBe('meteo');
  });

  it('does not fire on a longer word that merely contains the trigger', () => {
    expect(matchFirstTrigger('une prixe quelconque', ['prix'])).toBeNull();
    expect(matchFirstTrigger('mon cousin arrive', ['cours'])).toBeNull();
  });

  it('still fires next to punctuation, where a word ends in practice', () => {
    for (const s of ['le prix, oui', '(prix)', 'prix ?', 'et le prix.'])
      expect(matchFirstTrigger(s, ['prix']), s).toBe('prix');
  });

  it('matches non-latin scripts as substrings — they have no word boundaries to use', () => {
    expect(matchFirstTrigger('明日の株価は？', ['株価'])).toBe('株価');
    expect(matchFirstTrigger('ما هو الطقس غدا', ['الطقس'])).toBe('الطقس');
  });

  it('returns the FIRST configured trigger that matches, so the reason shown is stable', () => {
    expect(matchFirstTrigger('le prix et la météo', ['météo', 'prix'])).toBe('météo');
  });

  it('is inert when nothing is configured', () => {
    expect(matchFirstTrigger('anything at all', [])).toBeNull();
    expect(matchFirstTrigger('', ['prix'])).toBeNull();
  });

  it('treats regex metacharacters as literal text, not as a pattern', () => {
    // A user typing "c++" or "a.b" must not build a regex that matches everything.
    expect(matchFirstTrigger('anything', ['.*'])).toBeNull();
    expect(matchFirstTrigger('prix du c++ moderne', ['c++'])).toBe('c++');
  });
});
