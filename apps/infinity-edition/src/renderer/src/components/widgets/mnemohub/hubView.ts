// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What the MnemoHub store shows, read from its state: pure functions the Hub
 * calls on every render (doc 38). No React here (Fast Refresh: MnemohubWidget
 * and HubBody export components only).
 */
import type { Dispatch, SetStateAction } from 'react';
import type { AppItem } from './appCatalog';
import { BUILTIN_CATEGORY } from './builtinStore';
import type { HomeBanner } from './HomeBanners';
import type { useI18n } from '../../../i18n/useI18n';

type T = ReturnType<typeof useI18n>['t'];

/** A cartridge of this machine that « Widgets » alone lists while unpublished. */
export const isShownLocal = (a: AppItem): boolean => !!a.local && !a.unpublished;

/** Founders-only cartridges are hidden from the public store unless the user is a founder. */
export const isShownTo = (app: AppItem, isFounder: boolean): boolean => !app.founders || isFounder;

/** The launcher's first row: the cartridges you linked yourself, that can actually run. */
export const isLaunchableDev = (app: AppItem): boolean => !!(app.isDev || app.local) && !app.unpublished && app.status === 'installed';

/** The launcher's second row: what you installed from the store. */
export const isInstalledFromStore = (app: AppItem): boolean => app.status === 'installed' && !(app.isDev || app.local);

/** Every card opens its page, including one painted from disk before the catalog filters it. */
export function findDetailApp(detailId: string | null, visibleApps: AppItem[], apps: AppItem[]): AppItem | null {
  return detailId ? visibleApps.find(a => a.id === detailId) ?? apps.find(a => a.id === detailId) ?? null : null;
}

/**
 * The announced tiles the grid is actually PAINTING: none while the catalog
 * loads or came back empty, when a band or the creator hero stands instead.
 */
export function paintedOffCatalogOf(catalogLoading: boolean, apps: AppItem[], filteredApps: AppItem[]): number {
  return catalogLoading || apps.length === 0
    ? 0
    : filteredApps.filter(a => a.offCatalog).length;
}

/** The pills and the tab the store is on. */
export interface StoreViewInput {
  activeTab: string;
  compact: boolean;
  searchQuery: string;
  showFavoritesOnly: boolean;
  activeCategory: string;
  activeType: string;
  activeStatus: string;
}

/** Which of the store's views is on, read from its pills. */
export function storeViewOf(v: StoreViewInput) {
  // « Built-in » is the OS's own windows alone. « Widgets » shows them too,
  // then the house cartridges installed here (storeFilters).
  const showBuiltin = v.activeCategory === BUILTIN_CATEGORY;
  /** The rail entry in force: « Widgets » while that view is on. */
  const railCategory = v.activeType === 'widget' && v.activeCategory === 'All' ? BUILTIN_CATEGORY : v.activeCategory;
  const widgetsView = v.activeType === 'widget' && !showBuiltin;
  // The OS's windows have no category, no install state and no heart: under
  // « Widgets » they show only while none of those filters is set.
  const showOsWindows = showBuiltin || (widgetsView && v.activeCategory === 'All' && v.activeStatus !== 'available' && !v.showFavoritesOnly);
  const showPromos = v.activeTab === 'apps' && !v.compact && !v.searchQuery && !v.showFavoritesOnly && v.activeCategory === 'All' && v.activeType === 'All' && v.activeStatus === 'All';
  return { showBuiltin, railCategory, widgetsView, showOsWindows, showPromos };
}

/** What the home banners do when pressed. */
export interface BannerActions {
  handleLocked: () => void;
  handleRunWidget: (app: AppItem) => unknown;
  handleInstall: (app: AppItem) => unknown;
  setDevDashOpen: Dispatch<SetStateAction<boolean>>;
  setHelpOpen: Dispatch<SetStateAction<boolean>>;
  setActiveTab: (tab: 'packs') => void;
}

/** The featured app's banner: its press launches it, gets it, or says a license is needed. */
function featuredBanner(t: T, featuredApp: AppItem, licensed: boolean | null, on: BannerActions): HomeBanner {
  return {
    id: 'featured', eyebrow: t('hub.featured'), title: featuredApp.displayName, subtitle: featuredApp.description,
    icon: featuredApp.icon, accent: 'var(--hub-accent)',
    ctaLabel: featuredApp.requiresLicense && licensed === false ? t('hub.licenseRequired') : (featuredApp.status === 'installed' ? t('hub.launchApp') : t('hub.getApp')),
    onCta: () => {
      if (featuredApp.requiresLicense && licensed === false) on.handleLocked();
      else if (featuredApp.status === 'installed') on.handleRunWidget(featuredApp);
      else on.handleInstall(featuredApp);
    },
  };
}

/** Rotating marketing banners for the home. */
export function homeBannersFor(t: T, featuredApp: AppItem | null, licensed: boolean | null, on: BannerActions): HomeBanner[] {
  const { setDevDashOpen, setHelpOpen, setActiveTab } = on;
  const banners: HomeBanner[] = [];
  if (featuredApp) banners.push(featuredBanner(t, featuredApp, licensed, on));
  // Creator banners all land on the dev dashboard. They used to scatter: this
  // one opened the submit form directly, the license one opened the help panel —
  // three doors into the same job, none of which showed whether publishing was
  // even possible for this wallet. The dashboard is where that is answered.
  banners.push({ id: 'creator', eyebrow: t('hub.banner.creatorEyebrow'), title: t('hub.banner.creatorTitle'), subtitle: t('hub.banner.creatorSubtitle'), icon: '🛠️', accent: 'var(--accent-violet)', ctaLabel: t('hub.banner.creatorCta'), onCta: () => setDevDashOpen(true) });
  // Remix: any cartridge can be taken and reshaped by the person's own IDE;
  // starting from a working cartridge costs far fewer tokens than starting blank.
  banners.push({ id: 'remix', eyebrow: t('hub.banner.remixEyebrow'), title: t('hub.banner.remixTitle'), subtitle: t('hub.banner.remixSubtitle'), icon: '🧩', accent: 'var(--hub-accent)', badge: t('hub.banner.remixBadge'), ctaLabel: t('hub.banner.remixCta'), onCta: () => setHelpOpen(true) });
  banners.push({ id: 'packs', eyebrow: t('hub.banner.packsEyebrow'), title: t('hub.banner.packsTitle'), subtitle: t('hub.banner.packsSubtitle'), icon: '🧠', accent: 'var(--hub-blue)', ctaLabel: t('hub.banner.packsCta'), onCta: () => setActiveTab('packs') });
  banners.push({ id: 'license', eyebrow: t('hub.banner.licenseEyebrow'), title: t('hub.banner.licenseTitle'), subtitle: t('hub.banner.licenseSubtitle'), icon: '🔑', accent: 'var(--hub-green)', ctaLabel: t('hub.banner.licenseCta'), onCta: () => setDevDashOpen(true) });
  return banners;
}
