// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbText — how the orb's fast path reads a sentence (doc 149 §19): one fold
 * and one word split, shared by the planner's scope (main), the recipe book
 * (main) and the orb's route (renderer). Three copies had already begun to
 * differ (one split on a-z, one on every letter).
 *
 * ⚠️ Import-free: the renderer reads it too.
 *
 * @module shared/orb/orbText
 */

/**
 * Lowercase, accents off, and the two Latin ligatures spelled out: NFD leaves
 * « œ » and « æ » whole (they are letters, not a letter and an accent), so
 * « cœur » folded to « c ur » and lost its word.
 */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
}

/** The words of a sentence, folded; punctuation and spaces are cuts. Any script's letters stay. */
export function words(s: string): string[] {
  return fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
