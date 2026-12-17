// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * appFolder — the folder Mnemosyne OS gives each app for its own files
 * (doc 177 §12, Tony 2026-10-24: « un dossier pré-déclaré à l'intérieur du
 * système, ainsi tout est regroupé »).
 *
 *   <parent of the vault root>/Mnemosyne Apps/<app name>
 *
 * A sibling of the vault root, as `Mnemosyne Knowledge` is (doc 135 §6.6,
 * `suggestKnowledgeRoot`): never INSIDE the vault root, where the vault scan
 * would read an app's files as memory, and never inside the knowledge root,
 * which holds public packs. Pure: the bridge action reads the profile and
 * creates the folder.
 *
 * @module lib/appFolder
 */

/** The folder every app's own folder goes into, next to the vault root. */
export const APPS_DIR_NAME = 'Mnemosyne Apps';

/** Characters no Windows, macOS or Linux folder name may hold. */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;

/**
 * The app's folder name: its display name, cleaned; else the last part of
 * its id (`@mnemosyne-plugins/mnemo-budget` → `mnemo-budget`). Never empty,
 * never a dot name, never a path.
 */
export function appFolderName(displayName: unknown, pluginId: string): string {
  const clean = (s: string) => s.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 60);
  const fromName = typeof displayName === 'string' ? clean(displayName) : '';
  if (fromName) return fromName;
  const tail = clean(pluginId.slice(pluginId.lastIndexOf('/') + 1));
  return tail || 'app';
}

/**
 * A path RELATIVE to an app's folder, checked segment by segment, joined
 * with the folder's separator; or null. The same rules main applies to
 * `dialog:writeAppBytes` (`main/ipc/appFileBytes.ts`): no root, no drive, no
 * `.`/`..`, no reserved character, at most 8 segments, an extension from
 * `extensions`. Main re-checks what it writes; this guards the doors that
 * reach main through another channel (`dialog.printAppPdf`).
 */
export function appRelativePath(folder: string, rel: unknown, extensions: readonly string[]): string | null {
  if (typeof rel !== 'string' || !rel.trim() || rel.length > 400) return null;
  if (/^[\\/]/.test(rel) || /^[A-Za-z]:/.test(rel)) return null;
  const segments = rel.split(/[\\/]/);
  if (segments.length > 8) return null;
  for (const s of segments) {
    if (!s || s === '.' || s === '..' || /[<>:"|?*\u0000-\u001f]/.test(s) || /[. ]$/.test(s) || s.length > 120) return null;
  }
  const name = segments.at(-1);
  if (!name) return null;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!extensions.includes(ext)) return null;
  const sep = folder.includes('\\') ? '\\' : '/';
  return [folder.replace(/[\\/]+$/, ''), ...segments].join(sep);
}

/**
 * The app's folder, or null when there is no vault root to sit next to (the
 * onboarding is not finished) or the vault root is a drive root (no parent).
 * Joined with the separator the vault root already uses.
 */
export function appFolderPath(vaultRoot: unknown, folderName: string): string | null {
  if (typeof vaultRoot !== 'string' || !vaultRoot.trim()) return null;
  const root = vaultRoot.trim().replace(/[\\/]+$/, '');
  const sep = root.includes('\\') ? '\\' : '/';
  const cut = Math.max(root.lastIndexOf('\\'), root.lastIndexOf('/'));
  const parent = cut > 0 ? root.slice(0, cut) : '';
  // « C: » or « » : the vault root sits at a drive root, there is no parent to sit next to.
  if (!parent || /^[A-Za-z]:$/.test(parent)) return null;
  return [parent, APPS_DIR_NAME, folderName].join(sep);
}
