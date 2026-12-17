// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSeenSearch — « Montre-moi » as a hook, for the explorer's Files tab and
 * the gallery's toolbar alike (doc 174 §8, lot 3). One copy of the call, its
 * timeout and its three answers; two copies would drift into two surfaces
 * that say different things about the same search.
 *
 * @module components/widgets/explorer/useSeenSearch
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { seenFromSearch, thumbUrl, withinFolder, type SeenState } from './explorerView';

const SEARCH_TIMEOUT_MS = 30_000;
const IDLE: { seen: SeenState; paths: string[] } = { seen: { state: 'idle' }, paths: [] };

interface Options {
  query: string;
  /** null = every active vault. */
  workspaceIds: string[] | null;
  /** Keep only results inside this folder (the explorer); null keeps them all (the gallery). */
  folder: string | null;
  mediaKey: string | null;
  /** The folder is outside memory: only the name can be searched, and the strip says so. */
  nameOnly: boolean;
  debounceMs: number;
}

export function useSeenSearch({ query, workspaceIds, folder, mediaKey, nameOnly, debounceMs }: Options): { seen: SeenState; paths: string[] } {
  const [out, setOut] = useState(IDLE);
  // A string, so a new array with the same ids is not a new search.
  const scope = workspaceIds ? workspaceIds.join('|') : '*';
  useEffect(() => {
    const q = query.trim();
    if (!q) { setOut(IDLE); return; }
    if (nameOnly) { setOut({ seen: { state: 'name-only' }, paths: [] }); return; }
    let alive = true;
    const ids = scope === '*' ? undefined : scope.split('|');
    const run = () => {
      setOut({ seen: { state: 'loading' }, paths: [] });
      withIpcTimeout(window.mnemo.theia.explorerSearch({ query: q, workspaceIds: ids }), 'theia.explorerSearch', SEARCH_TIMEOUT_MS)
        .then(res => {
          if (!alive) return;
          if (!res?.success || !res.data) { setOut({ seen: { state: 'error', code: res?.error ?? 'SEARCH_FAILED' }, paths: [] }); return; }
          setOut(seenFromSearch(
            res.data,
            folder ? (p) => withinFolder(p, folder) : () => true,
            (p) => (mediaKey ? thumbUrl(p, mediaKey, 192, null) : null),
          ));
        })
        .catch(err => {
          console.error('[Explorer] Montre-moi failed:', err);
          if (alive) setOut({ seen: { state: 'error', code: err instanceof Error ? err.message : String(err) }, paths: [] });
        });
    };
    const id = setTimeout(run, debounceMs);
    return () => { alive = false; clearTimeout(id); };
  }, [query, scope, folder, mediaKey, nameOnly, debounceMs]);
  return out;
}
