// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * storeFilters — the Apps tab's filter pills and the one rule that applies them.
 *
 * Pure, so the grid and the status pills' counts answer with the same function
 * (a pill counts the cards it WOULD show). Extracted from MnemohubWidget.
 *
 * @module mnemohub/storeFilters
 */
import { APP_TAB_CATEGORIES, appCategories, localizedDescription, type AppItem } from './appCatalog';
import { isOfficial } from './offCatalog';
import { BUILTIN_CATEGORY } from './builtinStore';

// Filter pill descriptors: the VALUE stays English (it is matched against
// app.category / app.type), only the label is translated. Memory is not a
// pill here: Memory Packs have their own tab (doc 135).
export const CATEGORY_FILTERS = ['All', ...APP_TAB_CATEGORIES] as const;
/** What the category rail lists: the store categories, with the OS's own
 *  windows (« Built-in », see builtinStore) right after « All ». */
export const RAIL_CATEGORIES: readonly string[] = ['All', BUILTIN_CATEGORY, ...APP_TAB_CATEGORIES];
export const TYPE_FILTERS = [
  { id: 'All', labelKey: 'hub.target.allTargets' },
  { id: 'widget', labelKey: 'hub.target.widgets' },
  { id: 'standalone', labelKey: 'hub.target.standalone' },
] as const;
// Install state — answers "what do I already have?" without leaving the store grid.
// « Not installed » was dropped (2026-12-04): « All » already shows them.
export const STATUS_FILTERS = [
  { id: 'All', labelKey: 'hub.filter.all' },
  { id: 'installed', labelKey: 'hub.filter.installed' },
] as const;

export interface StoreFilters {
  /** The one "official" switch: the signed catalog vouches for it, or not. */
  officialOnly: boolean;
  category: string;
  type: string;
  status: string;
  query: string;
  favoritesOnly: boolean;
}

/**
 * Does `app` pass every filter in force? `ignoreStatus` serves the status
 * pills and `ignoreCategory` the category rail: each counts the cards it
 * would show under every OTHER filter.
 */
export function passesStoreFilters(
  app: AppItem,
  f: StoreFilters,
  ctx: { lang: string; favorites: ReadonlySet<string> },
  ignoreStatus = false,
  ignoreCategory = false,
): boolean {
  const matchesSource = !f.officialOnly || isOfficial(app);
  // Any of its categories: an app filed under two shows under both.
  const matchesCategory = ignoreCategory || f.category === 'All' || appCategories(app).includes(f.category as AppItem['category']);
  // « Widgets » lists the OS's own windows (a grid of their own) and, here,
  // the house cartridges already installed: a store app marked widget or
  // hybrid is not one of them.
  const matchesType = f.type === 'widget'
    // 'installing' stays: a house cartridge being updated keeps its place.
    ? !!app.house && app.status !== 'available'
    // A house cartridge not yet published lives under « Widgets » only.
    : !app.unpublished && (f.type === 'All' || app.type === f.type || app.type === 'both');
  // 'installing' counts as installed here — it is on its way in, and bouncing the
  // card between filters mid-clone would be the one moment it must stay put.
  const matchesStatus = ignoreStatus || f.status === 'All'
    || (f.status === 'installed' ? app.status !== 'available' : app.status === 'available');
  // Search matches the user's language AND the default (English) description.
  const q = f.query.toLowerCase();
  const matchesSearch = app.displayName.toLowerCase().includes(q) ||
    app.description.toLowerCase().includes(q) ||
    localizedDescription(app, ctx.lang).toLowerCase().includes(q) ||
    app.developer.toLowerCase().includes(q);
  const matchesFavorite = !f.favoritesOnly || ctx.favorites.has(app.id);
  return matchesSource && matchesCategory && matchesType && matchesStatus && matchesSearch && matchesFavorite;
}
