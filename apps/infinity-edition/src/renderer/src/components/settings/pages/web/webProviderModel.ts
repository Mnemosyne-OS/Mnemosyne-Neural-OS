// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webProviderModel.ts — the pure decisions behind the provider tiles.
 *
 * Kept out of the .tsx files so they export components only (React Fast
 * Refresh refuses a module that exports both, and every save above it would
 * reload the whole settings page).
 *
 * @module settings/pages/web/webProviderModel
 */

export type WebProviderId = 'hermes' | 'searxng' | 'jina';

/** Tile order on screen: the one-click route first, the confidential one second. */
export const PROVIDER_TILES: readonly WebProviderId[] = ['hermes', 'searxng', 'jina'];

/** The route shown alone at the top of the page: one click, nothing to install by hand. */
export const SIMPLE_TILES: readonly WebProviderId[] = ['hermes'];

/** The routes behind "Advanced mode": Docker, or a key to paste. */
export const ADVANCED_TILES: readonly WebProviderId[] = PROVIDER_TILES.filter(id => !SIMPLE_TILES.includes(id));

/**
 * Is the advanced section open?
 *
 * The person's own choice (`pro`), except that the section can never be closed
 * on a SearXNG or Jina route IN USE (web switched on, or the provider set up):
 * that person's tile and settings behind a collapsed header would leave them not
 * knowing what the chat uses. A fresh install sits on the shipped `jina` default,
 * unset and switched off — nobody chose it, so it does not pin the section open
 * and the page opens on the Hermes tile alone.
 */
export function isAdvancedOpen(provider: WebProviderId, pro: boolean, inUse: boolean): { open: boolean; forced: boolean } {
  const forced = ADVANCED_TILES.includes(provider) && inUse;
  return { open: pro || forced, forced };
}

/** The subset of the web config these decisions read. */
export interface ProviderReadinessInput {
  provider: WebProviderId;
  jinaApiKey?: string;
  searxngUrl: string;
  hermesConsentAt?: string | null;
}

/**
 * Is the selected provider usable, as far as the page can tell?
 *
 * For Hermes, an install whose state is not known yet (`null`) does not count
 * against it — the page must not announce "not configured" on a probe that
 * has not answered. A measured `false` does.
 */
export function isProviderReady(cfg: ProviderReadinessInput, hermesInstalled: boolean | null): boolean {
  if (cfg.provider === 'jina') return !!cfg.jinaApiKey;
  if (cfg.provider === 'searxng') return !!cfg.searxngUrl;
  return !!cfg.hermesConsentAt && hermesInstalled !== false;
}

/**
 * What picking a tile does.
 *
 * Hermes sends queries to third parties, so the first pick opens the consent
 * dialog instead of switching. Once agreed, it switches like the others.
 * Picking the provider already active does nothing.
 */
export function pickAction(
  current: WebProviderId,
  picked: WebProviderId,
  hermesConsentAt: string | null | undefined,
): 'none' | 'switch' | 'ask-consent' {
  if (picked === current) return 'none';
  if (picked === 'hermes' && !hermesConsentAt) return 'ask-consent';
  return 'switch';
}

/** The managed installer's stages, in order ('done' is not a step). */
export const INSTALL_STEPS = ['python', 'download', 'verify', 'extract', 'venv', 'deps', 'config', 'check'] as const;

/**
 * "Step n of 8" for a running install, or null when the stage is unknown —
 * a step number nobody measured is not shown.
 */
export function installStep(stage: string | null): { n: number; of: number } | null {
  const i = INSTALL_STEPS.indexOf(stage as (typeof INSTALL_STEPS)[number]);
  return i < 0 ? null : { n: i + 1, of: INSTALL_STEPS.length };
}
