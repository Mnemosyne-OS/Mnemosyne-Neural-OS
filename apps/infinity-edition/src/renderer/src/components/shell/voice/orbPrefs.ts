// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPrefs — what the orb reads when it answers: the manual, and which vaults.
 * Settings › Voice › Orb (doc 182 §11.8, asked by Tony on 27/10: « ça me
 * fatigue qu'elle me rappelle la doc »).
 *
 * Read by `voiceRetrievalFields`, the ONE place that builds the memory half of
 * a spoken request: the turn, the silence's prefetch and the early answer all
 * go through it, so they keep asking the same search.
 *
 * Kept in localStorage like the orb's other choices; an unreadable store reads
 * as the default (the manual always, every vault), which is how the orb
 * behaved before these settings existed.
 *
 * @module components/shell/voice/orbPrefs
 */
import { words } from '../../../../../shared/orb/orbText';
import { MANUAL_MODES } from '../../../../../shared/harness/harnessPrefsMirror';

/**
 * `always`: every spoken turn reads the manual. `asked`: only a sentence that asks about the product.
 * `off`: never (doc 207, Settings › Harness).
 */
export type OrbManualMode = 'always' | 'asked' | 'off';
/** main's own list (harnessPrefsMirror): what the orb reads and what an agent may set stay one list. */
export const ORB_MANUAL_MODES: readonly OrbManualMode[] = MANUAL_MODES;

const MANUAL_KEY = 'mnemo:orb_manual_mode';
const VAULTS_KEY = 'mnemo:orb_vaults';
/** Said to this window when a choice changes; the pinned orb hears a `storage` event. */
export const ORB_PREFS_EVENT = 'mnemo:orb-prefs';

function store(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

export function readOrbManualMode(): OrbManualMode {
  try {
    const v = store()?.getItem(MANUAL_KEY);
    return v === 'asked' || v === 'off' ? v : 'always';
  } catch (err) {
    console.warn('[orb] the manual setting could not be read, the manual is read:', err);
    return 'always';
  }
}

/** The vaults the orb searches; `[]` = every vault that answers (the default). */
export function readOrbVaults(): string[] {
  try {
    const raw = store()?.getItem(VAULTS_KEY);
    if (!raw) return [];
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch (err) {
    console.warn('[orb] the vault setting could not be read, every vault is searched:', err);
    return [];
  }
}

function write(key: string, value: string | null): boolean {
  try {
    const st = store();
    if (!st) return false;
    if (value === null) st.removeItem(key); else st.setItem(key, value);
  } catch (err) {
    console.warn(`[orb] the setting ${key} could not be saved:`, err);
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ORB_PREFS_EVENT));
  return true;
}

export function writeOrbManualMode(mode: OrbManualMode): boolean {
  return write(MANUAL_KEY, mode === 'always' ? null : mode);
}

export function writeOrbVaults(ids: readonly string[]): boolean {
  return write(VAULTS_KEY, ids.length ? JSON.stringify([...ids]) : null);
}

type Lang = 'fr' | 'en' | 'es';
/** Words that name the product's help, alone. */
const HELP_WORDS: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(['manuel', 'doc', 'docs', 'documentation', 'notice', 'reglage', 'reglages', 'parametre', 'parametres', 'configurer', 'tutoriel', 'tuto']),
  en: new Set(['manual', 'doc', 'docs', 'documentation', 'setting', 'settings', 'configure', 'tutorial']),
  es: new Set(['manual', 'documentacion', 'ajuste', 'ajustes', 'configurar', 'configuracion', 'tutorial']),
};
/** Word sequences that ask how the product works (folded). */
const HELP_PHRASES: Record<Lang, readonly string[]> = {
  fr: ['comment je', 'comment on', 'comment faire', 'comment ca marche', 'comment fonctionne', 'a quoi sert', 'ou est', 'ou se', 'ou sont', 'mode d emploi'],
  en: ['how do i', 'how do you', 'how does', 'how to', 'what is it for', 'where is', 'where are'],
  es: ['como hago', 'como se', 'como funciona', 'para que sirve', 'donde esta', 'donde estan'],
};

/**
 * True when the sentence asks about the product: a help word (« manuel »,
 * « réglages ») or a how-to (« comment je », « à quoi sert »). Declared lists,
 * not a model: a sentence about the person's life never pulls the manual in.
 * A language with no list answers true (the manual stays as it was).
 */
export function asksTheManual(text: string, lang: string | undefined): boolean {
  const base = (lang ?? '').toLowerCase().split(/[-_]/)[0];
  const l = base === 'fr' || base === 'en' || base === 'es' ? base : null;
  if (!l) return true;
  const said = words(text);
  if (said.some(w => HELP_WORDS[l].has(w))) return true;
  const joined = ` ${said.join(' ')} `;
  return HELP_PHRASES[l].some(p => joined.includes(` ${p} `));
}

/**
 * The manual's locale for this spoken turn, or undefined to leave it out.
 * `always` keeps the behaviour of doc 159 B1; `asked` reads it only when the
 * sentence asks about the product.
 */
export function orbManualLocale(text: string, lang: string): string | undefined {
  const mode = readOrbManualMode();
  if (mode === 'off') return undefined;
  if (mode === 'always') return lang;
  return asksTheManual(text, lang) ? lang : undefined;
}
