// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * focusedNodeRow — the graph node a chat was opened on lives in the chat's ROW.
 *
 * "Open a chat here" on the Neural Map spawns a `chat-<ts>` row carrying
 * `initialFocusedNode`, and that row is what the layout file persists. The
 * widget only READ it, at mount, into local state — so the ✕ on the badge
 * cleared the state and left the row untouched, and every remount (close then
 * reopen from the dock, a desktop switch, the next boot) put the node back
 * (field 2026-09-05: « même si je le supprime, il réapparaît tout le temps »).
 *
 * The row is the truth; clearing writes to the row.
 */

interface FocusedNodeRow {
  id: string;
  initialFocusedNode?: unknown;
}

/**
 * The same list with the node removed from row `id`.
 *
 * Returns the INPUT array when there is nothing to remove, so a caller can
 * skip the layout write (and the re-render) that a fresh array would trigger
 * for a change that did not happen.
 */
export function withoutFocusedNode<T extends FocusedNodeRow>(widgets: readonly T[], id: string): readonly T[] {
  const row = widgets.find(w => w.id === id);
  if (!row || row.initialFocusedNode === undefined) return widgets;
  return widgets.map(w => {
    if (w.id !== id) return w;
    const { initialFocusedNode: _dropped, ...rest } = w;
    return rest as T;
  });
}
