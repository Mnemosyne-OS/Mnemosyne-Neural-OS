// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Pin-to-Dock for MnemoHub app cards, used by the card's overflow menu. A pin
 * is a dock item `plugin-<appId>` (see `dockActiveState.ts`).
 */
import { useCallback, useState } from 'react';
import { loadDockConfig, saveDockConfig, getAllDockedIds, withoutDockItem, type DockItem } from '../../../lib/dockConfig';
import type { AppItem } from './appCatalog';

/** Pin state + operations for an app, backed by the dock config. */
export function usePinToDock(app: AppItem): {
  pinned: boolean;
  /** Pin with an explicit launch mode — canvas widget or external window. */
  pin: (mode: 'widget' | 'standalone') => void;
  unpin: () => void;
  /** One-click toggle for single-target apps (dual-target apps should offer pin() choices instead). */
  toggle: () => void;
} {
  const dockItemId = `plugin-${app.id}`;
  const [pinned, setPinned] = useState(() => {
    const cfg = loadDockConfig();
    return getAllDockedIds(cfg).has(dockItemId);
  });

  const unpin = useCallback(() => {
    saveDockConfig(withoutDockItem(loadDockConfig(), dockItemId));
    setPinned(false);
  }, [dockItemId]);

  const pin = useCallback((mode: 'widget' | 'standalone') => {
    const cfg = loadDockConfig();
    if (getAllDockedIds(cfg).has(dockItemId)) return;
    const item: DockItem = {
      id: dockItemId,
      icon: app.icon || '🧩',
      // Embedded cartridge icon (data-URI) — rendered as <img>, falls back to the emoji.
      iconUrl: app.iconUrl,
      label: app.displayName || app.name,
      type: 'plugin',
      pluginId: app.id,
      launchMode: mode,
      // What the app supports (manifest target) — 'both' unlocks the
      // launch-mode switcher in the dock's right-click menu.
      appTarget: app.type,
    };
    cfg.entries.push({ kind: 'item', item });
    saveDockConfig(cfg);
    setPinned(true);
  }, [app, dockItemId]);

  const toggle = useCallback(() => {
    if (pinned) unpin();
    else pin(app.type === 'standalone' ? 'standalone' : 'widget');
  }, [pinned, pin, unpin, app.type]);

  return { pinned, pin, unpin, toggle };
}
