// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * kitArrivals — pictures that entered the kit's folder and are not in the
 * grid YET (doc 92 §29).
 *
 * A picture reaches the grid in three steps: DocWatch sees the file, ingests
 * it, and the Theia pass derives its vector and thumbnail (debounced after
 * the last ingest). The grid lists only the last step, so between the drop in
 * the folder and the thumbnail there was nothing on screen, and nothing ever
 * refreshed the grid: the picture showed only after switching folders.
 *
 * This is the pure half: which DocWatch events count, and when an arrival is
 * settled. No imports: the panel and its tests share it.
 * @module kitArrivals
 */

/** What the Theia indexer derives (mirror of the core's THEIA_IMAGE_EXTENSIONS). */
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.tif', '.tiff', '.heic']);

/** Past this, an arrival stops spinning and says it is waiting: a spinner that never ends is a lie. */
export const ARRIVAL_STALE_MS = 5 * 60_000;

export interface Arrival {
  filePath: string;
  fileName: string;
  since: number;
}

export interface DocWatchLike {
  type: string;
  vaultId?: string;
  vaultName?: string;
  fileName?: string;
  filePath?: string;
}

export function isImageName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot >= 0 && IMAGE_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

/** Compares two paths the way Windows does: slashes and case aside. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Folds one DocWatch event into the arrivals of the vault being browsed.
 * A picture seen or ingested is ARRIVING; one that failed or left is not.
 * Returns the same array when nothing changes (no re-render).
 */
export function foldArrival(
  list: Arrival[], evt: DocWatchLike, vault: { workspaceId: string; name: string }, now: number,
): Arrival[] {
  const inVault = (!!evt.vaultId && evt.vaultId === vault.workspaceId) || (!!evt.vaultName && evt.vaultName === vault.name);
  if (!inVault || !evt.filePath || !evt.fileName || !isImageName(evt.fileName)) return list;
  const path = evt.filePath;
  const known = list.some(a => samePath(a.filePath, path));
  if (evt.type === 'detected' || evt.type === 'ingested' || evt.type === 'embedding') {
    return known ? list : [...list, { filePath: path, fileName: evt.fileName, since: now }];
  }
  if (evt.type === 'error' || evt.type === 'deleted' || evt.type === 'skipped') {
    return known ? list.filter(a => !samePath(a.filePath, path)) : list;
  }
  return list;
}

/** Drops the arrivals the grid now shows. Same array when none landed. */
export function settleArrivals(list: Arrival[], shownPaths: Array<string | null>): Arrival[] {
  if (list.length === 0) return list;
  const shown = shownPaths.filter((p): p is string => !!p);
  const next = list.filter(a => !shown.some(p => samePath(p, a.filePath)));
  return next.length === list.length ? list : next;
}
