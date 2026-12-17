// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceLibraryModel — what the Voices view lists (doc 181 §13.3): the voices
 * made in the studio, filtered (all, the favorites, one language), searched,
 * and sorted (the newest first, by name, by language). Pure, so the order and
 * the counts are tested without a screen. Values only, no component.
 *
 * @module widgets/avatarStudio/voiceLibraryModel
 */
import { LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import { foldForSearch } from './catalogueModel';

export type VoiceFilter = 'all' | 'favorites' | LangCode;
export type VoiceSort = 'recent' | 'name' | 'lang';
/** The sort buttons, in the order they are shown; the first is the default. */
export const VOICE_SORTS: readonly VoiceSort[] = ['recent', 'name', 'lang'];

const LANG_ORDER = Object.keys(LANGUAGES) as LangCode[];
const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);

/** When a voice was made, in ms; a date that does not read sorts last, never first. */
export function madeAt(v: DesignedVoice): number {
  const ms = Date.parse(v.at);
  return Number.isFinite(ms) ? ms : -Infinity;
}

const langRank = (v: DesignedVoice): number => {
  const i = isUiLang(v.lang) ? LANG_ORDER.indexOf(v.lang) : -1;
  return i < 0 ? LANG_ORDER.length : i;
};

const matches = (v: DesignedVoice, q: string): boolean =>
  !q || foldForSearch(v.label).includes(q) || foldForSearch(v.instruct).includes(q);

const inFilter = (v: DesignedVoice, f: VoiceFilter): boolean =>
  f === 'all' || (f === 'favorites' ? v.favorite : v.lang === f);

/**
 * The filter tiles: « all » always, then « favorites » and each language when
 * they hold a voice before any search. A tile that vanished while the person
 * types would move the others under the pointer.
 */
export function voiceFilters(voices: readonly DesignedVoice[]): VoiceFilter[] {
  return [
    'all',
    ...(voices.some(v => v.favorite) ? (['favorites'] as const) : []),
    ...LANG_ORDER.filter(l => voices.some(v => v.lang === l)),
  ];
}

/** How many voices each tile holds under the search typed. */
export function voiceCounts(voices: readonly DesignedVoice[], query: string): Record<VoiceFilter, number> {
  const q = foldForSearch(query);
  const found = voices.filter(v => matches(v, q));
  const counts = { all: found.length, favorites: 0 } as Record<VoiceFilter, number>;
  for (const l of LANG_ORDER) counts[l] = 0;
  for (const v of found) {
    if (v.favorite) counts.favorites += 1;
    if (isUiLang(v.lang)) counts[v.lang] += 1;
  }
  return counts;
}

/** The voices shown: in the tile, matching the search, in the order asked. */
export function shownVoices(voices: readonly DesignedVoice[], filter: VoiceFilter, query: string, sort: VoiceSort): DesignedVoice[] {
  const q = foldForSearch(query);
  const out = voices.filter(v => inFilter(v, filter) && matches(v, q));
  const byRecent = (a: DesignedVoice, b: DesignedVoice) => madeAt(b) - madeAt(a);
  const byName = (a: DesignedVoice, b: DesignedVoice) => foldForSearch(a.label).localeCompare(foldForSearch(b.label));
  if (sort === 'recent') return out.sort((a, b) => byRecent(a, b) || byName(a, b));
  if (sort === 'name') return out.sort((a, b) => byName(a, b) || byRecent(a, b));
  return out.sort((a, b) => langRank(a) - langRank(b) || byRecent(a, b));
}
