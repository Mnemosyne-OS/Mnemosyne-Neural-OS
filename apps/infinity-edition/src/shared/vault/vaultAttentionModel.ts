// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vault/vaultAttentionModel.ts — the attention's arithmetic, in ONE place.
 *
 * The attention (vaultId → 0-100) is the single stored fact that says which
 * vaults answer. Its rule — « neither surface owns the truth, the one the human
 * touched LAST does » (doc 77 §8) — only holds while every editor computes the
 * same map from the same gesture. It had three editors, all in the renderer:
 * the Vaults pad, the chat's scope pill and Settings › Vaults. The capture
 * browser's Ask panel is the fourth and the first one main drives, and main
 * cannot import a renderer module.
 *
 * So the arithmetic moved here and the renderer's `attentionFromScope` is now a
 * thin wrapper over it. Not copied: copied is how the panel would come to mute
 * a vault differently from the pill on the same machine, which is the exact
 * failure the single stored fact exists to prevent.
 *
 * Pure — no Electron, no fs, no vaultManager. Imported by the renderer too
 * (same direction as `selfHostedUrl.ts`), so it must stay that way.
 *
 * @module vault/vaultAttentionModel
 */

/**
 * What a vault nobody ever tuned is worth.
 *
 * 🚨 100, never 0. An absent weight means "never touched", and reading it as
 * silence would mute every vault on a machine whose file does not exist yet.
 */
export const ATTENTION_FULL = 100;

/**
 * The attention of ONE vault, from the freshest fact available.
 *
 * 🪤 The weight wins over the state. A vault list is rebuilt by an async scan
 * while the weights land on the broadcast itself, so between a click and that
 * scan there is a window where the list still carries the OLD state. The state
 * only stands in for a vault the weight map never mentioned.
 */
export function attentionOf(
  weight: number | undefined,
  state?: string,
): number {
  if (typeof weight === 'number' && Number.isFinite(weight)) return weight;
  return state === 'SUSPENDED' ? 0 : ATTENTION_FULL;
}

/** Whether this vault answers — the only question the weight is asked. */
export function answersNow(weight: number | undefined, state?: string): boolean {
  return attentionOf(weight, state) > 0;
}

export interface AttentionVault {
  id: string;
  /** Optional: only consulted for a vault the weight map does not mention. */
  state?: string;
}

/**
 * The attention that makes exactly `answering` answer, written over the one
 * that exists.
 *
 * ⚠️ The FULL map is returned on purpose: `vault:setWeights` REPLACES the
 * persisted file, so a partial map drops every vault it does not mention and
 * they all come back at 100 on the next boot.
 *
 * A vault that stays in keeps its own value — a hand-tuned 70/30 survives a
 * third vault joining the scope. One coming back from mute gets 100: it was
 * ticked, it has to answer, and there is no other number to give it.
 *
 * @param answering - The ids that must answer, or `null` for "all of them".
 */
export function attentionForAnswering(
  answering: ReadonlySet<string> | null,
  vaults: readonly AttentionVault[],
  weights: Record<string, number>,
): Record<string, number> {
  const next: Record<string, number> = { ...weights };
  for (const v of vaults) {
    const current = attentionOf(weights[v.id]);
    const answers = answering ? answering.has(v.id) : true;
    next[v.id] = answers ? (current > 0 ? current : ATTENTION_FULL) : 0;
  }
  return next;
}

/** What the attention is reading right now — counts and ids, never a label. */
export interface AttentionSpread {
  total: number;
  /** The ids that answer, in the order the vaults were given. */
  answering: string[];
  /** How many do not. `total - answering.length`, kept for the reader. */
  muted: number;
}

/**
 * Splits a vault list by the attention.
 *
 * 🚨 Counts, never names. An install with 1200 vaults must not put 1197 names
 * anywhere to say that three are muted — the count is the whole message, and
 * the names are one window away in the pad that owns them.
 */
export function attentionSpread(
  vaults: readonly AttentionVault[],
  weights: Record<string, number>,
): AttentionSpread {
  const answering = vaults.filter(v => answersNow(weights[v.id], v.state)).map(v => v.id);
  return { total: vaults.length, answering, muted: vaults.length - answering.length };
}
