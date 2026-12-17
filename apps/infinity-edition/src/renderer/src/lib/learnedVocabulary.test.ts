// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The guards a learned word goes through (doc 207 §14.3), on the real dock
 * and the real built-in catalogue of each language.
 */
import { describe, it, expect } from 'vitest';
import { candidateWords, checkLearnedWord, learnedTerm } from './learnedVocabulary';
import { builtinEntries, withLearnedWords, type LearnedWord } from './intentCatalogue';
import { buildEntry } from './intentMatch';
import { ALL_BUILTIN_ITEMS } from './dockConfig';
import { interpretVoice, type VoiceActionItem } from '../components/shell/voice/voiceCommands';
import type { LangCode } from '../i18n/useI18n';

const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map((a) => ({ id: a.id, label: a.label }));

function check(word: string, target: string, lang: LangCode = 'fr', extra: { learned?: LearnedWord[]; no?: string[] } = {}) {
  return checkLearnedWord({ word, lang, target, base: builtinEntries(lang), learned: extra.learned ?? [], widgets: DOCK, noSentences: extra.no ?? [] });
}

function learned(word: string, target: string, lang = 'fr', sentence = ''): LearnedWord {
  return { id: `id-${word}`, word, term: learnedTerm(word), lang, target, targetLabel: target, entryId: 'e', sentence, at: 1 };
}

const opens = (said: string, lang: LangCode, words: LearnedWord[]) => {
  const r = interpretVoice(said, DOCK, undefined, withLearnedWords(builtinEntries(lang), words, lang).entries) as { kind: string; id?: string };
  return r.kind === 'action' ? r.id : r.kind;
};

describe('learned words (doc 207 §14)', () => {
  it('a mis-heard name is accepted, and then opens its window', () => {
    expect(opens('Ouvre NoralMap', 'fr', [])).toBe('ask');
    const c = check('NoralMap', 'neural');
    expect(c).toEqual({ ok: true, term: 'noralmap' });
    expect(opens('Ouvre NoralMap', 'fr', [learned('NoralMap', 'neural')])).toBe('neural');
  });

  it('still needs an open verb: the word alone is not a command', () => {
    expect(opens('NoralMap', 'fr', [learned('NoralMap', 'neural')])).toBe('ask');
    expect(opens('parle-moi de noralmap et de la vie en général ce soir', 'fr', [learned('NoralMap', 'neural')])).toBe('ask');
  });

  it('never steals a word another window declares, in its language or in any of the seven', () => {
    expect(check('galerie', 'notes')).toMatchObject({ ok: false, why: 'TAKEN', by: 'Gallery' });
    expect(check('notebook', 'orb-notebook')).toMatchObject({ ok: false, why: 'TAKEN' });
  });

  it('never steals a word an installed cartridge declares', () => {
    const shelf = [...builtinEntries('fr'), buildEntry({ id: 'cartridge:x', label: 'Xylo', icon: '🧩', kind: 'installed', appId: 'x', vocabulary: 'marimba' })];
    const c = checkLearnedWord({ word: 'marimba', lang: 'fr', target: 'notes', base: shelf, learned: [], widgets: DOCK, noSentences: [] });
    expect(c).toMatchObject({ ok: false, why: 'TAKEN', by: 'Xylo' });
  });

  it('a word another LANGUAGE declares for another window is refused, though this catalogue does not have it', () => {
    // « notizen » is Notes in German only: the French shelf alone would let it in.
    expect(builtinEntries('fr').some((e) => e.keywordTerms.has('notizen'))).toBe(false);
    expect(check('notizen', 'neural')).toMatchObject({ ok: false, why: 'TAKEN' });
  });

  it('containment holds for an installed cartridge word too, not only for the shipped table', () => {
    const shelf = [...builtinEntries('ru'), buildEntry({ id: 'cartridge:x', label: 'Xylo', icon: '🧩', kind: 'installed', appId: 'x', vocabulary: 'суперкнига' })];
    const c = checkLearnedWord({ word: 'книга', lang: 'ru', target: 'neural', base: shelf, learned: [], widgets: DOCK, noSentences: [] });
    expect(c).toMatchObject({ ok: false, why: 'TAKEN', by: 'Xylo' });
  });

  it('Russian and Chinese words are refused when they sit inside another window word', () => {
    // « метки » is inside « заметки » (Notes): the engine matches Cyrillic by containment.
    expect(check('метки', 'orb-notebook', 'ru')).toMatchObject({ ok: false, why: 'TAKEN' });
  });

  it('refuses the router own words, frequent words and short ones', () => {
    expect(check('ferme', 'notes')).toMatchObject({ ok: false, why: 'ROUTER_WORD' });
    expect(check('打开笔记', 'notes', 'zh')).toMatchObject({ ok: false, why: 'ROUTER_WORD' });
    expect(check('vraiment', 'notes')).toMatchObject({ ok: false, why: 'COMMON_WORD' });
    // « mais » folds to « mai » (the plural rule): too short before it is even common.
    expect(check('mais', 'notes')).toMatchObject({ ok: false, why: 'TOO_SHORT' });
    expect(check('abc', 'notes')).toMatchObject({ ok: false, why: 'TOO_SHORT' });
  });

  it('refuses a word already learned in that language', () => {
    expect(check('noralmap', 'neural', 'fr', { learned: [learned('NoralMap', 'neural')] })).toMatchObject({ ok: false, why: 'ALREADY' });
  });

  it('refuses a word that does not open the chosen window', () => {
    expect(check('zorblax', 'no-such-window')).toMatchObject({ ok: false, why: 'NOT_ENOUGH' });
  });

  it('refuses a word that would turn a « no » sentence into a command', () => {
    expect(check('zorblax', 'notes', 'fr', { no: ['ouvre zorblax'] })).toMatchObject({ ok: false, why: 'MOVES_OTHERS' });
    expect(check('zorblax', 'notes', 'fr', { no: ['dis-moi la météo'] })).toEqual({ ok: true, term: 'zorblax' });
  });

  it('refuses a word that would take the sentence of another learned word', () => {
    const before = learned('quorbix', 'neural', 'fr', 'ouvre quorbix zorblax');
    // Each word alone opens its window; together the sentence would tie, so it would move.
    expect(check('zorblax', 'notes', 'fr', { learned: [before] })).toMatchObject({ ok: false, why: 'MOVES_OTHERS' });
  });

  it('offers only the words the router does not know', () => {
    expect(candidateWords('Ouvre la NeuralMap, merci', 'fr', builtinEntries('fr')).map((w) => w.word)).toEqual(['NeuralMap']);
    expect(candidateWords('Ouvre mes notes', 'fr', builtinEntries('fr'))).toEqual([]);
  });

  it('Chinese: the run is cut at the known words, and the piece left can be learned', () => {
    // « 打开 » is the open verb and « 地图 » a Neural Map keyword: « 诺拉 » is what is left.
    expect(candidateWords('打开诺拉地图', 'zh', builtinEntries('zh')).map((w) => w.word)).toEqual(['诺拉']);
    expect(check('诺拉', 'neural', 'zh')).toEqual({ ok: true, term: '诺拉' });
    expect(opens('打开诺拉', 'zh', [learned('诺拉', 'neural', 'zh')])).toBe('neural');
  });

  it('folds a traditional character like a heard sentence', () => {
    expect(learnedTerm('標註')).toBe('标注');
  });
});

describe('withLearnedWords (doc 207 §14.3, §14.4)', () => {
  it('adds a word in its own language only', () => {
    const w = learned('NoralMap', 'neural', 'fr');
    expect(opens('Open noralmap', 'en', [w])).toBe('ask');
    expect(opens('Ouvre noralmap', 'fr', [w])).toBe('neural');
  });

  it('suspends a word a cartridge installed later declares, and a word whose window is gone; never mutates the shelf', () => {
    const base = builtinEntries('fr');
    const neural = base.find((e) => e.id === 'neural')!;
    const shelf = [...base, buildEntry({ id: 'cartridge:x', label: 'Xylo', icon: '🧩', kind: 'installed', appId: 'x', vocabulary: 'noralmap' })];
    const out = withLearnedWords(shelf, [learned('NoralMap', 'neural'), learned('quorbix', 'cartridge:gone')], 'fr');
    expect(out.suspended.get('id-NoralMap')).toEqual({ by: 'Xylo' });
    expect(out.suspended.get('id-quorbix')).toEqual({ missing: true });
    expect(out.entries.find((e) => e.id === 'neural')!.keywordTerms.has('noralmap')).toBe(false);
    const fine = withLearnedWords(base, [learned('NoralMap', 'neural')], 'fr');
    expect(fine.entries.find((e) => e.id === 'neural')!.keywordTerms.has('noralmap')).toBe(true);
    expect(neural.keywordTerms.has('noralmap')).toBe(false);
    expect(builtinEntries('fr').find((e) => e.id === 'neural')!.keywordTerms.has('noralmap')).toBe(false);
  });
});
