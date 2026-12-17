// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemoHub store types + catalog mapping. The app list itself is SERVER-DRIVEN:
 * the gate serves a signed catalog (/api/catalog, verified in main) and
 * `mapCatalogApp` turns each verified entry into a store `AppItem`. Nothing is
 * hardcoded here on purpose — an empty catalog shows the "Build on Mnemosyne"
 * empty state.
 */

import { isNewerVersion } from '../../../../../shared/plugins/versionOrder';
import { toStoreCategory, toStoreCategories, isStoreCategory, isMemoryCategory, APP_TAB_CATEGORIES, STORE_CATEGORIES, type StoreCategory } from '../../../../../shared/plugins/cartridgeCategories';
import type { AccentFamily } from './offCatalog';

/**
 * Optional per-locale description overrides. `description` stays a plain string
 * (the English/default text) so pre-i18n clients — which render it directly and
 * verify the catalog signature over the received bytes — are untouched.
 */
export type DescriptionI18n = Partial<Record<'en' | 'fr' | 'es', string>>;

export interface AppItem {
  id: string;
  name: string;
  displayName: string;
  developer: string;
  version: string;
  icon: string;
  description: string;
  descriptionI18n?: DescriptionI18n;
  category: StoreCategory;
  /**
   * Every category the app is filed under, the one it is shown as first
   * (`toStoreCategories`). Absent = `[category]`. Read it with `appCategories`.
   */
  categories?: StoreCategory[];
  type: 'standalone' | 'widget' | 'both';
  status: 'installed' | 'available' | 'installing';
  /** Installed AND made by the house (manifest `vendor`, see installedSync):
   *  shown under « Widgets » beside the OS's own windows. */
  house?: boolean;
  /** A house cartridge of this machine's dev workspace (`apps/*`) that the
   *  catalog does not list: shown under « Widgets » only, badged « Not
   *  published », never in the store grid nor in My Apps. */
  unpublished?: boolean;
  gitUrl: string;
  /**
   * UI hint: this cartridge needs a valid Engramm license to install/launch.
   * The AUTHORITATIVE list lives in the main process (`license/capabilities.ts`
   * → PREMIUM_CARTRIDGE_IDS); this flag is for display only. Keep them in sync.
   */
  requiresLicense?: boolean;
  /** Display-only average rating (0–5) and vote count. Seed data until the
   *  ratings backend exists (doc 38 §10.4); shown on the card as ★ score. */
  rating?: number;
  ratingCount?: number;
  /** Promote this app in the store hero banner. At most one should be featured. */
  featured?: boolean;
  /** Founders-only cartridge — hidden from the public store unless the user is a founder. */
  founders?: boolean;
  widgets?: Array<{ id: string; name: string; defaultWidth?: number; defaultHeight?: number }>;
  /** Blob-hosted media (announce the app). Preferred over the emoji `icon` when set. */
  iconUrl?: string;
  bannerUrl?: string;
  screenshots?: string[];
  /** Set when installed AND the catalog advertises a newer version than installed. */
  updateAvailable?: boolean;
  /**
   * Oldest version of this cartridge WITHOUT a security problem, as signed by
   * the catalog. Everything strictly below it is affected — see
   * `isSecurityCritical`. The shell's advisory card reads the same field from
   * main; this copy is what keeps the DURABLE marker on the store card, since
   * that card is answered once and then silent forever.
   */
  criticalSince?: string;
  /** The version currently installed on disk (may lag `version` = latest available). */
  installedVersion?: string;
  /** Installed from the dev workspace (not a real store install) → can't be
   *  store-updated/uninstalled; the store never offers Update for these. */
  isDev?: boolean;
  /** Card exists ONLY because the plugin is installed locally (linked/sideloaded,
   *  not in the signed catalog). Rebuilt from the installed set on every sync. */
  local?: boolean;
  /**
   * Card is an ANNOUNCEMENT for a cartridge the signed catalog does not carry
   * (see `offCatalog.ts`). Nothing vouches for it, its version is unknown until
   * its manifest is read, and installing it spends the free external slot — so
   * the card wears its own badge and its press opens the external door rather
   * than downloading anything.
   */
  offCatalog?: boolean;
  /** Announced cartridge aimed at developers — display only. */
  forDevs?: boolean;
  /**
   * The card's colour, named by the token family that carries it — display
   * only, and a FAMILY rather than a hex on purpose: each family is defined
   * once per theme, so the colour stays visible when the app switches between
   * light and dark. See `AccentFamily` in `offCatalog.ts` for the measurements.
   */
  accentFamily?: AccentFamily;
}

// Moved to main so the repo-installed update check (main) and the store
// (renderer) answer "which version is newer" with ONE function.
export { isNewerVersion };
// Same for the categories: declared once in main, read by every surface.
export { toStoreCategory, toStoreCategories, isStoreCategory, APP_TAB_CATEGORIES, STORE_CATEGORIES };

/** Every category `app` is filed under, the one it is shown as first. */
export function appCategories(app: Pick<AppItem, 'category' | 'categories'>): readonly StoreCategory[] {
  return app.categories && app.categories.length > 0 ? app.categories : [app.category];
}

/**
 * The category a card prints. A Memory Pack prints its subject (Health, Legal)
 * when it has one: the « Memory Pack » badge already says what it is.
 */
export function shownCategory(app: Pick<AppItem, 'category' | 'categories'>): StoreCategory {
  const all = appCategories(app);
  return all.find(c => !isMemoryCategory(c)) ?? all[0] ?? app.category;
}

/** The category a new submission starts on, before the creator picks one. */
export const DEFAULT_SUBMIT_CATEGORY: StoreCategory = 'Productivity';

/** A Memory Pack cartridge (doc 135): listed in the Memory Packs tab, not in Apps. */
export function isMemoryPack(app: Pick<AppItem, 'category'>): boolean {
  return isMemoryCategory(app.category);
}

/** The signed catalog app shape served by the gate (`/api/catalog`, verified in main). */
export interface CatalogApp {
  id: string;
  name: string;
  displayName: string;
  developer: string;
  version: string;
  description: string;
  descriptionI18n?: DescriptionI18n;
  category: string;
  /** Finer categories for clients that know them (older ones ignore the field). */
  categories?: string[];
  target: 'widget' | 'standalone' | 'both';
  tier: 'free' | 'premium';
  gitUrl?: string;
  /** Emoji shown on the store card when no iconUrl image is set. */
  icon?: string;
  iconUrl?: string;
  bannerUrl?: string;
  screenshots?: string[];
  widgets?: Array<{ id: string; name: string; defaultWidth?: number; defaultHeight?: number }>;
  rating?: number;
  ratingCount?: number;
  founders?: boolean;
  /** Oldest version without a security problem (see `AppItem.criticalSince`). */
  criticalSince?: string;
}

/**
 * Resolve a card's description for the current UI language: exact-language
 * override first, then the default `description` (the catalog's English text).
 */
export function localizedDescription(
  app: Pick<AppItem, 'description' | 'descriptionI18n'>,
  lang: string,
): string {
  return app.descriptionI18n?.[lang.slice(0, 2) as keyof DescriptionI18n] ?? app.description;
}

/**
 * Map a signed catalog app (main-verified) into the store's `AppItem`. `requiresLicense`
 * is derived from `tier` for DISPLAY only — the authoritative gate is main-side
 * `PREMIUM_CARTRIDGE_IDS`. `status` starts 'available' and is reconciled against
 * installed plugins by the widget's sync effect.
 */
export function mapCatalogApp(app: CatalogApp): AppItem {
  return {
    id: app.id,
    name: app.name,
    displayName: app.displayName,
    developer: app.developer,
    version: app.version,
    icon: app.icon ?? '🧩',
    description: app.description,
    descriptionI18n: app.descriptionI18n,
    // An unknown category reclassifies the app, it never hides it.
    category: toStoreCategory(app.category),
    categories: toStoreCategories(app.category, app.categories),
    type: app.target,
    status: 'available',
    gitUrl: app.gitUrl ?? '',
    requiresLicense: app.tier === 'premium',
    rating: app.rating,
    ratingCount: app.ratingCount,
    founders: app.founders,
    widgets: app.widgets,
    iconUrl: app.iconUrl,
    bannerUrl: app.bannerUrl,
    screenshots: app.screenshots,
    criticalSince: app.criticalSince,
  };
}

/**
 * True when the INSTALLED version is below the catalog's `criticalSince`.
 *
 * Deliberately independent of `updateAvailable`: that one is about there being
 * something newer, this one is about what being older costs. A dev/workspace
 * install is excluded for the same reason the store never offers it an Update —
 * it is the creator's own source, and nothing here can update it.
 */
export function isSecurityCritical(app: Pick<AppItem, 'criticalSince' | 'installedVersion' | 'isDev'>): boolean {
  if (!app.criticalSince || !app.installedVersion || app.isDev) return false;
  return isNewerVersion(app.criticalSince, app.installedVersion);
}
