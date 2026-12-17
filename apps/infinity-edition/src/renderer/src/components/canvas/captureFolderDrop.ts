// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * captureFolderDrop — the pure half of « a FOLDER dropped on the plane »
 * (sweep G25, field 2026-09-05: « je peux pas envoyer un dossier complet »).
 *
 * A folder in a drop used to arrive as ONE `File` with no bytes; the file
 * reader failed into a console nobody reads and the screen said nothing.
 * The gesture Tony described instead: a dropped folder is not copied, it is
 * WATCHED — either by a new vault created for it, or by an existing vault
 * that adopts it as one more watched target (doc 79: standing consent per
 * path, and the drop IS the human gesture). No byte crosses the renderer,
 * which is also exit (b) of D5: a folder travels as a PATH.
 *
 * Lives in a `.ts` so `CanvasCapture.tsx` keeps exporting only a component
 * (Fast Refresh, [[fast-refresh-mixed-exports]]).
 */
import { filePathOf } from '../../lib/filePathOf';
import { THEIA_IMAGE_EXT_DOTTED } from '../../lib/imageExtensions';

export interface DroppedFolder {
  name: string;
  /**
   * The folder's path on disk, or `null` when the runtime gave none (read by
   * `filePathOf`: `webUtils.getPathForFile` through the preload, `File.path`
   * removed in Electron 32 as the fallback). A folder without a path cannot be
   * watched, and the screen SAYS so.
   */
  path: string | null;
}

export interface DropClassification {
  /** Plain files, in drop order — the existing capture doors take them. */
  files: File[];
  /** Directories, in drop order. */
  folders: DroppedFolder[];
}

/** The subset of DataTransfer this reads — a test can hand a plain object. */
export interface DropSource {
  files: ArrayLike<File> | null | undefined;
  items?: ArrayLike<{ webkitGetAsEntry?: () => { isDirectory: boolean } | null }> | null;
}

/**
 * Splits a drop into files and folders. A directory is only what the
 * runtime DECLARES one (`webkitGetAsEntry().isDirectory`): an empty file
 * with no type looks the same from `File` alone, and calling it a folder
 * would refuse a legitimate empty file with the wrong sentence.
 */
export function classifyDrop(dt: DropSource): DropClassification {
  const files = Array.from(dt.files ?? []);
  const items = dt.items ? Array.from(dt.items) : [];
  const out: DropClassification = { files: [], folders: [] };
  files.forEach((file, i) => {
    let isDir = false;
    try {
      isDir = items[i]?.webkitGetAsEntry?.()?.isDirectory === true;
    } catch (err) {
      // A runtime without the entries API: the item is a file, as before.
      console.warn('[captureFolderDrop] webkitGetAsEntry failed:', err);
    }
    if (!isDir) { out.files.push(file); return; }
    out.folders.push({ name: file.name, path: filePathOf(file) });
  });
  return out;
}

/**
 * The watched-target contract for an adopted folder: the capture types the
 * picker's « + Nouveau coffre » already declares (images, PDF, Markdown,
 * text), the same depth, enabled now, never synced yet (`lastSyncAt: null`
 * is what makes the watcher's first census count everything).
 */
export function folderWatchTarget(folderPath: string): {
  path: string; extensions: string[]; depth: number; enabled: boolean; lastSyncAt: null;
} {
  const exts = new Set<string>([...THEIA_IMAGE_EXT_DOTTED, '.pdf', '.md', '.txt']);
  return { path: folderPath, extensions: [...exts].sort(), depth: 5, enabled: true, lastSyncAt: null };
}

export interface AdoptableVault {
  id: string;
  displayName: string;
  absolutePath: string;
}

interface TreeNodeLike {
  manifest?: {
    id?: unknown;
    displayName?: unknown;
    absolutePath?: unknown;
    appSandbox?: unknown;
  };
  children?: unknown;
}

/**
 * The vaults that may adopt a folder, flattened from `vault.scanTree()`.
 * App sandboxes are left out (an app's vault is the app's, doc 58); a node
 * without a path on disk cannot be given a target and is skipped — never
 * shown as a row that would fail on click.
 */
export function flattenAdoptable(nodes: unknown): AdoptableVault[] {
  const out: AdoptableVault[] = [];
  const visit = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const n of list as TreeNodeLike[]) {
      const m = n?.manifest;
      if (m && !m.appSandbox
        && typeof m.id === 'string' && typeof m.displayName === 'string'
        && typeof m.absolutePath === 'string' && m.absolutePath.length > 0) {
        out.push({ id: m.id, displayName: m.displayName, absolutePath: m.absolutePath });
      }
      visit(n?.children);
    }
  };
  visit(nodes);
  return out;
}

/** The last path segment, for the default vault name of a dropped folder. */
export function folderBaseName(folderPath: string, fallback = 'Captures'): string {
  return folderPath.split(/[\\/]/).filter(Boolean).pop() ?? fallback;
}
