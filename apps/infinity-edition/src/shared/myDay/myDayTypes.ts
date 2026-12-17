// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * myDayTypes — the shapes the My Day screen keeps on disk (doc 282 §4, §7,
 * §8), shared by main (which writes them) and the renderer (which reads
 * them). Pure: no import, no I/O.
 *
 * @module shared/myDay/myDayTypes
 */

/** The closed catalogue of module types (doc 282 §4.2). */
export type ModuleType =
  | 'briefing' | 'feed' | 'headlines' | 'hf' | 'newsletter' | 'models'
  | 'retain' | 'films' | 'appCard' | 'favorites';

export const MODULE_TYPES: readonly ModuleType[] = [
  'briefing', 'headlines', 'retain', 'hf', 'feed', 'newsletter', 'models', 'films', 'appCard', 'favorites',
];

/** Types that may appear more than once (one per author, per feed, per sender, per app). */
export const REPEATABLE: readonly ModuleType[] = ['feed', 'hf', 'newsletter', 'appCard'];

export interface ModuleConfig {
  /** feed / hf: the feed store's source id. */
  sourceId?: string;
  /** hf: the author, as typed (shown in the title). */
  author?: string;
  /** newsletter: the sender's address. */
  from?: string;
  /** appCard: the cockpit module id the card comes from. */
  appSource?: string;
}

export interface MyDayModule {
  id: string;
  type: ModuleType;
  /** One grid column, or the whole row. */
  width: 'one' | 'full';
  hidden: boolean;
  /** Counted by the dock badge (doc 282 §9) until the topics give verdicts. */
  important: boolean;
  config: ModuleConfig;
}

export interface MyDaySettings {
  /** ★ goes to this vault (doc 282 §8.2); null = asked at the first ★. */
  favVaultId: string | null;
  favVaultName: string | null;
  /** « Mes sujets » (doc 282 §6.2), in the person's words. */
  subjects: string[];
  /** ISO: the last time the screen was opened (« new since your visit »). */
  lastVisitAt: string | null;
}

/** One element of the watch, as the ♡ and ★ gestures keep it (doc 282 §8). */
export interface KeptItem {
  /** `<sourceId>|<itemId>`, stable across days. */
  key: string;
  title: string;
  link?: string;
  /** What the person calls the source. */
  source: string;
  published?: string;
  excerpt?: string;
  /** The topic and the exact quote, when a verdict touched one. */
  topic?: string;
  quote?: string;
  /** ISO: when the gesture was made. */
  at: string;
}

export interface FavoriteItem extends KeptItem {
  /** The vault the chronicle was filed into, and the file name it was filed as. */
  vaultId: string;
  fileName: string;
}

/** One line of a frozen module. `verdict`, `topic` and `quote` restore the sorting of that day. */
export interface FrozenLine {
  text: string;
  link?: string;
  key?: string;
  note?: string;
  verdict?: 'touche' | 'aucun' | 'unverified';
  topic?: string;
  quote?: string;
}

/** One module as the screen showed it that day (doc 282 §7.1). */
export interface FrozenModule {
  id: string;
  type: ModuleType;
  title: string;
  /** Plain lines, as rendered. */
  lines: FrozenLine[];
}

export interface FrozenDay {
  day: string;
  /** ISO: the last write. */
  writtenAt: string;
  modules: FrozenModule[];
  /** Modules cut because the day reached its size ceiling. */
  cut?: string[];
}

export const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Everything the screen keeps in `state.json` (doc 282 §4.1, §8). */
export interface MyDayState {
  modules: MyDayModule[];
  settings: MyDaySettings;
  likes: KeptItem[];
  favorites: FavoriteItem[];
}
