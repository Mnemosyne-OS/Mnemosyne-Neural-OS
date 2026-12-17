// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultFarModel — the pure half of the vault window's distance view.
 *
 * Split out of VaultFar.tsx for the reason `vaultTileUtils` exists: a module
 * that exports both a component AND plain values is refused by React Fast
 * Refresh, so every save anywhere above it reloaded the whole Pad. The rules
 * live here, the drawing lives there, and this half needs no DOM to be tested.
 *
 * @module widgets/vault/vaultFarModel
 */

export interface VaultFarItem {
  id: string;
  name: string;
  /** Chronicles held. `null` = not measured yet — renders '—', never 0. */
  count: number | null;
  /** The walled-off sandbox of an installed app (doc 58). Listed last. */
  isApp: boolean;
  /**
   * The colour this vault is drawn in everywhere else — its own if the human
   * picked one, its family's otherwise (`vaultAccent`). The badge wears it, so
   * the vault that is answering is recognised across the board before it is
   * read.
   */
  accent: string;
}

/**
 * Where answers are currently coming from.
 *
 * `mixed` and `muted` exist so the selector never has to pretend: the Pad's own
 * slider can put the weights in a shape neither preset describes, and a control
 * that showed "All vaults" while three of them sit at 30 would be lying about
 * what the next answer will read.
 */
export type AttentionState =
  | { kind: 'all' }
  | { kind: 'solo'; id: string }
  | { kind: 'mixed' }
  | { kind: 'muted' }
  | { kind: 'unknown' };

/**
 * Reads the weights back into the state the selector shows.
 *
 * A vault with no stored weight counts as 100 — "never touched" is the Pad's
 * own default, and treating a missing entry as 0 would report a muted board to
 * anyone who has never opened the panel.
 */
export function attentionState(
  items: readonly VaultFarItem[],
  weights: Record<string, number>,
): AttentionState {
  if (items.length === 0) return { kind: 'unknown' };
  const vals = items.map(i => ({ id: i.id, w: weights[i.id] ?? 100 }));
  if (vals.every(v => v.w === 100)) return { kind: 'all' };
  if (vals.every(v => v.w === 0)) return { kind: 'muted' };
  const live = vals.filter(v => v.w > 0);
  // One vault answering and the rest silent IS solo, whatever the dial says
  // that one sits at — 60/0/0 is still "only this one".
  if (live.length === 1 && live[0]) return { kind: 'solo', id: live[0].id };
  return { kind: 'mixed' };
}

/**
 * The user's own vaults first, app sandboxes after.
 *
 * Not a sort by size: the counts arrive from a poll, and an order that depends
 * on them would rearrange the menu under the cursor as the numbers land.
 */
export function orderForFar(items: VaultFarItem[]): VaultFarItem[] {
  return [...items.filter(i => !i.isApp), ...items.filter(i => i.isApp)];
}

/** What a count reads as. `null` is an absence, and absence is not zero. */
export function countText(count: number | null): string {
  return count === null ? '—' : String(count);
}

/**
 * What the selector wears: a VAULT, or a word about the dial.
 *
 * The distinction is the whole honesty rule of this control (§6.8) and it is
 * also what decides the colour — a vault brings its own, a state gets none,
 * because a state is not a place you can be. Returning the two cases as
 * separate shapes means the badge cannot paint a state in a colour by
 * accident, where a nested ternary in the render would let it.
 */
export type SelectorLabel =
  | { kind: 'vault'; vault: VaultFarItem }
  | { kind: 'state'; key: string };

export function selectorLabel(
  state: AttentionState,
  items: readonly VaultFarItem[],
  loading: boolean,
): SelectorLabel {
  if (loading) return { kind: 'state', key: 'vaultWidget.far.loading' };
  if (items.length === 0) return { kind: 'state', key: 'vaultWidget.emptyTitle' };
  if (state.kind === 'all') return { kind: 'state', key: 'vaultWidget.far.all' };
  if (state.kind === 'muted') return { kind: 'state', key: 'vaultWidget.far.muted' };
  if (state.kind === 'solo') {
    const vault = items.find(v => v.id === state.id);
    // A solo verdict naming a vault the list does not carry is not a name we
    // can show: it falls back to the honest word rather than to an empty badge.
    if (vault) return { kind: 'vault', vault };
  }
  return { kind: 'state', key: 'vaultWidget.far.mixed' };
}
