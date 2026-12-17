// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Drift + hygiene for the intent vocabulary.
 *
 * The locale JSON files have a completeness test; this table lives in code, so
 * it needs its own. What is checked here is not spelling but the three ways this
 * table can rot silently: a widget with no words at all (unreachable by
 * description), a row for a widget that no longer exists, and a word pasted into
 * the wrong language — which happened once while writing it, a Russian word left
 * inside the Chinese row for the neural map.
 */
import { describe, it, expect } from 'vitest';
import { ALL_BUILTIN_ITEMS } from './dockConfig';
import { INTENT_VOCABULARY, vocabularyFor, type VocabularyRow } from './intentVocabulary';
import { foldVocabulary } from './intentMatch';
import { LANGUAGES, type LangCode } from '../i18n/useI18n';

const LOCALES = Object.keys(LANGUAGES) as LangCode[];
const LATIN_LOCALES: LangCode[] = ['en', 'fr', 'es', 'de', 'pt'];

const CYRILLIC = /[Ѐ-ӿ]/;
const CJK = /[一-鿿]/;

describe('coverage', () => {
  it('every built-in widget can be reached by description', () => {
    const missing = ALL_BUILTIN_ITEMS.filter(item => !INTENT_VOCABULARY[item.id]);
    expect(missing.map(m => m.id)).toEqual([]);
  });

  it('no row describes a widget that no longer exists', () => {
    const known = new Set(ALL_BUILTIN_ITEMS.map(i => i.id));
    const orphans = Object.keys(INTENT_VOCABULARY).filter(id => !known.has(id));
    expect(orphans).toEqual([]);
  });

  it('every row answers in all seven languages', () => {
    const holes: string[] = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      for (const lang of LOCALES) {
        if (!row[lang]?.trim()) holes.push(`${id}.${lang}`);
      }
    }
    expect(holes).toEqual([]);
  });

  it('vocabularyFor is empty for something that is not in the table', () => {
    expect(vocabularyFor('no-such-widget', 'fr')).toBe('');
  });
});

describe('script hygiene', () => {
  it('a Latin row carries no Cyrillic and no Chinese', () => {
    const wrong: string[] = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      for (const lang of LATIN_LOCALES) {
        const text = row[lang] ?? '';
        if (CYRILLIC.test(text)) wrong.push(`${id}.${lang}: cyrillic`);
        if (CJK.test(text)) wrong.push(`${id}.${lang}: chinese`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the Russian row is Cyrillic and the Chinese row is Chinese', () => {
    const wrong: string[] = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      if (!CYRILLIC.test(row.ru)) wrong.push(`${id}.ru: no cyrillic`);
      if (CJK.test(row.ru)) wrong.push(`${id}.ru: chinese inside`);
      if (!CJK.test(row.zh)) wrong.push(`${id}.zh: no chinese`);
      if (CYRILLIC.test(row.zh)) wrong.push(`${id}.zh: cyrillic inside`);
    }
    expect(wrong).toEqual([]);
  });

  it('a Chinese term is at least two characters', () => {
    // One character matches by containment and would fire on almost any
    // sentence — the Chinese half of the "closed vocabulary" guarantee.
    const tooShort: string[] = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      for (const term of row.zh.split(/\s+/).filter(Boolean)) {
        if (term.length < 2) tooShort.push(`${id}.zh: ${term}`);
      }
    }
    expect(tooShort).toEqual([]);
  });
});

describe('discrimination', () => {
  it('no word reaches more than three windows in the same language', () => {
    // A word declared on half the app is not a keyword, it is noise: it would
    // put every window on screen and rank them by accident.
    const tooCommon: string[] = [];
    for (const lang of LOCALES) {
      const owners = new Map<string, string[]>();
      for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
        for (const term of new Set(foldVocabulary((row as VocabularyRow)[lang]))) {
          owners.set(term, [...(owners.get(term) ?? []), id]);
        }
      }
      for (const [term, ids] of owners) {
        if (ids.length > 3) tooCommon.push(`${lang}: "${term}" → ${ids.join(', ')}`);
      }
    }
    expect(tooCommon).toEqual([]);
  });

  it('a row folds to at least four distinct search terms', () => {
    // Below that a widget is effectively only reachable by its English label.
    const thin: string[] = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      for (const lang of LOCALES) {
        const terms = new Set(foldVocabulary((row as VocabularyRow)[lang]));
        if (terms.size < 4) thin.push(`${id}.${lang}: ${terms.size}`);
      }
    }
    expect(thin).toEqual([]);
  });
});
