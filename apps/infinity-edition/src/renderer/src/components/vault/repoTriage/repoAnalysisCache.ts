// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * repoAnalysisCache — one repo analysis per folder per session (rule 15).
 *
 * The analysis walks the repo, so the reclassify card asks it once per folder,
 * and forgets it after a reclassification. Kept out of the component file so
 * that file exports a component only (Fast Refresh).
 *
 * @module components/vault/repoTriage/repoAnalysisCache
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';

const cache = new Map<string, Promise<RepoFolderAnalysis | null>>();
const keyOf = (path: string): string => path.replace(/\\/g, '/').toLowerCase();

/** The folder's analysis, or null when it is not a repo or could not be read. */
export function analyzeRepoOnce(path: string): Promise<RepoFolderAnalysis | null> {
  const key = keyOf(path);
  let p = cache.get(key);
  if (!p) {
    p = withIpcTimeout(window.mnemo.vault.analyzeRepoFolder(path), 'vault.analyzeRepoFolder', 25_000)
      .then(res => (res?.success && res.data?.isRepo ? res.data : null))
      .catch(err => {
        console.warn('[RECLASSIFY] analysis unavailable:', path, err);
        cache.delete(key);
        return null;
      });
    cache.set(key, p);
  }
  return p;
}

/** Forget one folder's analysis (after a reclassification changed what it means). */
export function forgetRepoAnalysis(path: string): void { cache.delete(keyOf(path)); }

/** Test seam: forget every cached analysis. */
export function clearRepoAnalysisCache(): void { cache.clear(); }
