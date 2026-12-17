// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * applyVaultReclassify — reclassifies a vault that already ingested a whole
 * repo (doc 204 §8).
 *
 * 1. The Code and Git children are created under the old vault, each through
 *    `createWatchedVault` (Code words-only, Git with the git motor alone).
 * 2. Only then `vault:reclassifyRepo` makes the old vault let go: git leaves
 *    its motors, its target keeps the docs, its code sources are forgotten.
 *
 * The new vaults exist BEFORE anything leaves the old one, so a failure leaves
 * duplicates for a moment, never a loss. A refusal at either step undoes the
 * children made by this call (`deleteDocs: false`) and throws.
 *
 * @module lib/applyVaultReclassify
 */
import { withIpcTimeout } from './ipcTimeout';
import { createWatchedVault } from './createWatchedVault';
import { emitVaultTreeChanged } from './vaultEvents';
import { RECLASSIFY_REFUSED_BEFORE_WRITE, type ReclassifyPlan } from './repoSplitPlan';

/**
 * The channel writes the manifest and rewires the watcher; the deletions run
 * in the background (doc 204 §12). The deadline covers the rewire (main bounds
 * it at 60 s), with room.
 */
const RECLASSIFY_TIMEOUT_MS = 120_000;

export interface ApplyVaultReclassifyOptions {
  plan: ReclassifyPlan;
  vault: { id: string; absolutePath: string };
  /** The old vault's target on the repo. */
  targetPath: string;
}

export interface AppliedVaultReclassify {
  children: Array<{ key: string; id: string; absolutePath: string }>;
  /** The old vault lets go of its code and commits in the background (doc 204 §12). */
  background: boolean;
}

async function undo(path: string): Promise<void> {
  try {
    await withIpcTimeout(window.mnemo.vault.delete({ path, deleteDocs: false }), 'vault.delete');
  } catch (err) {
    console.warn('[RECLASSIFY] rollback failed (orphan vault left):', path, err);
  }
}

/** Makes the children, then lets the old vault go; see the module doc for the order and the rollback rule. */
export async function applyVaultReclassify(opts: ApplyVaultReclassifyOptions): Promise<AppliedVaultReclassify> {
  const children: AppliedVaultReclassify['children'] = [];
  const rollback = async () => {
    for (const c of [...children].reverse()) await undo(c.absolutePath);
    emitVaultTreeChanged({ reason: 'deleted' });
  };
  try {
    for (const child of opts.plan.children) {
      const made = await createWatchedVault({
        name: child.name, target: child.target, type: 'DEV', icon: child.icon, color: '#7c8ce0',
        caller: 'RECLASSIFY', parent: opts.vault, spineMotors: child.spineMotors,
        ...(child.lexicalOnly ? { lexicalOnly: true } : {}),
      });
      children.push({ key: child.key, ...made });
    }
  } catch (err) {
    await rollback();
    throw err;
  }

  // 🚨 The children are undone only when main refused BEFORE writing anything.
  // A failure after the write (or a timeout, state unknown) may already have
  // narrowed the old vault: undoing the children then would lose the code.
  // Duplicates are recoverable; a loss is not.
  const res = await withIpcTimeout(window.mnemo.vault.reclassifyRepo({
    vaultDir: opts.vault.absolutePath,
    targetPath: opts.targetPath,
    keepExtensions: opts.plan.keepExtensions,
    forgetExtensions: opts.plan.forgetExtensions,
    removeGit: opts.plan.removeGit,
  }), 'vault.reclassifyRepo', RECLASSIFY_TIMEOUT_MS);
  if (!res?.success) {
    const error = res?.error ?? 'reclassifyRepo failed';
    if (RECLASSIFY_REFUSED_BEFORE_WRITE.has(error)) await rollback();
    else console.warn('[RECLASSIFY] failed after the old vault may have changed; new vaults kept:', error);
    throw new Error(error);
  }
  emitVaultTreeChanged({ reason: 'created' });
  return { children, background: res.data?.background === true };
}
