// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeVoiceCommands — the sentences a cartridge says it understands by
 * voice (doc 149 §19), declared in its manifest as `voiceCommands`:
 *
 *   "voiceCommands": { "fr": ["montre la caféine", …], "en": [...], "es": [...] }
 *
 * Each sentence is written WITHOUT the assistant's name: the card that shows
 * them puts the name the person chose in front. Pure, shared by main and the
 * renderer.
 *
 * 🎭 Nothing declared is an empty list, never invented examples: a card that
 *    promised sentences the app cannot take would teach the person to fail.
 *
 * @module shared/plugins/cartridgeVoiceCommands
 */

/** At most this many sentences on a card: past it, it is a manual, not a reminder. */
export const VOICE_COMMANDS_MAX = 10;
const SENTENCE_MAX = 120;

/** The sentences in `lang`, else in English, else none. */
export function voiceCommandsFromManifest(manifest: unknown, lang: string): string[] {
  const vc = manifest && typeof manifest === 'object' ? (manifest as { voiceCommands?: unknown }).voiceCommands : undefined;
  if (!vc || typeof vc !== 'object') return [];
  const pick = (code: string): string[] => {
    const list = (vc as Record<string, unknown>)[code];
    if (!Array.isArray(list)) return [];
    return list
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim().slice(0, SENTENCE_MAX))
      .slice(0, VOICE_COMMANDS_MAX);
  };
  const own = pick(lang.slice(0, 2).toLowerCase());
  return own.length ? own : pick('en');
}

/** « Irina, montre la caféine »: the name the person chose, then the sentence. */
export function spokenWithName(name: string, sentence: string): string {
  return `${name}, ${sentence}`;
}
