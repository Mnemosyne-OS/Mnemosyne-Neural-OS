// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockTarget — which window a dock icon points at.
 *
 * Every dock icon names ONE widget id, but the chat is a family: the catalogue
 * row is `chat`, and every conversation spawned from the rail's +, the
 * new-chat shortcut or "open a chat about this node" is `chat-<timestamp>`.
 * The dock's active dot already knew that (NavBar.isActive); the click did
 * not — `toggleWidget('chat')` looked for the id `chat` alone, so with only
 * `chat-…` windows on the board the icon of a visibly OPEN chat spawned a
 * second one (field 2026-09-05), the exact behaviour the 2026-08-28 fix had
 * removed for the plain-id case.
 *
 * Pure, no React: the rule lives once, and the dot and the click read it.
 */

/** True for the catalogue chat and for every spawned conversation window. */
export function isChatWidgetId(id: string): boolean {
  return id === 'chat' || id.startsWith('chat-');
}

interface OpenCandidate {
  id: string;
  visible: boolean;
  zIndex?: number;
}

/**
 * The id of the open window a dock icon should take you to, or null when
 * none is open (the caller then opens/reveals one).
 *
 * For `chat` the answer is the TOPMOST visible chat: with several open, the
 * one you were last using is the one you meant. Any other id must match
 * exactly — `notes` is not `notes-something`, there is no such family.
 */
export function resolveOpenWidget(widgets: readonly OpenCandidate[], id: string): string | null {
  if (id !== 'chat') {
    return widgets.some(w => w.id === id && w.visible) ? id : null;
  }
  let best: OpenCandidate | null = null;
  for (const w of widgets) {
    if (!w.visible || !isChatWidgetId(w.id)) continue;
    if (!best || (w.zIndex ?? 0) > (best.zIndex ?? 0)) best = w;
  }
  return best?.id ?? null;
}
