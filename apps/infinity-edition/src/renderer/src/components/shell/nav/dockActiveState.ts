// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockActiveState — whether a dock icon's dot should be lit.
 *
 * 🚨 The reason this file exists: a cartridge open on the canvas NEVER lit its
 * icon, and could not, structurally. A pinned cartridge's dock id is
 * `plugin-<appId>` (usePinToDock), while the canvas widget it opens is
 * `plugin-<appId>-<widgetId>` (useCanvasOpenEvents) — one dock icon maps to as
 * many widget ids as the manifest declares. The rail compared the two with
 * `includes`, i.e. exact string equality, so the answer was always no.
 *
 * 🪤 The fix is NOT a prefix match on the widget id. `plugin-foo-bar` is both
 * "app foo-bar" and "widget bar of app foo", so a prefix test lights the wrong
 * icon the day two apps are named like that. The canvas already knows each
 * widget's `pluginId` as its own field — that is what is compared here, and it
 * is compared exactly.
 *
 * ⚠️ One ambiguity is NOT fixed, because it predates this and removing it would
 * break something real: a pin whose dock id is a whole widget id (the DockItem
 * comment says those exist) is still answered by exact equality against the
 * open widget ids, and that comparison cannot tell app `foo-bar` from widget
 * `bar` of app `foo`. Both halves are kept, cartridge first.
 *
 * ⛔ What this deliberately does NOT know: a cartridge open in its own WINDOW.
 * That state lives in the main process (`plugins:running`) and reaches the
 * renderer only when something asks. The rail must not poll for it — a 4 s tick
 * in the Hub is paid while the Hub is open, the same tick in the rail would be
 * paid for the life of the app on every machine (doc 63 §13.10). It needs a
 * push on window open/close, which does not exist yet.
 */

/** The prefix `usePinToDock` gives every pinned cartridge's dock item. */
export const DOCK_PLUGIN_PREFIX = 'plugin-';

/**
 * Drag payload prefix marking a folder drag (vs a plain item id) — lives here
 * rather than in `NavFolderButton.tsx` itself: a `.tsx` exporting a value
 * alongside its component is the Fast-Refresh trap this rail has hit before
 * (`TYPE_TINT`/`WeightSlider.tsx`, `vaultFarModel.tsx`), and `NavBar.tsx`
 * needs the same string to route a drop — it used to carry its own hardcoded
 * `'folder:'` literal, which a rename here would have silently desynced.
 */
export const FOLDER_DRAG_PREFIX = 'folder:';

/**
 * The cartridge a dock id refers to, or null for a built-in.
 *
 * 🎭 A legacy pin whose id is a full widget id (`plugin-foo-main`) yields
 * `foo-main`, which is not an installed app id and therefore matches nothing.
 * That is the right failure: an unlit dot on an open cartridge is a missing
 * indicator, a lit dot on a closed one is a false statement.
 */
export function pluginIdOfDockItem(dockItemId: string): string | null {
  if (!dockItemId.startsWith(DOCK_PLUGIN_PREFIX)) return null;
  const rest = dockItemId.slice(DOCK_PLUGIN_PREFIX.length);
  return rest.length > 0 ? rest : null;
}

export interface OpenOnCanvas {
  /** Ids of the widgets currently visible on the plane. */
  widgetIds: readonly string[];
  /** `pluginId` of every visible cartridge widget — the authoritative field. */
  pluginIds: readonly string[];
}

/**
 * @param isChatWidgetId injected rather than imported so this file stays a leaf
 *        — the dot and the click must use the SAME family rule (dockTarget.ts),
 *        or the dot lights over an icon that then spawns a second window.
 */
export function dockItemIsActive(
  dockItemId: string,
  open: OpenOnCanvas,
  isChatWidgetId: (id: string) => boolean,
): boolean {
  if (dockItemId === 'chat') return open.widgetIds.some(isChatWidgetId);
  // Cartridge first: this is the exact comparison, and the one that answers
  // for every pin made since `usePinToDock` existed.
  const pluginId = pluginIdOfDockItem(dockItemId);
  if (pluginId !== null && open.pluginIds.includes(pluginId)) return true;
  // Built-ins, and the legacy pins whose id IS a widget id.
  return open.widgetIds.includes(dockItemId);
}
