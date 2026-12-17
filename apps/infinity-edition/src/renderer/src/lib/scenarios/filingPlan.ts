// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filingPlan — which subject a dropped file goes under, with no model and no
 * embedder (doc 164 §4, measured in §12.1).
 *
 * The rule is the one lot 0 measured on a real course folder, in this order:
 * 1. the file NAME, accents lost on the way repaired (« m_thodologie ») and
 *    abbreviations read (« méthodo »): 8 courses of 9 placed, no error;
 * 2. only when the name says nothing, the subject searched as the whole PHRASE
 *    she typed in the file's text (« introduction au droit », never the loose
 *    word « droit », which is in every paragraph of a law course);
 * 3. otherwise the file stays unplaced, and the plan asks her.
 *
 * 🚨 The text is never the first signal: on the measured folder it sent 8
 * courses of 9 to the wrong subject. 🚨 The bench (`tools/bench-harness/
 * scenario-filing-bench.ts`, mode `cascade`) imports `placeFile` from here, so
 * the rule shipped is the rule measured, never a second copy.
 * ⚠️ The rule was derived on those 11 files (doc 164 §12.1): a candidate, to
 * confirm on a second folder. Three constants are chosen, not measured:
 * `PHRASE_LEAD`, `MIN_ABBREVIATION` and `MIN_SUBJECT_ABBREVIATION` (the last
 * one added after the lot 1 verification, on a case the folder never had).
 *
 * @module lib/scenarios/filingPlan
 */
import { foldTerm, foldVocabulary, tokenizeIntent } from '../intentMatch';
import { leafName } from './scenarioFiles';

/** A file word shorter than this never counts as an abbreviation (« me », « dro »). */
export const MIN_ABBREVIATION = 5;
/**
 * A SUBJECT word shorter than this never counts as an abbreviation of a longer
 * file word. Lower than the file side on purpose: she types « stats » (folded to
 * « stat ») or « maths » for « Introduction à la statistique ». The noise it
 * accepts: « info » reads both « informatique » and « information ».
 */
export const MIN_SUBJECT_ABBREVIATION = 4;
/** In the text, the winning phrase must appear this many times more than the next one. */
export const PHRASE_LEAD = 2;

/** Grammar words of a subject name, never matched on their own. */
const STOP = new Set([
  'au', 'aux', 'du', 'de', 'des', 'la', 'le', 'les', 'et', 'en', 'un', 'une',
  'the', 'of', 'and', 'to', 'in', 'el', 'los', 'las', 'del', 'y', 'con', 'para',
  'da', 'do', 'das', 'dos', 'der', 'die', 'und',
]);

export type PlacedBy = 'name' | 'text';

export interface Placement {
  /** The subject, as she typed it; null when nothing decided. */
  topic: string | null;
  by: PlacedBy | null;
}

/** The words of a subject that carry its meaning. */
export function subjectTerms(subject: string): string[] {
  return foldVocabulary(subject).filter(t => t.length >= 3 && !STOP.has(t));
}

function termSet(text: string): Set<string> {
  return new Set(tokenizeIntent(text).map(t => t.term));
}

/**
 * Exact word, or an abbreviation on either side: a file word that abbreviates
 * the subject word (« methodo » → « methodologie »), or a subject word that
 * abbreviates a file word (she typed « stats », the file says « statistique »).
 */
function termHits(term: string, words: Set<string>): boolean {
  if (words.has(term)) return true;
  for (const w of words) {
    if (w.length >= MIN_ABBREVIATION && w.length < term.length && term.startsWith(w)) return true;
    if (term.length >= MIN_SUBJECT_ABBREVIATION && term.length < w.length && w.startsWith(term)) return true;
  }
  return false;
}

/**
 * The words of a file name, plus the subject words its damaged spellings stand
 * for: an underscore between two letters is one lost character (« m_thodologie »).
 */
function nameWords(baseName: string, subjects: readonly string[]): Set<string> {
  const words = termSet(baseName);
  const damaged = baseName.toLowerCase().match(/[\p{L}\p{N}]+(?:_[\p{L}\p{N}]+)+/gu) ?? [];
  for (const d of damaged) {
    const pattern = new RegExp(`^${foldTerm(d).split('_').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.')}$`);
    for (const s of subjects) {
      for (const t of subjectTerms(s)) if (pattern.test(t)) words.add(t);
    }
  }
  return words;
}

/** The file name without its folder and its extension. */
export function baseNameOf(fileName: string): string {
  const leaf = leafName(fileName);
  const dot = leaf.lastIndexOf('.');
  return dot > 0 ? leaf.slice(0, dot) : leaf;
}

/**
 * The subject whose words the name covers best; a tie or no word at all
 * leaves the file unplaced (two subjects equally named is a question for her).
 */
export function placeByName(fileName: string, subjects: readonly string[]): string | null {
  const words = nameWords(baseNameOf(fileName), subjects);
  const scored = subjects.map(s => {
    const terms = subjectTerms(s);
    const hit = terms.filter(t => termHits(t, words)).length;
    return { s, cov: terms.length ? hit / terms.length : 0 };
  }).sort((a, b) => b.cov - a.cov);
  const [first, second] = scored;
  if (!first || first.cov === 0) return null;
  if (second && second.cov === first.cov) return null;
  return first.s;
}

/** Folded words of a text, grammar words KEPT, so a subject can be found as a phrase. */
function phraseWords(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(foldTerm);
}

/** How many times each subject appears in the text as the whole phrase she typed. */
export function phraseCounts(text: string, subjects: readonly string[]): number[] {
  const words = phraseWords(text);
  return subjects.map(s => {
    const phrase = phraseWords(s);
    if (!phrase.length) return 0;
    let n = 0;
    for (let i = 0; i + phrase.length <= words.length; i++) {
      let ok = true;
      for (let j = 0; j < phrase.length; j++) if (words[i + j] !== phrase[j]) { ok = false; break; }
      if (ok) n += 1;
    }
    return n;
  });
}

/** The subject the text names as a phrase clearly more than any other, or null. */
export function placeByText(text: string, subjects: readonly string[]): string | null {
  const counts = phraseCounts(text, subjects);
  const scored = subjects.map((s, i) => ({ s, n: counts[i] ?? 0 })).sort((a, b) => b.n - a.n);
  const [first, second] = scored;
  if (!first || first.n === 0) return null;
  if (second && first.n < PHRASE_LEAD * second.n) return null;
  return first.s;
}

/** The whole rule: the name first, the text only when the name says nothing. */
export function placeFile(fileName: string, text: string | null, subjects: readonly string[]): Placement {
  const byName = placeByName(fileName, subjects);
  if (byName) return { topic: byName, by: 'name' };
  const byText = text ? placeByText(text, subjects) : null;
  return byText ? { topic: byText, by: 'text' } : { topic: null, by: null };
}
