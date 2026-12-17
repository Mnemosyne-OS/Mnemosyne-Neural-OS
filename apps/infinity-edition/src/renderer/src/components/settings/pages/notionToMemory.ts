// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notionToMemory — one press puts a Notion import folder into memory (doc 197).
 *
 * Tony, 2026-11-03: choosing a vault, then a folder, then a dialog was « 10
 * milliards de clics ». The Notion panel now offers one button: the folder the
 * import wrote into is watched by the vault named « Notion », created in the
 * workspace root the first time (same channel and defaults as « New vault »),
 * reused every time after.
 *
 * - The watch rule is the vault panel's own defaults (Markdown and the files
 *   an export carries, depth deep enough for a database's rows and `_files`).
 * - No standing auto-approve rule: a large first wave still asks the person,
 *   the governance gate of every watched folder (docwatch-engine).
 * - A refusal comes back as a CODE (`NO_VAULT_ROOT`, `NO_WORKSPACE_ROOT`,
 *   `VAULT_CREATE_FAILED`, `TARGET_OVERLAP`, …) for the screen to say, never a
 *   throw past the caller.
 * - 2026-11-14 (connectors-notion-stored-promise): the folder can be KEPT by
 *   the vault without being WATCHED (main writes the manifest, then the
 *   watcher does not start). That comes back as `ok` with `watchError`, so the
 *   screen never says « watches » when nothing does.
 *
 * @module settings/pages/notionToMemory
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';
import { linkableVaults } from './importDoorsModel';
import type { VaultTreeNode } from './vault/vaultTypes';

/** The vault a Notion import goes into. Its name, as the person sees it. */
export const NOTION_VAULT_NAME = 'Notion';
/** Its look, the same wherever it is born (here, or the onboarding's vault step). */
export const NOTION_VAULT_COLOR = '#9aa0a6';
export const NOTION_VAULT_ICON = '📓';

/** The vault named « Notion », whatever its case. */
export const isNotionVaultName = (name: string): boolean => name.trim().toLowerCase() === NOTION_VAULT_NAME.toLowerCase();

/** What the export folder holds (Markdown pages, attachments). */
const EXTENSIONS = ['.md', '.txt', '.pdf', '.docx', '.xlsx', '.pptx', '.csv'];
/** Root › database folder › row, and `_files` beside a page: 5 leaves room. */
const DEPTH = 5;

export type NotionToMemoryResult =
  /** `watchError`: the vault keeps the folder, but watching it did not start (main's reason). */
  | { ok: true; vaultName: string; created: boolean; watchError?: string }
  | { ok: false; error: string; detail?: string };

/**
 * Whether a refusal of `vault.scanTree` means « no vault folder is set on this
 * machine ». main answers that case with the sentence `No vault root
 * configured`, not with a code (the other vault channels say `NO_VAULT_ROOT`):
 * both are read here, so the screen can say it in the person's language with
 * the way to Vaults instead of printing main's English line
 * (connectors-no-vault-pointer, 2026-11-14).
 */
export function isNoVaultRootError(error: string | null | undefined): boolean {
  if (!error) return false;
  const e = error.trim();
  return e === 'NO_VAULT_ROOT' || /^no vault root configured\.?$/i.test(e);
}

/**
 * Whether a refusal of `vault.scanTree` means « a vault folder IS set, and it
 * cannot be read »: profile.json that does not parse, or a root on a drive that
 * is not there. Since the main-side pass of 2026-11-14 (doc 169 §11.7) main
 * says these with their own codes instead of « No vault root configured »,
 * which sent the person to a setup they had already done.
 */
export function isUnreadableVaultRootError(error: string | null | undefined): boolean {
  return error === 'VAULT_ROOT_UNREADABLE' || error === 'PROFILE_UNREADABLE';
}

/**
 * The locale key that says a vault-root refusal of `vault.scanTree` in words,
 * or null for any other error (shown as it came).
 */
export function vaultRootErrorKey(error: string | null | undefined): string | null {
  if (isNoVaultRootError(error)) return 'connectors.notionNoRoot';
  if (isUnreadableVaultRootError(error)) return 'connectors.vaultRootUnread';
  return null;
}

/** Watch `dir` from the « Notion » vault, creating that vault when missing. */
export async function putNotionFolderInMemory(dir: string): Promise<NotionToMemoryResult> {
  try {
    const tree = await withIpcTimeout(window.mnemo.vault.scanTree(), 'vault.scanTree');
    if (!tree.success) {
      if (isNoVaultRootError(tree.error)) return { ok: false, error: 'NO_VAULT_ROOT' };
      // A folder set but unreadable: the code the page already words as such.
      if (isUnreadableVaultRootError(tree.error)) return { ok: false, error: 'NO_WORKSPACE_ROOT' };
      return { ok: false, error: 'VAULTS_UNREAD', detail: tree.error };
    }
    const existing = linkableVaults(tree.nodes as VaultTreeNode[]).find(
      (v) => isNotionVaultName(v.name),
    );

    let vaultDir: string;
    let vaultName: string;
    let created = false;
    if (existing) {
      vaultDir = existing.manifest.absolutePath;
      vaultName = existing.name;
    } else {
      const cfg = await withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig');
      const parentDir = (cfg as { rootPath?: string } | null)?.rootPath;
      // The tree was read, so a vault folder IS set: no config here means that
      // folder is missing or unreadable (a drive unplugged, its
      // `.mnemosyne/config.json` gone), never « not set up yet ».
      if (!parentDir) return { ok: false, error: 'NO_WORKSPACE_ROOT' };
      const res = await withIpcTimeout(
        window.mnemo.vault.create({ parentDir, parentId: null, displayName: NOTION_VAULT_NAME, type: 'CUSTOM', color: NOTION_VAULT_COLOR, icon: NOTION_VAULT_ICON }),
        'vault.create',
      );
      if (!res?.success || !res.manifest?.absolutePath) return { ok: false, error: 'VAULT_CREATE_FAILED', detail: res?.error };
      vaultDir = res.manifest.absolutePath;
      vaultName = res.manifest.displayName;
      created = true;
      emitVaultTreeChanged({ reason: 'created' });
    }

    const set = await withIpcTimeout(
      window.mnemo.vault.setDocWatch(vaultDir, { path: dir, extensions: EXTENSIONS, depth: DEPTH, enabled: true, lastSyncAt: null }),
      'vault.setDocWatch',
    );
    if (!set?.success) {
      const overlap = (set as { overlapPath?: string } | undefined)?.overlapPath;
      return { ok: false, error: set?.error ?? 'WATCH_FAILED', detail: overlap ?? set?.watchError };
    }
    // Saved in the manifest, but the live watcher did not attach (DocWatch not
    // started, the vault not mounted, the watcher refused): main says why.
    if (set.watchError) {
      console.warn('[Notion] folder kept by the vault but not watched:', set.watchError);
      return { ok: true, vaultName, created, watchError: set.watchError };
    }
    return { ok: true, vaultName, created };
  } catch (err) {
    console.error('[Notion] putting the folder in memory failed:', err);
    return { ok: false, error: 'WATCH_FAILED', detail: err instanceof Error ? err.message : String(err) };
  }
}
