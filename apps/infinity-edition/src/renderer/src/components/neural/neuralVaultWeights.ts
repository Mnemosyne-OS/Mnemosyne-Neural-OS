// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralVaultWeights — how the neural map reads an attention broadcast.
 *
 * The attention (`mnemo:vaultWeightsChanged`, see `lib/vaultAttention`) travels
 * in two spellings because the two sides of the app hold two different vault
 * identifiers, and they are not interchangeable:
 *
 *  - `byId`   is keyed by the MANIFEST id — a UUID. It is what the config file
 *             and `vault:setWeights` take, and what every other surface reads.
 *  - `byName` is keyed by the DISPLAY NAME. It exists for this map alone,
 *             because a graph node carries `vaultId = SubVault.workspaceId`,
 *             and a WorkspaceId is a normalized absolute PATH
 *             (`toWorkspaceId('/Users/x/alpha')`), never a UUID.
 *
 * 🚨 So a `byId` map cannot be translated here: looking a node's `vaultId` up in
 * `byId` compares a path against UUID keys and misses every time. The previous
 * code did exactly that and then ASSIGNED the empty result, which did not merely
 * lose the new weight — `hasVaultFilter` is `Object.keys(weights).length > 0`,
 * so an empty map turns the whole filter OFF and un-mutes every vault the human
 * had already muted, while the engine keeps honouring the mute. The map then
 * contradicts what actually answers, on the one control whose entire subject is
 * which vaults answer.
 *
 * The rule this module states instead: a broadcast this map cannot read leaves
 * the previous answer standing. Stale is wrong; wiped is wrong AND invisible.
 */

/** The shape `lib/vaultAttention` broadcasts. Both halves are optional here
 *  because this map must survive an emitter that sends only one. */
export interface AttentionDetail {
  byId?: Record<string, number>;
  byName?: Record<string, number>;
}

export type WeightsUpdate =
  /** A readable broadcast: these weights REPLACE the current ones. */
  | { kind: 'replace'; weights: Record<string, number> }
  /** Nothing this map can key on. `reason` is logged, never swallowed. */
  | { kind: 'keep'; reason: string };

/**
 * Decides what the neural map should do with an attention broadcast.
 *
 * Pure on purpose: the destructive case was invisible precisely because it lived
 * inside a `useEffect` closure with no name and no test.
 */
export function readAttentionBroadcast(detail: AttentionDetail | undefined): WeightsUpdate {
  if (!detail) return { kind: 'keep', reason: 'broadcast carried no detail' };

  if (detail.byName) {
    return { kind: 'replace', weights: detail.byName };
  }

  if (detail.byId) {
    return {
      kind: 'keep',
      reason:
        'broadcast carried byId only — the graph keys weights by vault display name ' +
        '(a node holds a WorkspaceId path, not a manifest UUID), so this map cannot ' +
        'translate it. Previous weights kept rather than cleared.',
    };
  }

  return { kind: 'keep', reason: 'broadcast carried neither byId nor byName' };
}
