// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeNameMatch — does the orb's transcription open with the assistant's name?
 * A tolerant reading, measured (doc 165 §12.5).
 *
 * The exact rule refused right wakes: Whisper small, which has no hotword on
 * the in-process engine, writes « Ilina » for « Irina », « Eléa » for « Hé Léa »,
 * « et » for « hé », and « Némozine » for « Mnémosyne » — the product's default
 * name was NEVER confirmed (0 of 104 clean sentences). Replayed on the same
 * transcripts, this rule confirms 102/104 for Irina and 93/104 for the default
 * name, and still 0 of the stage-2 false wakes over 9 h of French speech.
 *
 * The rule (`tools/bench-harness/wake-word-bench/fuzzy_eval.py` runs the same):
 * - letters and digits only, folded (lower case, no marks);
 * - an optional prefix first: the router's, plus « et » / « e », Whisper's « hé »;
 * - 1 up to as many tokens as the target has words, glued, against the name and
 *   its spelling, spaces removed: Levenshtein / target length ≤ 0.25. A one-word
 *   name is never glued to the next word (« Iris à » is not « Irina »);
 * - a prefix glued to the name (« eléa ») counts as prefix + name.
 *
 * 0.25 and not 0.34: at 0.34 a three-letter name accepts one edit, and « la »,
 * « le », « les » became « Léa » — 49 false wakes an hour.
 *
 * @module lib/wake/wakeNameMatch
 */
import { NAME_PREFIXES } from '../../../../shared/wake/wakeSettingsModel';

/** Edits allowed per letter of the target. */
export const WAKE_NAME_TOLERANCE = 0.25;

/** The router's prefixes, plus the ways Whisper writes « hé ». */
const PREFIXES = new Set([...NAME_PREFIXES.map(fold), 'et', 'e']);

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur.push(Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

const close = (cand: string, target: string): boolean =>
  cand.length > 0 && levenshtein(cand, target) / target.length <= WAKE_NAME_TOLERANCE;

/**
 * The words after the name when the transcription opens with it (or with a
 * near spelling of it), null otherwise. `rest` is cut from the ORIGINAL text,
 * so the request keeps its accents and punctuation.
 */
export function matchWakeName(text: string, name: string, spelling: string): { rest: string } | null {
  const toks = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map(m => ({ word: fold(m[0]), end: (m.index ?? 0) + m[0].length }));
  if (toks.length === 0) return null;
  const targets = [name, spelling]
    .map(w => w.trim())
    .filter(Boolean)
    .map(w => ({ glued: fold(w).replace(/[^\p{L}\p{N}]+/gu, ''), words: w.split(/[\s'-]+/).filter(Boolean).length }))
    .filter(t => t.glued.length > 0);
  const rest = (lastToken: number) => ({ rest: text.slice(toks[lastToken]?.end ?? text.length).replace(/^[\s,:;.!?…，：！。；、-]+/u, '').trim() });
  const starts = PREFIXES.has(toks[0]?.word ?? '') ? [0, 1] : [0];
  for (const st of starts) {
    for (const t of targets) {
      for (let n = 1; n <= t.words && st + n <= toks.length; n++) {
        const cand = toks.slice(st, st + n).map(x => x.word).join('');
        if (close(cand, t.glued)) return rest(st + n - 1);
        // A prefix glued to the name by the transcription: « eléa », « hélea ».
        if (st === 0) {
          for (const p of PREFIXES) {
            if (cand.length > p.length && cand.startsWith(p) && close(cand.slice(p.length), t.glued)) return rest(st + n - 1);
          }
        }
      }
    }
  }
  return null;
}
