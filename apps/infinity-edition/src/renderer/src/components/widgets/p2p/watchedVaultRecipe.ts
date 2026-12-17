// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * watchedVaultRecipe — « son propre coffre », the capture picker's recipe
 * (doc 87), shared by the archive (lot 6) and the replicated vault (lot 7).
 *
 * The human has already chosen the FOLDER the vault will watch. Then, in
 * order: the vault is created under the workspace root, its watcher is set
 * on that folder (`.md` + `.txt`), and a watcher that cannot be set rolls the
 * seconds-old vault back so a retry does not make a twin. The Vault Pad is
 * told. Nothing else is written here — the caller writes into the folder.
 *
 * Throws by name (`NO_WORKSPACE_ROOT`, the create or watch error) so the
 * caller's refusal line can carry it.
 */
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';

export interface WatchedVaultInput {
  displayName: string;
  /** The folder the human picked; the vault watches it. */
  folder: string;
  color?: string;
  icon?: string;
}

/** Returns the new vault's workspaceId (its absolute path). */
export async function createWatchedVault(input: WatchedVaultInput): Promise<string> {
  const cfg = await window.mnemo.vault.getConfig();
  const root = cfg?.rootPath;
  if (!root) throw new Error('NO_WORKSPACE_ROOT');
  const created = await window.mnemo.vault.create({
    parentDir: root, parentId: null, displayName: input.displayName,
    type: 'CREATIVE', color: input.color ?? '#22d3ee', icon: input.icon ?? '⇄',
  });
  const manifest = (created as { manifest?: { absolutePath?: string } }).manifest;
  if (created?.success === false || !manifest?.absolutePath) throw new Error(created?.error ?? 'vault:create failed');
  const dw = await window.mnemo.vault.setDocWatch(manifest.absolutePath, {
    path: input.folder, extensions: ['.md', '.txt'], depth: 5, enabled: true, lastSyncAt: null,
  });
  if (dw?.success === false) {
    try {
      await window.mnemo.vault.delete({ path: manifest.absolutePath, deleteDocs: false });
    } catch (rollbackErr) {
      console.warn('[watchedVaultRecipe] rollback of the new vault failed (orphan vault left):', rollbackErr);
    }
    throw new Error(dw.error ?? 'setDocWatch failed');
  }
  // The Vault Pad and the pickers learn about it now, not at the next boot.
  emitVaultTreeChanged({ reason: 'created' });
  return manifest.absolutePath;
}
