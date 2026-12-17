// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * checkLearnedWord, pinned before it is split (CONVENTIONS §4.3).
 *
 * The shipped table of words is replaced by a small one (the reference must
 * not move when the shipped vocabulary does), the catalogue is built by hand,
 * one word is already learned. Each scenario asks for words in French,
 * English and Chinese; several fail two guards at once (a frequent word that
 * is also the router's, a word another window ships that is also too short),
 * so the refusal names which guard runs first.
 * Recorded: the verdict of every word.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { checkLearnedWord } from './learnedVocabulary';
import { buildEntry } from './intentMatch';
import type { LearnedWord } from './intentCatalogue';
import type { VoiceActionItem } from '../components/shell/voice/voiceCommands';
import type { LangCode } from '../i18n/useI18n';
import { checkGolden, playTwice } from '../testing/goldenKit';

vi.mock('./intentVocabulary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./intentVocabulary')>()),
  INTENT_VOCABULARY: {
    agenda: { fr: 'calendrier, rendez-vous', en: 'calendar' },
    notes: { fr: 'carnet', en: 'notebook' },
    todo: { fr: 'tâches, corvées', zh: '待办' },
    music: { fr: 'chanson, mélodie' },
  },
}));

const WIDGETS: VoiceActionItem[] = [{ id: 'agenda', label: 'Agenda' }, { id: 'notes', label: 'Notes' }, { id: 'todo', label: 'To-do' }];
const BASE = [
  buildEntry({ id: 'agenda', label: 'Agenda', icon: 'a', kind: 'builtin', vocabulary: 'calendrier, rendez-vous, calendar' }),
  buildEntry({ id: 'notes', label: 'Notes', icon: 'n', kind: 'builtin', vocabulary: 'carnet, notebook' }),
  buildEntry({ id: 'todo', label: 'To-do', icon: 't', kind: 'builtin', vocabulary: 'tâches, tasks, 待办' }),
];
const learned = (word: string, lang: string, target: string, sentence: string): LearnedWord => ({
  id: `l-${word}`, word, term: word.toLowerCase(), lang, target, targetLabel: target, entryId: target, sentence, at: 1,
});
const LEARNED: LearnedWord[] = [learned('calepin', 'fr', 'notes', 'ouvre mon calepin'), learned('diary', 'en', 'agenda', 'open my diary')];

interface Scenario { name: string; lang: LangCode; target: string; words: string[]; no?: string[]; learned?: LearnedWord[] }

const SCENARIOS: Scenario[] = [
  { name: 'too short, empty, punctuation', lang: 'fr', target: 'notes', words: ['', 'zz', 'abc', '!!', '  '] },
  { name: 'the router\'s own words and frequent words', lang: 'fr', target: 'notes', words: ['ouvre', 'ferme', 'merci', 'irina', 'toujours', 'plein'] },
  { name: 'already learned, in its language or another', lang: 'fr', target: 'notes', words: ['calepin', 'Calepin', 'diary'], learned: LEARNED },
  { name: 'another window\'s name or keyword', lang: 'fr', target: 'notes', words: ['calendrier', 'Agenda', 'tâches', 'corvées', 'mélodie', 'chanson'] },
  { name: 'its own window\'s words', lang: 'fr', target: 'agenda', words: ['calendrier', 'carnet'] },
  { name: 'words that open the window, or not', lang: 'fr', target: 'notes', words: ['grimoire', 'bouquin', 'cahier'], no: ['', 'ouvre mon bouquin'], learned: LEARNED },
  { name: 'a target no entry carries', lang: 'fr', target: 'ghost', words: ['fantome'] },
  // Two guards at once: learned AND frequent, learned AND another window's word.
  // « encore », not « toujours »: the fold drops a final s, and the helper stores the raw lower case.
  { name: 'learned already, and frequent or taken too', lang: 'fr', target: 'notes', words: ['encore', 'calendrier', 'chanson'], learned: [
    learned('encore', 'fr', 'notes', 'ouvre mon encore'), learned('calendrier', 'fr', 'notes', 'ouvre mon calendrier'), learned('chanson', 'fr', 'notes', 'ouvre ma chanson'),
  ] },
  { name: 'english', lang: 'en', target: 'notes', words: ['scrapbook', 'thing', 'calendar', 'diary', 'open'], learned: LEARNED },
  { name: 'chinese', lang: 'zh', target: 'notes', words: ['待办事项', '打开', '笔', '诺拉地图', '谢谢'] },
];

function play(s: Scenario): unknown {
  return s.words.map((word) => [word, checkLearnedWord({
    word, lang: s.lang, target: s.target, base: BASE, learned: s.learned ?? [], widgets: WIDGETS, noSentences: s.no ?? [],
  })]);
}

const GOLDEN = join(__dirname, 'learnedVocabulary.checkLearnedWord.golden.json');

describe('checkLearnedWord, pinned (golden)', () => {
  it('every scripted word is judged exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
