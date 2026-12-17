// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A cartridge window's name, read again from the cartridge that is installed.
 *
 * The name and icon are taken from the manifest when a window first opens and
 * PERSISTED with it in the layout, so a renamed cartridge kept its old name in
 * every window that was already on the board (field, 2026-10-12: Vitrine
 * Studio still titled « [Atelier Studio] Atelier Studio » a day after its
 * rename). Same trap as `entrypointUrl` (useCanvasOpenEvents).
 *
 * 🎭 A cartridge that is not installed, or a manifest without a name, leaves
 * the stored name as it is: an unknown is never written as a blank title.
 */

/** What a window's title is made of. */
export interface CartridgeNames { pluginName?: string; widgetName?: string; pluginIcon?: string }

interface Installed { id: string; manifest?: Record<string, unknown> }

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** The names a cartridge's widget has today, from its manifest; absent fields are not known. */
export function namesFromManifest(manifest: Record<string, unknown> | undefined, widgetId: string): CartridgeNames {
  if (!manifest) return {};
  const out: CartridgeNames = {};
  const plugin = text(manifest.displayName) ?? text(manifest.name);
  if (plugin) out.pluginName = plugin;
  const widgets = Array.isArray(manifest.widgets) ? (manifest.widgets as Array<Record<string, unknown>>) : [];
  const w = widgets.find((x) => x && x.id === widgetId);
  if (w) {
    const name = text(w.name), icon = text(w.icon);
    if (name) out.widgetName = name;
    if (icon) out.pluginIcon = icon;
  }
  return out;
}

/**
 * The board with every cartridge window named as its installed manifest says.
 * Returns the SAME array when nothing changed, so a caller can skip the write.
 */
export function refreshCartridgeNames<W extends { id: string; isPlugin?: boolean; pluginId?: string } & CartridgeNames>(widgets: W[], installed: Installed[]): W[] {
  const byId = new Map(installed.map((p) => [p.id, p.manifest]));
  let changed = false;
  const next = widgets.map((w) => {
    if (!w.isPlugin || !w.pluginId || !byId.has(w.pluginId)) return w;
    const prefix = `plugin-${w.pluginId}-`;
    const widgetId = w.id.startsWith(prefix) ? w.id.slice(prefix.length) : '';
    const names = namesFromManifest(byId.get(w.pluginId), widgetId);
    const fresh = { ...w, ...names };
    if (fresh.pluginName === w.pluginName && fresh.widgetName === w.widgetName && fresh.pluginIcon === w.pluginIcon) return w;
    changed = true;
    return fresh;
  });
  return changed ? next : widgets;
}

/** A window's title: « [cartridge] window », or the name once when the two are the same. */
export function cartridgeTitle(pluginName: string, widgetName: string): string {
  return pluginName === widgetName ? pluginName : `[${pluginName}] ${widgetName}`;
}
