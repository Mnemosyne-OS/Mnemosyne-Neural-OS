// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * topics — the person's answer to « c'était quoi, les cours ? » becomes labels
 * (doc 164 §5): « droit constitutionnel et stats » → [droit constitutionnel,
 * stats]. The labels decide where each file goes, so they are what she SAID,
 * never what a model guessed.
 *
 * The split is deliberately plain: commas, semicolons, line breaks, slashes,
 * « + » and « & », and the word « and » of the seven languages the app speaks.
 * It will sometimes cut a subject that holds « et » (« droit et culture »):
 * the labels are shown as chips under the field, and a phrase between quotes
 * stays whole. ⚖️ The chips she reads ARE the commit (propose/commit, doc 108).
 *
 * @module lib/scenarios/topics
 */

export const MAX_TOPICS = 8;
export const MAX_TOPIC_CHARS = 60;

/** « and » in fr, en, es, pt, de, ru, and the Chinese 和 / 与 / 及. */
const AND_WORDS = /\s+(?:et|and|y|e|und|и)\s+|\s*(?:和|与|及)\s*/giu;
const PUNCTUATION = /[,;\n\r/+&、，；]+/gu;
const QUOTED = /[«"“]([^»"”]+)[»"”]/gu;

/** Folding used to compare two labels: case, accents and spacing never make two subjects. */
export function foldTopic(topic: string): string {
  return topic.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}

function clean(part: string): string {
  return part.replace(/\s+/g, ' ').replace(/^[\s.:!?\-–]+|[\s.:!?\-–]+$/gu, '').trim().slice(0, MAX_TOPIC_CHARS);
}

/**
 * The labels of an answer, in the order she wrote them, deduplicated by
 * folding (the first spelling wins), at most `MAX_TOPICS`.
 */
export function parseTopics(raw: string): string[] {
  const text = String(raw ?? '');
  const quoted: string[] = [];
  // A quoted phrase is set aside behind a marker first, so the split never
  // reaches inside it, and put back where she wrote it.
  const rest = text.replace(QUOTED, (_m, inner: string) => {
    quoted.push(inner);
    return `,\u0001${quoted.length - 1}\u0001,`;
  });
  const parts = rest.replace(AND_WORDS, ',').split(PUNCTUATION);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const marker = /^\s*\u0001(\d+)\u0001\s*$/.exec(part);
    const topic = clean(marker ? quoted[Number(marker[1])] ?? '' : part);
    const key = foldTopic(topic);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(topic);
    if (out.length >= MAX_TOPICS) break;
  }
  return out;
}
