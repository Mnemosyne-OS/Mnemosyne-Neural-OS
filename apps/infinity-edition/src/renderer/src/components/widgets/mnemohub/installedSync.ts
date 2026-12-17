// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * installedSync — the store cards, reconciled with what is installed.
 *
 * Pure: the widget polls main every 4 s and hands the answer here. Catalog
 * cards get their status reconciled; LOCAL cards (linked / sideloaded, absent
 * from the signed catalog) are rebuilt from the installed set on every sync, so
 * they appear on link and vanish on unlink. Extracted from MnemohubWidget.
 *
 * @module mnemohub/installedSync
 */
import { isNewerVersion, toStoreCategory, toStoreCategories, type AppItem } from './appCatalog';
import { applyRepoCheck } from './repoUpdates';

/** What `plugins.getInstalled` reports, as far as the store reads it. */
export interface InstalledPluginLite {
  id: string; version?: string; dev?: boolean; linked?: boolean; iconUrl?: string;
  /** On the host's premium list: the host refuses to launch it without a license. */
  premium?: boolean;
  manifest?: {
    version?: string; displayName?: string; description?: string; category?: string; categories?: string[];
    /** Who made it; the house's two names mark a house cartridge. */
    vendor?: string;
    widgets?: Array<{ id: string; name: string; defaultWidth?: number; defaultHeight?: number; icon?: string }>;
  };
}

/** The manifest `vendor` values of the house's own cartridges. */
export const HOUSE_VENDORS: ReadonlySet<string> = new Set(['Mnemosyne Labs', 'Mnemosyne OS']);

/** The signed catalog's `developer` names of the house's own cartridges
 *  (21 house manifests carry no `vendor`, so the manifest alone misses them). */
export const HOUSE_DEVELOPERS: ReadonlySet<string> = new Set(['yaka', 'yaka0007']);

/**
 * Installed and made by the house: what « Widgets » lists after the OS's
 * windows. Only a catalog-listed app can be one: the founder approved its
 * entry, while any folder loaded by hand could write `vendor: "Mnemosyne OS"`.
 */
export function isHouseCartridge(app: { developer: string }, installed: InstalledPluginLite | undefined): boolean {
  if (!installed) return false;
  return HOUSE_DEVELOPERS.has(app.developer) || HOUSE_VENDORS.has(installed.manifest?.vendor ?? '');
}

/** id → installed version ('' = unread) and whether it is a dev-workspace copy. */
export function installedMap(plugins: InstalledPluginLite[]): Map<string, { version: string; dev: boolean }> {
  const installed = new Map<string, { version: string; dev: boolean }>();
  for (const p of plugins) {
    installed.set(p.id, { version: p.version ?? p.manifest?.version ?? '', dev: !!p.dev });
  }
  return installed;
}

export function reconcileInstalled(
  prev: AppItem[],
  plugins: InstalledPluginLite[],
  ctx: {
    installingIds: ReadonlySet<string>;
    /** The developer line of a local card (translated). */
    localDeveloper: string;
    /** The last repository update check of a local card, if any. */
    repoCheck: (id: string) => Parameters<typeof applyRepoCheck>[1];
  },
): AppItem[] {
  const installed = installedMap(plugins);
  const byId = new Map(plugins.map(p => [p.id, p]));
  const catalogApps = prev.filter(a => !a.local);
  const reconciled = catalogApps.map(app => {
    const inst = installed.get(app.id);
    const isInstalled = !!inst;
    // If currently installing/updating, keep that transient status.
    const status = ctx.installingIds.has(app.id)
      ? 'installing'
      : (isInstalled ? 'installed' : 'available');
    // Update available when installed from a REAL store install (not dev
    // workspace) AND the catalog advertises a newer version.
    const updateAvailable = isInstalled && !!inst && !inst.dev && !!inst.version && isNewerVersion(app.version, inst.version);
    return { ...app, status, installedVersion: inst?.version, isDev: !!inst?.dev, updateAvailable, house: isHouseCartridge(app, byId.get(app.id)) } as AppItem;
  });

  const catalogIds = new Set(catalogApps.map(a => a.id));
  // Local cards only for DELIBERATE local apps: explicitly linked
  // cartridges, or real installs absent from the catalog. The bulk
  // dev-workspace scan (dev && !linked) stays out of the store grid.
  const localCards: AppItem[] = plugins
    .filter(p => !catalogIds.has(p.id) && (p.linked || !p.dev))
    .map((p): AppItem => ({
      id: p.id,
      name: p.id,
      displayName: p.manifest?.displayName ?? p.id,
      developer: ctx.localDeveloper,
      version: p.manifest?.version ?? p.version ?? '',
      icon: p.manifest?.widgets?.[0]?.icon ?? '🧪',
      // Embedded cartridge icon (data-URI), resolved main-side from
      // manifest.icon — lets a creator see their real logo pre-publish.
      iconUrl: p.iconUrl,
      description: p.manifest?.description ?? '',
      // A linked dev cartridge classifies itself via its manifest; only
      // the store's categories are honoured, else it falls back.
      category: toStoreCategory(p.manifest?.category),
      categories: toStoreCategories(p.manifest?.category, p.manifest?.categories),
      type: 'both',
      status: 'installed',
      gitUrl: '',
      isDev: !!p.dev,
      local: true,
      // From main's own premium list: a local or linked app the host locks
      // must say so on its card, catalog or not (doc 140 §24).
      requiresLicense: p.premium === true,
      installedVersion: p.manifest?.version ?? p.version ?? '',
      widgets: p.manifest?.widgets?.map(w => ({ id: w.id, name: w.name, defaultWidth: w.defaultWidth, defaultHeight: w.defaultHeight })),
    }))
    .map(card => applyRepoCheck(card, ctx.repoCheck(card.id)));

  // The dev workspace's own cartridges (`apps/*` of the repository the app
  // runs from, never a folder loaded by hand) that the catalog does not list:
  // house work not yet published. « Widgets » shows them, badged.
  const unpublishedCards: AppItem[] = plugins
    .filter(p => !catalogIds.has(p.id) && p.dev && !p.linked)
    .map((p): AppItem => ({
      id: p.id,
      name: p.id,
      displayName: p.manifest?.displayName ?? p.id,
      developer: ctx.localDeveloper,
      version: p.manifest?.version ?? p.version ?? '',
      icon: p.manifest?.widgets?.[0]?.icon ?? '🧪',
      iconUrl: p.iconUrl,
      description: p.manifest?.description ?? '',
      category: toStoreCategory(p.manifest?.category),
      categories: toStoreCategories(p.manifest?.category, p.manifest?.categories),
      type: 'both',
      status: 'installed',
      gitUrl: '',
      isDev: true,
      local: true,
      house: true,
      unpublished: true,
      requiresLicense: p.premium === true,
      installedVersion: p.manifest?.version ?? p.version ?? '',
      widgets: p.manifest?.widgets?.map(w => ({ id: w.id, name: w.name, defaultWidth: w.defaultWidth, defaultHeight: w.defaultHeight })),
    }));

  return [...reconciled, ...localCards, ...unpublishedCards];
}
