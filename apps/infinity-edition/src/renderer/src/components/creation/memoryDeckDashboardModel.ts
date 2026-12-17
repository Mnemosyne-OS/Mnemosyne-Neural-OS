// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * memoryDeckDashboardModel — the dashboard's settings outside the component
 * (a component file that exports values breaks Fast Refresh): the default, the
 * settings kept from the last deck, and whether they can make a deck yet.
 *
 * @module components/creation/memoryDeckDashboardModel
 */
import {
  DECK_ALLURES, DECK_LEVELS, DECK_MODULES, DECK_MOTIONS, DECK_SPLITS, SUMMARY_MAX_CALLS,
  periodSlices, summaryCalls,
  type DeckModule, type DeckSettings,
} from '../../../../shared/creation/creationDeckSettings';

/** The default deck: real passages (Tony 02/12: the counts alone bored him), the whole period, the app's theme. */
export const DEFAULT_DECK_SETTINGS: DeckSettings = {
  level: 'passages', split: 'whole', look: { palette: 'host', allure: 'soft' }, motion: 'full', modules: [], summaryModel: null, mascot: null,
};

export const SAVED_KEY = 'mnemo.creation.deckSettings';

/** The settings of the last deck, or the default; a value this screen no longer knows takes its default. */
export function readSavedSettings(): DeckSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as Partial<DeckSettings> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_DECK_SETTINGS;
    const d = DEFAULT_DECK_SETTINGS;
    const pick = <V extends string>(v: unknown, list: readonly V[], dflt: V): V => (list.includes(v as V) ? (v as V) : dflt);
    return {
      level: pick(raw.level, DECK_LEVELS, d.level),
      split: pick(raw.split, DECK_SPLITS, d.split),
      look: {
        palette: raw.look?.palette === 'plan' ? 'plan' : 'host',
        allure: pick(raw.look?.allure, DECK_ALLURES, d.look.allure),
      },
      motion: pick(raw.motion, DECK_MOTIONS, d.motion),
      modules: Array.isArray(raw.modules) ? raw.modules.filter((m): m is DeckModule => (DECK_MODULES as readonly unknown[]).includes(m)) : [],
      summaryModel: typeof raw.summaryModel === 'string' ? raw.summaryModel : null,
      mascot: typeof raw.mascot === 'string' ? raw.mascot : null,
    };
  } catch (err) {
    console.warn('[CREATION] saved deck settings unreadable, the default is used:', err);
    return DEFAULT_DECK_SETTINGS;
  }
}

/** Keeps the settings for the next deck. */
export function saveSettings(s: DeckSettings): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(s));
  } catch (err) {
    console.warn('[CREATION] deck settings not kept:', err);
  }
}

/** How many summaries the settings ask, or null when the period cannot be cut. */
export function summariesAsked(s: DeckSettings, vaults: number, period: { from: string; to: string }, lang: string): number | null {
  try {
    return summaryCalls(vaults, periodSlices(period.from, period.to, s.split, lang).length);
  } catch (err) {
    console.warn('[CREATION] period not cut:', err);
    return null;
  }
}

/** True when the settings cannot make a deck yet: a summary without a model, or past the most summaries. */
export function dashboardBlocks(s: DeckSettings, vaults: number, period: { from: string; to: string }, lang: string): boolean {
  if (s.level !== 'summary') return false;
  if (!s.summaryModel) return true;
  const n = summariesAsked(s, vaults, period, lang);
  return n === null || n > SUMMARY_MAX_CALLS;
}
