// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetCrashSurface — the id a bug report filed from a crashed window travels
 * under (doc 101).
 *
 * Its own module, and NOT for the usual Fast Refresh reason — that one does not
 * apply here: `CanvasWidgets.tsx` already exports `INITIAL_WIDGETS`, a value
 * that is not a component, so the refresh boundary is already lost there and
 * one more function would change nothing. It is separate because the decision
 * below is the kind a later reader shortens into a bug (see the test), and
 * pinning it should not cost a React render.
 *
 * One file, four lines of logic, no imports of its own — it costs the boot
 * graph one entry and no weight, which is what its raise of
 * `BOOT_FILE_CEILING` buys back. It cannot hide behind a lazy boundary: the
 * caller runs in the widget render loop, which is eager.
 *
 * @module components/canvas/widgetCrashSurface
 */

/**
 * Ids that carry an instance number or a path, so their reports group by
 * FAMILY instead of opening one surface per window ever opened. Spelled out
 * rather than derived by cutting at the first `-`: that cut also merges
 * `dev-logs` with `dev-diagnostics`, which are two different panels, and
 * `dream-state` with nothing at all.
 */
const MULTI_INSTANCE_PREFIXES = [
  'chat-',
  'images-',
  'imgedit-',
  'note-',
  'noteview-',
  'mediaview-',
  'explorernote-',
] as const;

export interface SurfaceInput {
  id: string;
  isPlugin?: boolean;
  pluginId?: string;
}

/**
 * `widget:notes`, `widget:chat` for every chat instance, and one surface per
 * CARTRIDGE — "every cartridge" is not a surface anyone can act on.
 *
 * A cartridge row with no `pluginId` falls through to its id rather than to a
 * made-up one: the id is a fact the layout carries, an invented plugin name
 * would not be.
 */
export function widgetReportSurface(widget: SurfaceInput): string {
  if (widget.isPlugin && widget.pluginId) return `widget:plugin:${widget.pluginId}`;
  const prefix = MULTI_INSTANCE_PREFIXES.find((p) => widget.id.startsWith(p));
  return `widget:${prefix ? prefix.slice(0, -1) : widget.id}`;
}
