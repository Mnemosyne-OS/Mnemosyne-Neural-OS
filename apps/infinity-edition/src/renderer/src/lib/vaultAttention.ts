// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The attention — the one number that says which vaults answer.
 *
 * It has two editors now: the Vaults pad (a slider, a solo, mute-all) and the
 * chat's scope pill. 🚨 The human's rule is that neither owns the truth, the
 * surface they touched LAST does — which is only enforceable if there is a
 * single stored fact for both to write. This module is the way to write it, so
 * that "write it" means the same thing on both sides: persist through
 * `vault:setWeights`, then tell every open surface in the same breath.
 *
 * ⚠️ `vault:setWeights` REPLACES the persisted file. Callers pass the whole map
 * (see `attentionFromScope`) — a partial one drops the vaults it does not
 * mention, and they come back at 100 on the next boot.
 */

/** The event every surface reading the attention listens to. */
export const VAULT_WEIGHTS_EVENT = 'mnemo:vaultWeightsChanged';

export interface AttentionBroadcast {
  /** vaultId → 0-100. The map the core and the config file take. */
  byId: Record<string, number>;
  /** displayName → 0-100, for the surfaces keyed on the name (the neural map). */
  byName: Record<string, number>;
}

/**
 * Persists the attention and broadcasts it.
 *
 * Optimistic on purpose: the UI moves with the human's gesture and a failed
 * write is LOGGED rather than swallowed — the weight then holds for the session
 * and comes back at its old value next boot, which is the pre-existing
 * behaviour of this channel, not a new failure mode.
 */
export function publishAttention({ byId, byName }: AttentionBroadcast): void {
  window.mnemo.vault.setWeights(byId)
    .then(res => {
      if (!res?.success) console.error('[Attention] vault:setWeights refused:', res?.error);
    })
    .catch(err => console.error('[Attention] could not write the attention:', err));
  window.dispatchEvent(new CustomEvent(VAULT_WEIGHTS_EVENT, { detail: { byId, byName } }));
}

/**
 * Takes an attention decided somewhere else and tells this window about it.
 *
 * The capture browser's Ask panel is the first editor of this number that does
 * NOT live here: it runs from main, so it applies and persists the attention
 * itself and pushes the result. Without this bridge the pad, the chat pill and
 * the neural map would go on showing the attention as it was until a reload —
 * two surfaces disagreeing about one stored fact, which is exactly what the
 * single fact exists to prevent.
 *
 * 🚨 Dispatch only, never persist. What arrives here is already on disk; a
 * write-back would be a second writer racing the first for no reason. That is
 * also why this is not `publishAttention` with a flag: the two do different
 * things and a boolean between them is how the wrong one gets called.
 *
 * Returns an unsubscriber. Armed once at boot, so a surface mounted later still
 * receives the push that arrived before it existed — the surfaces read the
 * attention on mount anyway, so nothing is lost either way.
 */
export function startAttentionBridge(): () => void {
  const off = window.mnemo?.vault?.onWeightsChanged?.((next: AttentionBroadcast) => {
    if (!next || typeof next !== 'object') return;
    window.dispatchEvent(new CustomEvent(VAULT_WEIGHTS_EVENT, {
      detail: { byId: next.byId ?? {}, byName: next.byName ?? {} },
    }));
  });
  if (!off) {
    // An older preload, or a window with no bridge. Said once rather than
    // swallowed: the symptom is a pad that goes stale, which reads as a bug in
    // the pad.
    console.warn('[Attention] no bridge from main — an attention set elsewhere will not reach this window until it reloads');
    return () => {};
  }
  return off;
}
