// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * endOfSentence.ts — how long the orb waits in silence before a sentence is
 * over, read from the words heard so far (doc 31 §12.6).
 *
 * The orb used to wait 2 s after every sentence, the room someone needs to
 * think in the middle of one. A sentence the live transcription has already
 * closed (« … de la pluie ? ») does not need that room. What it needs is the
 * time to hear whether the person goes on: shorter after a question mark or an
 * exclamation, a little shorter after a full stop, which Whisper also writes at
 * pauses that are not the end of anything.
 *
 * ⚠️ An ending is what the TRANSCRIPTION wrote, not what the person meant. A
 * trailing « … » reads as a thought still going, and so does a sentence with no
 * mark at all: both keep the full 2 s.
 */

/** No ending heard (or a trailing « … »): the room to think mid-sentence. */
export const OPEN_SILENCE_MS = 2000;
/** A full stop: Whisper also writes one at a mid-thought pause, so only a little shorter. */
export const STATEMENT_SILENCE_MS = 1400;
/** A question mark or an exclamation: the sentence is over as far as anyone can hear. */
export const CLOSED_SILENCE_MS = 900;

/** The last mark of the words heard so far. */
export type SentenceEnding = 'question' | 'exclamation' | 'statement' | 'open';

/**
 * The ending of a live transcription.
 *
 * @param text - The cleaned partial (what the orb shows)
 * @returns `open` for no mark, a comma, or a trailing ellipsis
 */
export function sentenceEnding(text: string): SentenceEnding {
  // A closing quote or bracket after the mark does not hide it.
  const t = text.trim().replace(/["'»”’)\]]+$/u, '').trimEnd();
  if (!t || /(\.\.\.|…)$/u.test(t)) return 'open';
  const last = t.slice(-1);
  if (last === '?' || last === '？') return 'question';
  if (last === '!' || last === '！') return 'exclamation';
  if (last === '.' || last === '。') return 'statement';
  return 'open';
}

/**
 * The silence that ends a sentence with this ending.
 *
 * @param ending - See sentenceEnding
 * @returns Milliseconds of silence before the orb stops listening
 */
export function silenceBudgetMs(ending: SentenceEnding): number {
  switch (ending) {
    case 'question':
    case 'exclamation': return CLOSED_SILENCE_MS;
    case 'statement': return STATEMENT_SILENCE_MS;
    case 'open': return OPEN_SILENCE_MS;
  }
}

/**
 * Lowercased letters and digits, words kept apart by single spaces: what a
 * comma, a question mark or a capital cannot change.
 *
 * @param text - Any transcription
 */
export function foldLetters(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
