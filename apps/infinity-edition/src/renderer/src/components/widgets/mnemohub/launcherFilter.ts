// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * launcherFilter — the far view's filter pills and the shelves they show.
 *
 * Pure, so the pills' counts and the grid answer with the same function. Kept
 * out of MnemohubFar.tsx: a .tsx that exports functions AND a component is the
 * pair React Fast Refresh refuses.
 *
 * Not everyone is a developer (Tony, 07/10): the dev shelf comes LAST under
 * « all », and its pill only exists for someone who linked a dev cartridge.
 *
 * @module mnemohub/launcherFilter
 */
import { isMemoryPack, type AppItem } from './appCatalog';

export const LAUNCHER_FILTERS = ['all', 'favorites', 'memory', 'dev'] as const;
export type LauncherFilter = typeof LAUNCHER_FILTERS[number];

export type ShelfKey = 'favorites' | 'apps' | 'memory' | 'dev';

export interface Shelf {
  key: ShelfKey;
  apps: AppItem[];
}

/**
 * Splits what the person can launch into shelves. A favorite sits on the
 * favorites shelf and on no other: the same icon twice in one grid reads as
 * two cartridges. Only installed cartridges reach here, so a favorite you
 * cannot launch never becomes an icon.
 */
export function launcherShelves(
  devApps: AppItem[],
  installedApps: AppItem[],
  favorites: ReadonlySet<string>,
): Record<ShelfKey, AppItem[]> {
  const all = [...installedApps, ...devApps];
  const fav = all.filter(a => favorites.has(a.id));
  const rest = (list: AppItem[]) => list.filter(a => !favorites.has(a.id));
  // A knowledge cartridge (category Memory) sits on the knowledge shelf even
  // when it is linked from the dev workspace: what it IS beats where it came
  // from (MnemoLaw and MnemoClio landed in « Dev » otherwise, 07/10).
  return {
    favorites: fav,
    apps: rest(installedApps).filter(a => !isMemoryPack(a)),
    memory: rest(all).filter(a => isMemoryPack(a)),
    dev: rest(devApps).filter(a => !isMemoryPack(a)),
  };
}

/** A dev cartridge that is not a knowledge one — the dev pill's members. */
function isDevApp(a: AppItem): boolean {
  return Boolean(a.isDev || a.local) && !isMemoryPack(a);
}

/** How many icons each pill would show. */
export function filterCounts(shelves: Record<ShelfKey, AppItem[]>): Record<LauncherFilter, number> {
  return {
    all: shelves.favorites.length + shelves.apps.length + shelves.memory.length + shelves.dev.length,
    favorites: shelves.favorites.length,
    // A pill shows everything of its kind, favorites included.
    memory: shelves.memory.length + shelves.favorites.filter(isMemoryPack).length,
    dev: shelves.dev.length + shelves.favorites.filter(isDevApp).length,
  };
}

/**
 * The pills on offer. « All » and « favorites » are always there (favorites is
 * what the person asked for, and its empty state says how to fill it); memory
 * and dev appear only when the person has some.
 */
export function offeredFilters(counts: Record<LauncherFilter, number>): LauncherFilter[] {
  return LAUNCHER_FILTERS.filter(f => f === 'all' || f === 'favorites' || counts[f] > 0);
}

/**
 * The shelves to draw for a filter, in order. A remembered filter that is no
 * longer offered (the last dev cartridge was unlinked) falls back to « all »
 * rather than showing an empty grid.
 */
export function shelvesFor(
  filter: LauncherFilter,
  shelves: Record<ShelfKey, AppItem[]>,
  offered: readonly LauncherFilter[],
): Shelf[] {
  const f = offered.includes(filter) ? filter : 'all';
  const nonEmpty = (list: Shelf[]) => list.filter(s => s.apps.length > 0);
  switch (f) {
    case 'favorites':
      return [{ key: 'favorites', apps: shelves.favorites }];
    case 'memory':
      return nonEmpty([{ key: 'memory', apps: [...shelves.favorites.filter(isMemoryPack), ...shelves.memory] }]);
    case 'dev':
      return nonEmpty([{ key: 'dev', apps: [...shelves.favorites.filter(isDevApp), ...shelves.dev] }]);
    default:
      return nonEmpty([
        { key: 'favorites', apps: shelves.favorites },
        { key: 'apps', apps: shelves.apps },
        { key: 'memory', apps: shelves.memory },
        { key: 'dev', apps: shelves.dev },
      ]);
  }
}

/** Reads a remembered filter; anything unknown is « all ». */
export function parseLauncherFilter(raw: string | null): LauncherFilter {
  return (LAUNCHER_FILTERS as readonly string[]).includes(raw ?? '') ? raw as LauncherFilter : 'all';
}
