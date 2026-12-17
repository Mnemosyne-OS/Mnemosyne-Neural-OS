// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Vault-tree change broadcast.
 *
 * `mnemo:vaultWeightsChanged` already told every surface that a vault's WEIGHT
 * moved, but nothing said that the SET of vaults itself had changed: creating a
 * vault in the Pad left the chat's scope picker showing the list it had read at
 * mount, and the only way to see the new vault was to close and reopen the
 * widget. The list is not the chat's to own — any surface that mutates the tree
 * (create, delete, protection, promotion) announces it here, and every reader
 * re-reads. Vault CONTENT (ingest, emptying) is not a tree change and is not
 * broadcast here — the map keeps its own reload gesture for that.
 *
 * Emitters must NOT emit from inside a handler of this event: readers reload,
 * they never re-broadcast.
 *
 * @module lib/vaultEvents
 */

/** Window event name — one string, so a listener can never drift from an emitter. */
export const VAULT_TREE_CHANGED = 'mnemo:vaultTreeChanged';

/** What changed, for readers that can act on less than a full reload. */
export interface VaultTreeChange {
  /**
   * Which kind of mutation happened. `promoted` covers both origins of the same
   * act (a provisional vault promoted, an app sandbox unlocked): the vault stops
   * being walled and ENTERS the neural map and the dream layer — which is why
   * that reader cares about it and the scope picker does not.
   */
  reason: 'created' | 'deleted' | 'protection' | 'promoted' | 'lexicalOnly' | 'dreamExcluded'
    /** [ORG-SERVER] The organisation server was connected, refreshed or disconnected (doc 271). */
    | 'orgServer';
  /** Vault id when known ('created' only has it once the main process answers). */
  vaultId?: string;
}

/**
 * Announces that the vault tree changed (a vault was created, deleted, or had
 * its protection level changed).
 *
 * @param change - What happened, for readers that can use it
 */
export function emitVaultTreeChanged(change: VaultTreeChange): void {
  window.dispatchEvent(new CustomEvent(VAULT_TREE_CHANGED, { detail: change }));
}

/**
 * Subscribes to vault-tree changes.
 *
 * @param handler - Called with the change detail on every broadcast
 * @returns Unsubscribe function — call it from the effect cleanup
 */
export function onVaultTreeChanged(handler: (change: VaultTreeChange) => void): () => void {
  const listener = (e: Event) => {
    const detail = (e as CustomEvent).detail as VaultTreeChange | undefined;
    handler(detail ?? { reason: 'created' });
  };
  window.addEventListener(VAULT_TREE_CHANGED, listener);
  // [REPO-DOOR] Main announces vaults it created itself (an agent's repo split,
  // doc 204 §10) with the mount push: the tree must hear those too.
  const offMounted = window.mnemo?.vault?.onAllMounted?.(() => handler({ reason: 'created' }));
  return () => {
    window.removeEventListener(VAULT_TREE_CHANGED, listener);
    offMounted?.();
  };
}
