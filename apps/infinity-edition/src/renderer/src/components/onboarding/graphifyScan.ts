// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * graphifyScan — the projects graphify already mapped, as the onboarding and
 * Settings › Connectors ask main for them (doc 208 §5.11).
 *
 * - The folders the person pointed at (« where your projects live ») are kept
 *   in browser storage: a per-machine convenience read again by Connectors,
 *   never the record of what is watched (DocWatch's config is). Main adds the
 *   watched folders itself and fences every picked one below the home folder.
 * - `useGraphifyScan` says each of the three states (loading, error, data) and
 *   drops an answer that arrives after the screen is gone.
 * - What to show when nothing is found lives here once: the two commands, and
 *   graphify's credit and repository. ⛔ Never `graphify install`, `graphify
 *   claude install` or `graphify hook install`: they write into the person's
 *   agent config and git hooks (doc 208 §5.8).
 *
 * @module components/onboarding/graphifyScan
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../lib/ipcTimeout';

export const GRAPHIFY_REPO_URL = 'https://github.com/Graphify-Labs/graphify';
export const GRAPHIFY_INSTALL_COMMAND = 'pip install graphifyy';
export const GRAPHIFY_EXTRACT_COMMAND = 'graphify extract . --code-only';

/** Main answers within 15 s (rule 9); this ceiling only catches a main that never answers. */
const SCAN_CEILING_MS = 18_000;
const ROOTS_KEY = 'mnemo:graphify_roots';

type ScanAnswer = Awaited<ReturnType<Window['mnemo']['connectors']['graphifyProjects']>>;
export type GraphifyScanData = NonNullable<ScanAnswer['data']>;
export type GraphifyProject = GraphifyScanData['projects'][number];

export type GraphifyScanState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'done'; data: GraphifyScanData };

/** The folders the person pointed at, oldest first. */
export function readGraphifyRoots(): string[] {
  try {
    const raw = localStorage.getItem(ROOTS_KEY);
    const v = raw ? JSON.parse(raw) as unknown : null;
    return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : [];
  } catch (err) {
    console.warn('[graphifyScan] picked folders unreadable:', err);
    return [];
  }
}

function writeRoots(list: string[]): string[] {
  try {
    localStorage.setItem(ROOTS_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn('[graphifyScan] could not keep the picked folders:', err);
  }
  return list;
}

export function addGraphifyRoot(path: string): string[] {
  const list = readGraphifyRoots();
  return writeRoots(list.includes(path) ? list : [...list, path]);
}

export function removeGraphifyRoot(path: string): string[] {
  return writeRoots(readGraphifyRoots().filter((p) => p !== path));
}

/**
 * The scan of the watched folders plus `roots`, again whenever `roots` change
 * or `rescan` is called.
 */
export function useGraphifyScan(roots: string[]): { state: GraphifyScanState; rescan: () => void } {
  const [state, setState] = useState<GraphifyScanState>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const rootsKey = JSON.stringify(roots);
  const rootsRef = useRef(roots);
  rootsRef.current = roots;

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    withIpcTimeout(window.mnemo.connectors.graphifyProjects(rootsRef.current), 'connectors.graphifyProjects', SCAN_CEILING_MS)
      .then((res) => {
        if (!alive) return;
        if (res.success && res.data) setState({ status: 'done', data: res.data });
        else setState({ status: 'error', error: res.error ?? 'SCAN_FAILED' });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        console.error('[graphifyScan] scan failed:', err);
        setState({ status: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, [rootsKey, tick]);

  const rescan = useCallback(() => setTick((n) => n + 1), []);
  return { state, rescan };
}

/**
 * How a project's age is said. `stale: null` is « unknown », never « up to
 * date »: a folder outside git, or a date that could not be read, proves nothing.
 */
export function graphifyAgeKey(stale: boolean | null): 'behind' | 'current' | 'unknown' {
  return stale === true ? 'behind' : stale === false ? 'current' : 'unknown';
}
