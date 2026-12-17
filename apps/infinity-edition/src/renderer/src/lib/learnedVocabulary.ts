// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * learnedVocabulary — which word of a confirmed sentence the orb may learn,
 * and the guards that decide whether it may (doc 207 §14).
 *
 * The person answered « command » on a line of the notebook, chose the window
 * the sentence wanted, and clicks one word of it. That click is the only yes:
 * nothing here learns on its own. This module says which words to offer and
 * refuses a word that would change anything else the router does. Main only
 * stores what passed.
 *
 * Pure: no React, no IPC. The router and the catalogue it reads are passed in.
 *
 * @module lib/learnedVocabulary
 */
import { interpretVoice, openVerbsFor, routerOwnTerms, foldTraditionalHan, type VoiceActionItem } from '../components/shell/voice/voiceCommands';
import { isUnspaced, tokenizeIntent, type IntentEntry } from './intentMatch';
import { INTENT_VOCABULARY } from './intentVocabulary';
import { learnedCollision, withLearnedWords, type LearnedWord } from './intentCatalogue';
import type { LangCode } from '../i18n/useI18n';

/** Why a word is refused, shown on its button. */
export type LearnRefusal =
  | 'TOO_SHORT'
  | 'ROUTER_WORD'
  | 'COMMON_WORD'
  | 'TAKEN'
  | 'ALREADY'
  | 'NOT_ENOUGH'
  | 'MOVES_OTHERS';

export type LearnCheck =
  | { ok: true; term: string }
  | { ok: false; why: LearnRefusal; by?: string };

/**
 * Frequent words a window may never be named by, per language (guard 3). Not
 * a stopword list for matching: the router needs none, its vocabulary is
 * closed. Only the door a learned word would come in by.
 */
const COMMON_WORDS: Record<LangCode, string> = {
  fr: 'mais avec pour dans sans sous chez vers comme quand alors donc aussi encore toujours jamais rien tout tous toute toutes '
    + 'bien tres plus moins peut faut fait faire avoir etre suis sont sera etait avait cette celui celle leur leurs notre votre '
    + 'nous vous elle elles ils voila voici ouais allez bon bonjour salut merci truc chose choses quelque autre autres meme '
    + 'juste vraiment maintenant aujourd demain hier petit grand nouveau nouvelle irina hermes',
  en: 'with from into over under about after before when then than that this these those there here they them their what '
    + 'which while would could should have been being does done make made just really very more most some much many other '
    + 'thing things okay yeah hello thanks today tomorrow yesterday little great irina hermes',
  es: 'pero para como cuando donde desde hasta entre sobre tambien siempre nunca nada todo todos toda todas bien muy mucho '
    + 'poco otra otro otros esta este esto estos esas esos ellos ellas nosotros vosotros tengo tiene hace hacer puede quiero '
    + 'vale bueno hola gracias ahora hoy manana ayer cosa cosas irina hermes',
  de: 'aber oder wenn dann denn noch schon immer nicht nichts alles alle viel sehr mehr weniger kann muss soll will habe '
    + 'haben sein bist sind wird wurde ihre unser euer diese dieser dieses jetzt heute morgen gestern hallo danke ding '
    + 'dinge etwas andere irina hermes',
  pt: 'mas para como quando onde desde entre sobre tambem sempre nunca nada todo todos toda todas bem muito pouco outra outro '
    + 'outros esta este isto estes essas esses eles elas tenho tem fazer pode quero bom ola obrigado agora hoje amanha '
    + 'ontem coisa coisas irina hermes',
  ru: 'если когда тогда тоже всегда никогда ничего всё все очень много мало другой другая другие этот эта это эти '
    + 'может можно нужно надо хочу есть было будет сейчас сегодня завтра вчера привет спасибо вещь ирина гермес',
  zh: '一下 什么 怎么 这个 那个 我们 你们 他们 现在 今天 明天 昨天 东西 谢谢 你好 可以 一个',
};

const commonCache = new Map<LangCode, ReadonlySet<string>>();
function commonTerms(lang: LangCode): ReadonlySet<string> {
  let set = commonCache.get(lang);
  if (!set) {
    set = new Set(tokenizeIntent(COMMON_WORDS[lang] ?? '').map(t => t.term));
    commonCache.set(lang, set);
  }
  return set;
}

let shippedCache: Array<{ term: string; id: string }> | null = null;
/** Every word the shipped table declares, in all seven languages, with its window. */
function shippedTerms(): Array<{ term: string; id: string }> {
  if (!shippedCache) {
    shippedCache = [];
    for (const [id, row] of Object.entries(INTENT_VOCABULARY)) {
      for (const words of Object.values(row)) {
        for (const tk of tokenizeIntent(words)) shippedCache.push({ term: tk.term, id });
      }
    }
  }
  return shippedCache;
}

/** The comparison form of a word, the same fold as a heard sentence (guard 6). */
export function learnedTerm(word: string): string {
  return tokenizeIntent(foldTraditionalHan(word).toLowerCase())[0]?.term ?? '';
}

function tooShort(term: string): boolean {
  if (/\p{Script=Han}/u.test(term)) return [...term].length < 2;
  return [...term].length < 4;
}

/** Glue characters a Chinese run is also cut at: they never name a window. */
const HAN_GLUE = ['的', '我', '把', '给', '帮', '了', '吧', '呢', '啊', '这', '那', '它', '个', '请'];

/**
 * A Chinese run is ONE token (no spaces): « 打开诺拉地图 ». It is cut at every
 * word already known (the router's own, the catalogue's, the frequent ones,
 * the glue characters), and what is left between the cuts is offered.
 */
function hanPieces(run: string, known: readonly string[]): string[] {
  let rest = run;
  for (const k of [...known].sort((a, b) => b.length - a.length)) if (k) rest = rest.split(k).join(' ');
  return rest.split(/\s+/).filter(p => [...p].length >= 2);
}

/**
 * The words of a sentence the person may click: long enough, not the router's
 * own, not a frequent word, not already a name or a keyword of any window of
 * the catalogue. In their order of appearance, once each.
 */
export function candidateWords(sentence: string, lang: LangCode, catalogue: readonly IntentEntry[]): Array<{ word: string; term: string }> {
  const own = routerOwnTerms();
  const common = commonTerms(lang);
  const out: Array<{ word: string; term: string }> = [];
  const seen = new Set<string>();
  const offer = (word: string, term: string) => {
    if (seen.has(term)) return;
    if (tooShort(term) || own.has(term) || common.has(term)) return;
    if (catalogue.some(e => e.labelTerms.has(term) || e.keywordTerms.has(term))) return;
    seen.add(term);
    out.push({ word, term });
  };
  for (const tk of tokenizeIntent(foldTraditionalHan(sentence))) {
    if (/\p{Script=Han}/u.test(tk.term)) {
      const known = [...own, ...common, ...HAN_GLUE, ...catalogue.flatMap(e => [...e.keywordTerms, ...e.labelTerms])].filter(k => /\p{Script=Han}/u.test(k));
      for (const piece of hanPieces(tk.term, known)) offer(piece, piece);
      continue;
    }
    offer(tk.raw, tk.term);
  }
  return out;
}

/** What the router does with a sentence, in one comparable string. */
function routeOf(text: string, widgets: VoiceActionItem[], catalogue: readonly IntentEntry[]): string {
  const r = interpretVoice(text, widgets, undefined, catalogue) as { kind: string; id?: string; op?: string; appId?: string };
  return `${r.kind}:${r.id ?? ''}:${r.op ?? ''}:${r.appId ?? ''}`;
}

/** The sentence that names `term` behind the language's first open verb. */
function openSentence(lang: LangCode, word: string): string {
  const verb = openVerbsFor(lang)[0] ?? 'open';
  return /\p{Script=Han}/u.test(verb) ? `${verb}${word}` : `${verb} ${word}`;
}

/**
 * Whether the orb may learn `word` for `target`, in `lang`. The six guards of
 * doc 207 §14.3, cheapest first. `catalogue` is the language's catalogue as
 * the router reads it today, WITH the learned words already active.
 */
export function checkLearnedWord(input: {
  word: string;
  lang: LangCode;
  target: string;
  /** The catalogue without the learned words (the shipped and installed shelf). */
  base: readonly IntentEntry[];
  learned: readonly LearnedWord[];
  widgets: VoiceActionItem[];
  /** Sentences the person answered « no » to: they must stay what they are. */
  noSentences: readonly string[];
}): LearnCheck {
  const term = learnedTerm(input.word);
  if (!term || tooShort(term)) return { ok: false, why: 'TOO_SHORT' };
  return wordRefusal(input, term) ?? takenRefusal(input, term) ?? routeRefusal(input, term) ?? { ok: true, term };
}

type LearnInput = Parameters<typeof checkLearnedWord>[0];

/** Guard 3, then a word already learned: no catalogue needed. */
function wordRefusal(input: LearnInput, term: string): LearnCheck | null {
  // Guard 3: the router's own words and the frequent words. Containment for a
  // script matched inside words: « 打开笔记 » holds the verb « 打开 ».
  const own = routerOwnTerms();
  if (own.has(term)) return { ok: false, why: 'ROUTER_WORD' };
  if (isUnspaced(term) && [...own].some(o => isUnspaced(o) && (o.includes(term) || term.includes(o)))) return { ok: false, why: 'ROUTER_WORD' };
  if (commonTerms(input.lang).has(term)) return { ok: false, why: 'COMMON_WORD' };

  if (input.learned.some(w => w.lang === input.lang && w.term === term)) return { ok: false, why: 'ALREADY' };
  return null;
}

/** Guards 1 and 2: another window's name or keyword, in this catalogue, and anywhere in the shipped table of the seven languages. */
function takenRefusal(input: LearnInput, term: string): LearnCheck | null {
  const by = learnedCollision(term, input.target, input.base);
  if (by) return { ok: false, why: 'TAKEN', by };
  const inside = isUnspaced(term);
  const shipped = shippedTerms().find(s => s.id !== input.target
    && (s.term === term || ((inside || isUnspaced(s.term)) && (s.term.includes(term) || term.includes(s.term)))));
  if (shipped) return { ok: false, why: 'TAKEN', by: input.base.find(e => e.id === shipped.id)?.label ?? shipped.id };
  return null;
}

/** Guards 4 and 5, through the router itself: the word opens its window, and nothing else moves. */
function routeRefusal(input: LearnInput, term: string): LearnCheck | null {
  const lang = input.lang;
  const before = withLearnedWords(input.base, input.learned, lang).entries;
  const candidate: LearnedWord = {
    id: '__candidate__', word: input.word, term, lang, target: input.target, targetLabel: '', entryId: '', sentence: '', at: 0,
  };
  const after = withLearnedWords(input.base, [...input.learned, candidate], lang).entries;

  // Guard 4: the word alone, behind an open verb, opens the chosen window.
  const probe = interpretVoice(openSentence(lang, input.word), input.widgets, undefined, after) as { kind: string; id?: string };
  if (probe.kind !== 'action' || probe.id !== input.target) return { ok: false, why: 'NOT_ENOUGH' };

  // Guard 5: nothing else moves. Every shipped keyword of every window behind
  // an open verb, the « no » sentences, the sentences of the other learned words.
  const replay: string[] = [...input.noSentences, ...input.learned.filter(w => w.lang === lang).map(w => w.sentence)];
  for (const e of input.base) {
    for (const k of e.keywordTerms) replay.push(openSentence(lang, k));
  }
  for (const s of replay) {
    if (!s.trim()) continue;
    if (routeOf(s, input.widgets, before) !== routeOf(s, input.widgets, after)) return { ok: false, why: 'MOVES_OTHERS' };
  }
  return null;
}
