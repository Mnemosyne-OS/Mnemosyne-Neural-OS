// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationDock — a pinned creation in the dock, the app's menu of apps.
 *
 * A finished creation becomes a cartridge once it is opened on the board
 * (linked as a dev cartridge). Pinning it then also puts it in the dock, as a
 * MnemoHub app pinned from its card does (`usePinToDock`): the same dock item
 * `plugin-<cartridgeId>`. A creation never opened is pinned in the list only:
 * a dock icon for a cartridge that does not exist would launch nothing.
 * Deleting a creation takes its dock item away too.
 *
 * @module creation/creationDock
 */
import { getAllDockedIds, loadDockConfig, saveDockConfig, withDockItem, withoutDockItem, type DockItem } from '../../lib/dockConfig';

/** The dock item id of a cartridge (dockActiveState: `plugin-<id>`). */
export function dockIdOf(cartridgeId: string): string {
  return `plugin-${cartridgeId}`;
}

/** The dock item of a created app: a board window, as its manifest declares (creationPreview.withBoardWidget). */
export function creationDockItem(cartridgeId: string, label: string, iconUrl?: string): DockItem {
  return { id: dockIdOf(cartridgeId), icon: '✨', iconUrl, label, type: 'plugin', pluginId: cartridgeId, launchMode: 'widget', appTarget: 'widget' };
}

/** Puts the created app in the dock (no-op when it is already there). */
export function dockCreation(cartridgeId: string, label: string, iconUrl?: string): void {
  const cfg = loadDockConfig();
  const next = withDockItem(cfg, creationDockItem(cartridgeId, label, iconUrl));
  if (next !== cfg) saveDockConfig(next);
}

/** Takes the created app out of the dock (no-op when it is not there). */
export function undockCreation(cartridgeId: string): void {
  const cfg = loadDockConfig();
  const id = dockIdOf(cartridgeId);
  if (!getAllDockedIds(cfg).has(id)) return;
  saveDockConfig(withoutDockItem(cfg, id));
}
