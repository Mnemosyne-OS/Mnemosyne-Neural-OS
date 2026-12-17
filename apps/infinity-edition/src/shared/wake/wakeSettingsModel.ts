// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * wakeSettingsModel — the wake word's switch and its spelling, shared by main
 * and renderer (doc 165).
 *
 * ⚠️ THIS FILE MUST STAY IMPORT-FREE. The renderer bundles it (the Settings
 * page and the voice router read it), exactly like gesture/gestureSettingsModel.ts.
 * The file reading lives next door in wakeSettings.ts.
 *
 * @module wake/wakeSettingsModel
 */

export interface WakeSettings {
  /**
   * The switch. When false the wake listener never opens the microphone.
   *
   * 🚨 Only a real boolean counts: this field decides whether a microphone stays
   * open all day, and `!!o.enabled` would let `"no"` open it.
   */
  enabled: boolean;
  /**
   * How the assistant's name sounds, written with words the engine knows, for a
   * name its vocabulary lacks (« Mnemosyne » → « némo zine », doc 165 §12).
   * '' = the name is said as it is written.
   */
  spokenAs: string;
}

/** A spelling is a few words, never a sentence. */
export const SPOKEN_AS_MAX = 60;

/** A fresh machine: off, the name said as written. */
export const DEFAULT_WAKE_SETTINGS: WakeSettings = { enabled: false, spokenAs: '' };

/**
 * What may be said before the name, shared by the engine's grammar and the
 * voice router's trigger (`voiceCommands.ts`). One list: a person who says
 * « hé Irina » must wake the engine the router then hears (doc 165 §4).
 */
export const NAME_PREFIXES: readonly string[] = ['hé', 'he', 'eh', 'hey', 'ok', 'okay', 'oye', 'dis', 'alors'];

/** Letters, spaces, apostrophes and hyphens — the same rule as the router's name. */
const SPELLING_RE = /^[\p{L}' -]+$/u;

/** A spelling, folded to the engine's lower case, or '' when it is not one. */
export function normaliseSpokenAs(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim().replace(/\s+/g, ' ').toLowerCase();
  if (s.length === 0 || s.length > SPOKEN_AS_MAX || !SPELLING_RE.test(s)) return '';
  return s;
}

/** Rebuilds the settings field by field from anything read or sent; never trusts the shape. */
export function normaliseWakeSettings(raw: unknown): WakeSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_WAKE_SETTINGS };
  const o = raw as Record<string, unknown>;
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_WAKE_SETTINGS.enabled,
    spokenAs: normaliseSpokenAs(o.spokenAs),
  };
}

/**
 * Spellings the app knows for names its French model lacks (doc 165 §12.2):
 * the product's default name is not in the vocabulary, and a wake word that
 * does not work with the default name is a feature nobody can try. Measured:
 * « némo zine » wakes 104 clean sentences of 104 said « Mnémosyne ».
 */
const BUILT_IN_SPELLINGS: Readonly<Record<string, string>> = { mnemosyne: 'némo zine' };

/** The spelling in force: the person's own, else the app's for a name it knows, else ''. */
export function effectiveSpelling(name: string, spokenAs: string): string {
  const own = normaliseSpokenAs(spokenAs);
  if (own) return own;
  const folded = name.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return BUILT_IN_SPELLINGS[folded] ?? '';
}

/**
 * The phrases the engine listens for, each as its words: the name as written,
 * and the spelling in force when there is one (`effectiveSpelling`). The engine drops a phrase with a word
 * its vocabulary lacks and says which word (`missing`), so both are offered.
 *
 * Empty when the name is not a name (same shape rule as the router): the
 * engine then has nothing to listen for, and the page says so.
 */
export function wakePhrases(name: string, spokenAs: string): string[][] {
  const out: string[][] = [];
  const written = normaliseSpokenAs(name);
  if (written && written.length >= 2) out.push(written.split(' '));
  const spelled = effectiveSpelling(name, spokenAs);
  if (spelled && spelled !== written) out.push(spelled.split(' '));
  return out;
}
