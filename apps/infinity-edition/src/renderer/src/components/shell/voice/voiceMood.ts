// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceMood — a tiny, dependency-free mood detector for the voice orb's face.
 *
 * NOT real NLP: a fast keyword/emoji pass over a line of conversation that picks
 * a coarse MOOD, so Mnemosyne's face can react — grin/laugh when the exchange is
 * upbeat, look concerned on a negative/negating turn, drift neutrally otherwise.
 * Multilingual across the app's locales (FR / EN / ES).
 *
 * This is deliberately the single plug point for the future "the LLM tells us the
 * sentiment" idea: swap detectMood(text) for a mood the model returns (e.g. a
 * `mood` field on the reply) and the entire face pipeline downstream is unchanged.
 */
export type OrbMood = 'neutral' | 'happy' | 'negative';

// Laughter / clearly playful — the orb grins with you.
const LAUGH = /ha+ha+|hi+hi+|h[ée]h[ée]|\blol\b|\bm+dr+\b|\bptdr\b|\brofl\b|😂|🤣|😄|😁|😆/i;

// Positive feeling.
const POSITIVE = /\b(?:oui|ouais|super|g[ée]nial|parfait|merci|excellent|magnifique|formidable|top|cool|bravo|adore|content|heureux|ravi|yes|yeah|great|awesome|perfect|love|happy|glad|nice|wonderful|s[íi]|genial|gracias|perfecto|encanta|feliz)\b/i;

// Negation / negative feeling — the orb looks concerned.
const NEGATIVE = /\b(?:non|nan|jamais|rien|aucun|malheureusement|dommage|triste|nul|horrible|d[ée]teste|d[ée][çc]u|probl[èe]me|erreur|[ée]chec|no|not|never|nothing|hate|sad|terrible|awful|wrong|fail|error|nunca|nada|odio|mal|problema)\b/i;

/**
 * Coarse mood for a line of conversation. Laughter wins outright; otherwise the
 * balance of positive vs negative cues decides (a line with both stays neutral,
 * so a hedged "non mais c'est cool" doesn't read as a frown).
 */
export function detectMood(text: string | undefined): OrbMood {
  if (!text) return 'neutral';
  if (LAUGH.test(text)) return 'happy';
  const neg = NEGATIVE.test(text);
  const pos = POSITIVE.test(text);
  if (pos && !neg) return 'happy';
  if (neg && !pos) return 'negative';
  return 'neutral';
}
