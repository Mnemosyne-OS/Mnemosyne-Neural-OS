// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceLexicon.ts — the pronunciations the human taught, one implementation.
 *
 * Settings › Voice › Pronunciation lets a person write "OS → Ô Esse". The
 * window applied it to every voice it spoke, but the agent voice door
 * (`sdk.voice.speak`, the MCP tool, Hermes) runs in main and never saw it, so a
 * voice-over rendered for a video said "os" under a setting that said
 * otherwise (2026-09-24). The map now travels in the voice mirror and both
 * halves call THIS function — two copies of a replacement rule drift into two
 * voices that pronounce the same word differently.
 *
 * ⚠️ No imports: the renderer bundles this file too.
 *
 * @module models/voiceLexicon
 */

/** Bounds on a mirrored lexicon: a hand-edited file cannot make main build 10k regexes per render. */
export const LEXICON_MAX_ENTRIES = 500;
export const LEXICON_MAX_WORD = 80;
export const LEXICON_MAX_SAY = 200;

/** Keeps the entries it can use, drops the rest; `{}` when nothing is usable. */
export function sanitizeLexicon(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const [word, say] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= LEXICON_MAX_ENTRIES) break;
    if (typeof say !== 'string') continue;
    if (!word.trim() || !say.trim()) continue;
    if (word.length > LEXICON_MAX_WORD || say.length > LEXICON_MAX_SAY) continue;
    out[word] = say;
    n++;
  }
  return out;
}

/**
 * True when an entry is written in capitals only ("OS", "IA", "XTTS").
 *
 * Such an entry is an acronym and matches its own case: the real rule
 * "OS → O S" of the dev machine read « un os » as « un O S » when every entry
 * matched in any case (verification pass 2026-09-30). An entry with one
 * lowercase letter still matches in any case.
 */
export function isCapitalsEntry(word: string): boolean {
  return word !== word.toLowerCase() && word === word.toUpperCase();
}

/**
 * Replace each lexicon word (whole-word) with its spoken form: in any case,
 * except an entry in capitals only, which matches its own case.
 * Longest entry first: with "OS" and "Mnemosyne OS" both taught, insertion
 * order let "OS" rewrite the phrase before the longer rule could see it, so the
 * more specific pronunciation never applied.
 */
export function applyLexiconMap(text: string, lex: Record<string, string>): string {
  let out = text;
  const entries = Object.entries(lex).sort((a, b) => b[0].length - a[0].length);
  for (const [word, say] of entries) {
    if (!word.trim() || !say.trim()) continue;
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // A function replacer: a spoken form holding `$&` or `$1` is text, not a pattern.
    out = out.replace(new RegExp(`\\b${esc}\\b`, isCapitalsEntry(word) ? 'g' : 'gi'), () => say);
  }
  return out;
}
