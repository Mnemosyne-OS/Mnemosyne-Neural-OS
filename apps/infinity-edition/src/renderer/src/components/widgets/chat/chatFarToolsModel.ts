// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatFarToolsModel — the pure half of the icons under the chat's orb seen
 * from afar (doc 59 §6.11): which scope and which thinking mode a short press
 * moves to, and what a fresh conversation is.
 *
 * Kept out of the hook (Fast Refresh: a .tsx exports a component or a hook,
 * never plain values beside it).
 *
 * @module widgets/chat/chatFarToolsModel
 */
import { SCOPE_AUTO, SCOPE_OFF, scopeModeOf, type ScopeMode } from './chatScopeSelection';
import { THINKING_MODES, type ThinkingMode } from './thinkingModes';

/**
 * The three scopes a far view can set, in the order a short press walks them.
 * A hand-picked set of vaults is not among them: picking vaults needs the
 * list, and the list is read zoomed in. A short press on a hand-picked set
 * goes back to the first, the way the vaults' far view already overwrites a
 * hand-tuned mix (doc 59 §6.8).
 */
export const FAR_SCOPES = ['all', 'auto', 'off'] as const;
export type FarScope = typeof FAR_SCOPES[number];

/** The stored selection a far scope writes (the same values the scope pill writes). */
export function scopeIdsFor(scope: FarScope): string[] {
  if (scope === 'auto') return [SCOPE_AUTO];
  if (scope === 'off') return [SCOPE_OFF];
  return [];
}

/** Where a short press goes from the current selection. */
export function nextFarScope(ids: string[]): FarScope {
  const mode: ScopeMode = scopeModeOf(ids);
  const i = FAR_SCOPES.indexOf(mode as FarScope);
  return i < 0 ? 'all' : FAR_SCOPES[(i + 1) % FAR_SCOPES.length] ?? 'all';
}

/** The next thinking mode, in the rail's order (ChatQuickRail cycles the same way). */
export function nextThinkingMode(current: ThinkingMode): ThinkingMode {
  const ids = THINKING_MODES.map(m => m.id);
  const i = ids.indexOf(current);
  return ids[(i + 1) % ids.length] ?? 'balanced';
}

/**
 * Nothing the person said is in it yet: only the greeting, or nothing. A new
 * conversation from here would change nothing they could see, so the icon says
 * so instead of doing it.
 */
export function isFreshConversation(messages: ReadonlyArray<{ role: string }>): boolean {
  return !messages.some(m => m.role === 'user');
}
