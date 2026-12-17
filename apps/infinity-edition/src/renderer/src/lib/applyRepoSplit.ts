// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * applyRepoSplit — creates the vaults of a repo split (doc 204 §3.6).
 *
 * 1. The parent vault, holding no folder.
 * 2. Each child through `createWatchedVault`, under the parent, with its
 *    target and its motors.
 * 3. A child that fails: the children already made and the parent are undone
 *    (`deleteDocs: false`, never the person's files), and the error goes up.
 *
 * 🚨 `vault:create` is idempotent: a parent name that already holds a vault
 * answers THAT vault. Rolling it back would delete the person's memory, so a
 * parent that was not born in this call is `NAME_TAKEN`, and nothing is
 * created or undone.
 *
 * @module lib/applyRepoSplit
 */
import { withIpcTimeout } from './ipcTimeout';
import { createWatchedVault } from './createWatchedVault';
import { emitVaultTreeChanged } from './vaultEvents';
import type { RepoSplitPlan } from './repoSplitPlan';

/** How far in the past a manifest's birth may sit and still be "this call's". */
const BORN_NOW_SLACK_MS = 60_000;

export interface ApplyRepoSplitOptions {
  plan: RepoSplitPlan;
  /** The vault the split hangs under; absent = the workspace root. */
  under?: { id: string; absolutePath: string };
  /**
   * A vault the person just created for this folder: it IS the parent, so no
   * empty level sits above the split (review T4). Never undone by a rollback.
   */
  into?: { id: string; absolutePath: string; name: string };
  now?: () => number;
}

export interface AppliedRepoSplit {
  parent: { id: string; absolutePath: string; name: string };
  children: Array<{ key: string; id: string; absolutePath: string }>;
}

async function undo(path: string): Promise<void> {
  try {
    await withIpcTimeout(window.mnemo.vault.delete({ path, deleteDocs: false }), 'vault.delete');
  } catch (err) {
    console.warn('[REPO-TRIAGE] rollback failed (orphan vault left):', path, err);
  }
}

/**
 * Applies a plan. Throws `NO_WORKSPACE_ROOT`, `NAME_TAKEN`, or the first
 * refusal a child met (`TARGET_OVERLAP`, a create error…).
 */
/**
 * Creates the vaults of a split: the parent (or `into`), then each child with
 * its target and motors; a refused child undoes what this call made.
 */
export async function applyRepoSplit(opts: ApplyRepoSplitOptions): Promise<AppliedRepoSplit> {
  const now = opts.now ?? Date.now;
  const started = now();
  if (opts.into) return applyChildren(opts, { ...opts.into }, false, started);
  let parentDir = opts.under?.absolutePath;
  if (!parentDir) {
    const cfg = await withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
    parentDir = cfg?.rootPath;
    if (!parentDir) throw new Error('NO_WORKSPACE_ROOT');
  }

  const created = await withIpcTimeout(window.mnemo.vault.create({
    parentDir, parentId: opts.under?.id ?? null,
    displayName: opts.plan.parent.name,
    type: 'DEV', color: '#7c8ce0', icon: opts.plan.parent.icon,
    spineMotors: opts.plan.parent.spineMotors,
  }), 'vault.create');
  if (created?.success === false || !created?.manifest?.absolutePath) {
    throw new Error(created?.error ?? 'vault:create failed');
  }
  const m = created.manifest;
  const bornAt = m.createdAt ? Date.parse(m.createdAt) : Number.NaN;
  const bornNow = Number.isFinite(bornAt) && bornAt >= started - BORN_NOW_SLACK_MS;
  if (!bornNow || m.displayName !== opts.plan.parent.name || m.id === opts.under?.id) {
    // An existing vault answered: it is the person's, never ours to undo.
    throw new Error('NAME_TAKEN');
  }
  const parent = { id: m.id, absolutePath: m.absolutePath, name: m.displayName };
  return applyChildren(opts, parent, true, started);
}

/** Creates the children under `parent`; `ownsParent` = this call made it, so a rollback removes it too. */
async function applyChildren(
  opts: ApplyRepoSplitOptions,
  parent: AppliedRepoSplit['parent'],
  ownsParent: boolean,
  started: number,
): Promise<AppliedRepoSplit> {
  const children: AppliedRepoSplit['children'] = [];
  try {
    for (const child of opts.plan.children) {
      const made = await createWatchedVault({
        name: child.name, target: child.target, type: 'DEV', icon: child.icon,
        color: '#7c8ce0', caller: 'REPO-TRIAGE', parent, startedAt: started, spineMotors: child.spineMotors,
        ...(child.lexicalOnly ? { lexicalOnly: true } : {}),
      });
      children.push({ key: child.key, ...made });
    }
  } catch (err) {
    for (const c of [...children].reverse()) await undo(c.absolutePath);
    if (ownsParent) await undo(parent.absolutePath);
    emitVaultTreeChanged({ reason: 'deleted' });
    throw err;
  }
  emitVaultTreeChanged({ reason: 'created' });
  return { parent, children };
}
