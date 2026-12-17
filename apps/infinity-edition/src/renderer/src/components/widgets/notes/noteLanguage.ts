// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteLanguage — which language a note is WRITTEN in, from its text alone.
 *
 * Two tiers. Script settles the unambiguous cases outright (Cyrillic → ru,
 * Han → zh, kana → ja). Latin languages are scored on distinctive stopwords —
 * and when no language wins clearly, the answer is NULL, never a guess: the
 * caller then keeps the configured voice, which is the honest fallback.
 *
 * Pure module, no React — testable without a DOM.
 */

/** Languages the speaking engines can actually name (see localTtsEngines). */
export type DetectedLanguage = 'fr' | 'en' | 'es' | 'de' | 'pt' | 'ru' | 'zh' | 'ja';

const STOPWORDS: Record<'fr' | 'en' | 'es' | 'de' | 'pt', ReadonlySet<string>> = {
  fr: new Set(['le', 'la', 'les', 'des', 'une', 'est', 'dans', 'pas', 'qui', 'sur', 'avec', 'pour', 'mais', 'cette', 'nous', 'vous', 'aux', 'du', 'être', 'ce', 'au', 'ne', 'je']),
  en: new Set(['the', 'of', 'and', 'to', 'is', 'that', 'it', 'for', 'with', 'was', 'are', 'this', 'have', 'from', 'not', 'but', 'be', 'on', 'at', 'by', 'we', 'you']),
  es: new Set(['el', 'los', 'las', 'una', 'es', 'que', 'por', 'con', 'para', 'del', 'se', 'no', 'más', 'como', 'pero', 'sus', 'esta', 'ha', 'ser', 'lo', 'muy']),
  de: new Set(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'mit', 'für', 'auf', 'den', 'von', 'zu', 'sich', 'auch', 'dem', 'werden', 'wird', 'bei']),
  pt: new Set(['os', 'as', 'uma', 'em', 'não', 'com', 'para', 'do', 'da', 'mais', 'como', 'mas', 'se', 'um', 'dos', 'ao', 'pelo', 'são', 'foi', 'você']),
};

/** Minimum stopword hits before any Latin verdict is allowed. */
const MIN_HITS = 4;
/** The winner must beat the runner-up by this factor, or the answer is null. */
const CLEAR_MARGIN = 1.4;

/**
 * The language the text is written in, or null when nothing wins clearly.
 * Only the head of the text is read — a note's language does not change at
 * character 2000.
 */
export function detectNoteLanguage(text: string): DetectedLanguage | null {
  const head = text.slice(0, 2000);
  if (!head.trim()) return null;

  // Script is unambiguous — no scoring needed.
  const cyrillic = (head.match(/[Ѐ-ӿ]/g) ?? []).length;
  const han = (head.match(/[一-鿿]/g) ?? []).length;
  const kana = (head.match(/[぀-ヿ]/g) ?? []).length;
  const scriptTotal = cyrillic + han + kana;
  if (scriptTotal > 20) {
    if (kana > han * 0.1 && kana > cyrillic) return 'ja'; // Japanese uses kana + Han
    if (han >= cyrillic) return 'zh';
    return 'ru';
  }

  const words = head.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length === 0) return null;
  const scores = new Map<DetectedLanguage, number>();
  for (const word of words) {
    for (const lang of Object.keys(STOPWORDS) as Array<keyof typeof STOPWORDS>) {
      if (STOPWORDS[lang].has(word)) scores.set(lang, (scores.get(lang) ?? 0) + 1);
    }
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const best = ranked[0];
  if (!best || best[1] < MIN_HITS) return null;
  const second = ranked[1]?.[1] ?? 0;
  if (second > 0 && best[1] < second * CLEAR_MARGIN) return null;
  return best[0];
}
