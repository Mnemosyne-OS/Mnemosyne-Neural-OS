// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * repoUpdates — what main's repository update check means for a LOCAL store
 * card (a cartridge installed from a URL or a folder, absent from the catalog).
 *
 * Pure so the rule is tested without the widget: the Hub rebuilds local cards
 * from disk every 4 s and stamps each one through here.
 *
 * @module mnemohub/repoUpdates
 */
import type { AppItem } from './appCatalog';

/**
 * Stamp a local card with its check row.
 *
 * Only `update` lights anything. 🎭 `unknown` (offline, no manifest, no known
 * source) and a missing row draw exactly what `current` draws — nothing —
 * because "up to date" must never be claimed by a check that did not happen,
 * and "could not check" on every card of an offline user is noise.
 *
 * A row measured against ANOTHER installed version is stale (the cartridge was
 * updated or replaced since) and is ignored, so a card never offers to update
 * to the version it already runs.
 */
export function applyRepoCheck(card: AppItem, check: CartridgeUpdateCheck | undefined): AppItem {
  const installed = card.installedVersion ?? '';
  const quiet: AppItem = { ...card, updateAvailable: false, version: installed || card.version };
  if (!check || check.status !== 'update' || !check.latestVersion) return quiet;
  if (check.installedVersion !== installed) return quiet;
  return { ...card, updateAvailable: true, version: check.latestVersion };
}
