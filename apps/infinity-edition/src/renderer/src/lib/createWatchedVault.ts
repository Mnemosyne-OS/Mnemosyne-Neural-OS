// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * createWatchedVault — a new vault that reads one folder, in one gesture.
 *
 * Every « + New vault » next to a destination picker does the same three
 * steps: create the vault, give it the folder to watch, and undo the creation
 * if the folder is refused. The recipe was written twice inside CanvasCapture
 * (send to a new vault, watch a dropped folder) and the recorder's batches
 * needed it a third time (doc 112 §13). A third copy is how three copies stop
 * agreeing about the rollback, so it lives here.
 *
 * 🚨 The rollback removes OUR seconds-old vault and never the person's files
 * (`deleteDocs: false`): an orphaned vault with no folder would make the retry
 * create a same-name twin, and the folder belongs to the person.
 *
 * @module lib/createWatchedVault
 */
import { withIpcTimeout } from './ipcTimeout';
import { emitVaultTreeChanged } from './vaultEvents';

/** The folder the new vault watches, in `vault.setDocWatch`'s own shape. */
export interface WatchedFolder {
  path: string;
  extensions: string[];
  depth: number;
  enabled: boolean;
  lastSyncAt: null;
  /** Globs the target skips (a repo split's Code target skips the docs). */
  ignore?: string[];
  /** Feeds the git motor only, no file watched (doc 204 §3.4). */
  gitOnly?: boolean;
}

export interface CreateWatchedVaultOptions {
  name: string;
  target: WatchedFolder;
  /** How the vault looks in the tree. Defaults to the capture vault's look. */
  type?: string;
  color?: string;
  icon?: string;
  /** Who is asking, for the console line a failed rollback leaves. */
  caller: string;
  /**
   * Watch the new vault's OWN folder instead of `target.path` (which is then
   * ignored): for a gesture where choosing a folder means nothing to the
   * person, such as a series of phone photos (doc 176 §16).
   */
  watchOwnFolder?: boolean;
  /**
   * Create it as a SUB-vault of this one (its folder inside the parent's,
   * doc 164 §5.0: a subject under COURS). Absent: a root vault, as before.
   */
  parent?: { id: string; absolutePath: string };
  /** Motors instead of the type's defaults (doc 204 §3.4: git in one vault only). */
  spineMotors?: string[];
  /** Born words-only, no vector ever computed (doc 84 §17; a repo's Code vault). */
  lexicalOnly?: boolean;
  /** When the caller's gesture began: a child born before it already existed. Default: now. */
  startedAt?: number;
  /**
   * [PROVISIONAL] Born walled: out of the chat's « all », out of the dream and
   * the neural map, until the person promotes it (doc 58). An import's vault
   * starts this way (doc 118 §19).
   */
  provisional?: boolean;
}

/**
 * Create the vault and attach its folder. Answers the vault's path.
 *
 * @throws `NO_WORKSPACE_ROOT`, whatever `vault.create` refused with (`EMPTY_SLUG`
 *   for a name with no [a-z0-9]), `NAME_TAKEN` when a sub-vault's folder name
 *   already holds ANOTHER vault (« Droit (L1) » and « Droit L1 » share one
 *   folder, and `vault:create` answers the existing one: attaching the folder
 *   to it would give one vault two subjects), or `TARGET_OVERLAP` when the
 *   folder is inside (or holds) one another vault already reads — each caller
 *   says that one in its own words.
 */
export async function createWatchedVault(opts: CreateWatchedVaultOptions): Promise<{ absolutePath: string; id: string }> {
  const startedAt = opts.startedAt ?? Date.now();
  let parentDir = opts.parent?.absolutePath;
  if (!parentDir) {
    const cfg = await withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
    parentDir = cfg?.rootPath;
    if (!parentDir) throw new Error('NO_WORKSPACE_ROOT');
  }
  const created = await withIpcTimeout(window.mnemo.vault.create({
    parentDir, parentId: opts.parent?.id ?? null,
    displayName: opts.name,
    type: opts.type ?? 'CREATIVE',
    color: opts.color ?? '#7c8ce0',
    icon: opts.icon ?? '🌐',
    ...(opts.spineMotors ? { spineMotors: opts.spineMotors } : {}),
    ...(opts.lexicalOnly ? { lexicalOnly: true } : {}),
    ...(opts.provisional ? { provisional: true } : {}),
  }), 'vault.create');
  if (created?.success === false || !created?.manifest?.absolutePath) {
    throw new Error(created?.error ?? 'vault:create failed');
  }
  const absolutePath = created.manifest.absolutePath;
  // An answer that is not the vault just asked for: nothing was created, so nothing is rolled back.
  if (opts.parent && (created.manifest.id === opts.parent.id || created.manifest.displayName !== opts.name)) {
    throw new Error('NAME_TAKEN');
  }
  // A child whose manifest is older than this call is a vault that already
  // existed (vault:create reuses one): it is the person's, never ours to undo
  // (doc 204 review T1). Absent createdAt: an older manifest shape, judged as before.
  const bornAt = created.manifest.createdAt ? Date.parse(created.manifest.createdAt) : Number.NaN;
  if (opts.parent && Number.isFinite(bornAt) && bornAt < startedAt - 60_000) {
    throw new Error('NAME_TAKEN');
  }
  const target = opts.watchOwnFolder ? { ...opts.target, path: absolutePath } : opts.target;
  const dw = await withIpcTimeout(window.mnemo.vault.setDocWatch(absolutePath, target), 'vault.setDocWatch');
  if (dw?.success === false) {
    try {
      await withIpcTimeout(window.mnemo.vault.delete({ path: absolutePath, deleteDocs: false }), 'vault.delete');
    } catch (rollbackErr) {
      console.warn(`[${opts.caller}] rollback failed (orphan vault left):`, rollbackErr);
    }
    throw new Error(dw.error ?? 'setDocWatch failed');
  }
  emitVaultTreeChanged({ reason: 'created' });
  return { absolutePath, id: created.manifest.id };
}
