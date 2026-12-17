// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webTriggers.ts — the user's own web-search trigger words.
 *
 * The built-in keyword layers of Auto mode are a language list: they cover the three
 * shell locales (EN/FR/ES) and nothing else. Rather than asking every other user to
 * wait for us to ship their language, this lets them write it themselves — "morgen",
 * "Wetter", "株価", "الطقس" — and get the instant keyword layer in their own words.
 *
 * It doubles as a personal-domain hook: someone tracking a ticker, a competitor or a
 * flight number can force those questions onto the live web whatever the model thinks.
 *
 * Matching is deliberately forgiving (case, accents) and deliberately not fuzzy: a
 * trigger the user wrote must fire predictably, and must not fire on a word that
 * merely contains it.
 *
 * @module chat/webTriggers
 */

/** Lowercases and strips diacritics so "Wetter"/"wetter" and "météo"/"meteo" match. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** True when the trigger is pure latin/digits, and so has meaningful word boundaries. */
function hasWordBoundaries(trigger: string): boolean {
  return /^[a-z0-9][a-z0-9\s'-]*$/.test(trigger);
}

/**
 * Parses the settings textarea into a clean trigger list.
 *
 * Accepts one per line, commas, or both — users will do either, and neither should be
 * wrong. Blanks are dropped, duplicates collapsed, order preserved.
 *
 * @param raw - Whatever is in the textarea
 * @returns Trimmed, de-duplicated triggers
 */
export function parseTriggerList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of String(raw ?? '').split(/[\n,;]+/)) {
    const t = piece.trim();
    if (!t) continue;
    const key = normalize(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/**
 * Finds the first trigger present in the text.
 *
 * Latin triggers match on word boundaries, so "prix" fires on "le prix du blé" but not
 * inside "prixe". Non-latin scripts (CJK, Arabic, Thai…) have no word boundaries to
 * speak of, so those match as substrings — the only rule that works there.
 *
 * @param text - The user's message
 * @param triggers - The user's configured trigger list
 * @returns The trigger that matched, as the user wrote it, or null
 */
export function matchFirstTrigger(text: string, triggers: string[]): string | null {
  const haystack = normalize(text);
  if (!haystack) return null;
  for (const trigger of triggers) {
    const needle = normalize(trigger);
    if (!needle) continue;
    if (hasWordBoundaries(needle)) {
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack)) return trigger;
    } else if (haystack.includes(needle)) {
      return trigger;
    }
  }
  return null;
}
