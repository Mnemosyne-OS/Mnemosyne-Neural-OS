// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeReload — « reload this cartridge's window » (doc 131 lot 0).
 *
 * Until now the only way to remount a cartridge frame was an update or an
 * uninstall pushed by main (`plugins:changed`). The Dev desktop's preview needs
 * a button that does it on demand: a dev server that crashed and came back, a
 * state to start again from. The frame remounts exactly as it does for an
 * update (PluginWidget's `codeRevision`).
 *
 * A constant, not a string typed twice: a mistyped event name is a button that
 * silently does nothing.
 *
 * @module lib/cartridgeReload
 */

export const RELOAD_CARTRIDGE_EVENT = 'mnemo:reload-cartridge';

/**
 * Asks every open window of `pluginId` to remount its frame. Returns whether
 * at least one window HEARD it: the event is dispatched synchronously and each
 * listener that matches marks the detail, so a button can say « nothing is
 * open » instead of doing nothing visible (a control without an observable
 * effect reads as dead).
 */
export function requestCartridgeReload(pluginId: string): boolean {
  const detail: { pluginId: string; heard: number } = { pluginId, heard: 0 };
  window.dispatchEvent(new CustomEvent(RELOAD_CARTRIDGE_EVENT, { detail }));
  return detail.heard > 0;
}

/** Called by a window that acted on a reload event, so the asker knows it was heard. */
export function markReloadHeard(e: Event): void {
  const d = (e as CustomEvent<{ heard?: unknown }>).detail;
  if (d && typeof d.heard === 'number') d.heard += 1;
}

/** The plugin id a reload event names, or null. */
export function reloadTarget(e: Event): string | null {
  const d = (e as CustomEvent<{ pluginId?: unknown }>).detail;
  return d && typeof d.pluginId === 'string' && d.pluginId ? d.pluginId : null;
}
