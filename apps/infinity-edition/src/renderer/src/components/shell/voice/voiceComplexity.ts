// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceComplexity — decide whether a spoken question is "chitchat" (a short
 * spoken answer) or "reasoning/creation" (a developed one). The route only sets
 * how much the answer develops (buildSystemPrompt); the model is always the
 * global one. It also chose a small local model, without memory, while the
 * « short replies in local » switch existed (removed on 2026-10-22).
 *
 * Pure heuristic, zero added latency (no model round-trip): a length threshold
 * plus a multilingual (FR/EN/ES) list of reasoning/creation keywords. Covers the
 * common cases ("ça va ?" → local; "réfléchis et propose des alternatives" →
 * cloud) without a classifier. The threshold/list are intentionally simple so
 * they can later be made configurable in Voice settings.
 */

export type VoiceRoute = 'local' | 'cloud';

/** A long spoken question almost always wants a real, developed answer. */
export const VOICE_WORD_THRESHOLD = 15;

// Strong signals that the user wants the model to THINK or CREATE, not just chat.
// Accent-free + lowercase — matched against a diacritics-stripped transcript, so
// "réfléchis" is stored here as "reflechis". Whole-word matching only.
const REASONING_WORDS = new Set<string>([
  // ── French ──
  'reflechis', 'reflechir', 'analyse', 'analyser', 'compare', 'comparer',
  'redige', 'rediger', 'ecris', 'ecrire', 'raconte', 'raconter', 'invente', 'inventer',
  'propose', 'proposer', 'suggere', 'suggerer', 'genere', 'generer',
  'alternative', 'alternatives', 'strategie', 'explique', 'expliquer', 'pourquoi',
  'resume', 'resumer', 'developpe', 'developper', 'imagine', 'concois', 'concevoir',
  'planifie', 'evalue', 'critique', 'argumente', 'demontre', 'traduis', 'raisonne', 'optimise',
  // ── English ──
  'think', 'analyze', 'analyse', 'compare', 'write', 'draft', 'tell', 'story',
  'alternative', 'alternatives', 'strategy', 'explain', 'why', 'summarize', 'summarise',
  'develop', 'design', 'brainstorm', 'outline', 'reason', 'translate', 'evaluate',
  'optimize', 'suggest', 'imagine', 'generate', 'propose',
  // ── Spanish ──
  'piensa', 'reflexiona', 'analiza', 'compara', 'redacta', 'escribe', 'cuenta',
  'estrategia', 'explica', 'resume', 'desarrolla', 'disena', 'evalua', 'traduce',
  'razona', 'imagina', 'propon', 'sugiere', 'genera',
  // ── Cross-language (code/programming) ──
  'code', 'coder', 'programme', 'programmer', 'program',
]);

/** Strip diacritics and lowercase, so accented words match the accent-free list. */
function deburr(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Classify a transcript → how much effort it asks for. Bias is short-first:
 * only a long utterance OR an explicit reasoning/creation keyword gives 'cloud'
 * (a developed answer); the names are the ones the old local/cloud split used.
 */
export function classifyVoiceRoute(text: string): VoiceRoute {
  const norm = deburr(text);
  const words = norm.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length >= VOICE_WORD_THRESHOLD) return 'cloud';
  for (const w of words) if (REASONING_WORDS.has(w)) return 'cloud';
  return 'local';
}

/** Below this many words, a spoken sentence is searched together with the one before it. */
export const FOLLOW_UP_WORD_THRESHOLD = 10;

/**
 * The text memory is searched with, for one spoken turn.
 *
 * Speech arrives in fragments: « c'est en cours, c'est en train de faire… »
 * carries no topic of its own, and searched alone it matched images by their
 * file names (field 2026-10-04 17:56, 5 of 8 sources). A short sentence is
 * therefore searched with the human's PREVIOUS sentence in front of it.
 *
 * Two rules hold the shape:
 * - only the person's own words are added, never the assistant's reply — the
 *   chat already recopied its own past answers once retrieval read them;
 * - the current sentence is always kept whole: context is ADDED to the human's
 *   words, never put in their place (doc 84 §12).
 *
 * `previousUser` is the person's sentence before this one, or undefined.
 */
export function voiceRagQuery(text: string, previousUser?: string): string {
  // Counted between spaces, as a person would: « c'est » is ONE word here.
  // The letter-run count above splits it in two, and the field sentence
  // « C'est en cours, c'est en train de faire » (8 words) read as 10.
  const words = text.trim().split(/\s+/).filter(Boolean);
  const before = previousUser?.trim();
  if (!before || words.length >= FOLLOW_UP_WORD_THRESHOLD) return text;
  return `${before}\n${text}`;
}
