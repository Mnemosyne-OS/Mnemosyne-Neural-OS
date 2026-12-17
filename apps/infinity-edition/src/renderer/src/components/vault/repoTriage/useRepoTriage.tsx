// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRepoTriage — the gate every "add a folder" door passes before
 * `vault.setDocWatch` (doc 204 §3.1).
 *
 *   const triage = useRepoTriage();
 *   const outcome = await triage.ask(folder, { under });
 *   if (outcome.kind === 'cancel' || outcome.kind === 'split') return;
 *   // 'ordinary': the door's own path, unchanged
 *   ...
 *   return <>{door}{triage.modal}</>;
 *
 * A folder that is not a git repo answers `ordinary` without showing anything.
 * A repo opens the modal and nothing is written until the person answers.
 * A core too old to analyse (`CORE_OUTDATED`) answers `ordinary` with a
 * console line: every folder would otherwise meet an error screen.
 *
 * The modal itself is lazy: the doors sit in the boot graph, the modal mounts
 * only on a repo.
 *
 * @module components/vault/repoTriage/useRepoTriage
 */
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { AppliedRepoSplit } from '../../../lib/applyRepoSplit';

const RepoTriageModal = lazyWithRetry(() => import('./RepoTriageModal'), { name: 'RepoTriageModal' });

export type RepoTriageOutcome =
  | { kind: 'ordinary' }
  | { kind: 'cancel' }
  | { kind: 'split'; applied: AppliedRepoSplit };

export interface RepoTriageAskOptions {
  /** The vault the split hangs under; absent = the workspace root. */
  under?: { id: string; absolutePath: string };
  /** A vault just created for this folder: it becomes the parent itself (review T4). */
  into?: { id: string; absolutePath: string; name: string };
}

/** The modal's input: an analysis, or the error that replaced it. */
export type RepoTriageState =
  | { phase: 'loading'; folder: string }
  | { phase: 'error'; folder: string; error: string }
  | { phase: 'ready'; folder: string; analysis: RepoFolderAnalysis };

/** How long a folder may take to answer before the reading line shows. */
const LOADING_SHOW_DELAY_MS = 400;

interface Pending {
  resolve: (o: RepoTriageOutcome) => void;
  options: RepoTriageAskOptions;
}

export function useRepoTriage(): {
  ask: (folder: string, options?: RepoTriageAskOptions) => Promise<RepoTriageOutcome>;
  modal: JSX.Element | null;
} {
  const [state, setState] = useState<RepoTriageState | null>(null);
  const pending = useRef<Pending | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // A door that unmounts mid-question leaves nothing waiting forever.
      pending.current?.resolve({ kind: 'cancel' });
      pending.current = null;
    };
  }, []);

  const finish = useCallback((outcome: RepoTriageOutcome) => {
    const p = pending.current;
    pending.current = null;
    if (mounted.current) setState(null);
    p?.resolve(outcome);
  }, []);

  const ask = useCallback(async (folder: string, options: RepoTriageAskOptions = {}): Promise<RepoTriageOutcome> => {
    // One question at a time: an earlier one still open is answered "cancel".
    pending.current?.resolve({ kind: 'cancel' });
    const outcome = new Promise<RepoTriageOutcome>(resolve => { pending.current = { resolve, options }; });
    const showLoading = setTimeout(() => {
      if (mounted.current && pending.current) setState({ phase: 'loading', folder });
    }, LOADING_SHOW_DELAY_MS);
    let res: Awaited<ReturnType<typeof window.mnemo.vault.analyzeRepoFolder>> | null = null;
    let failure: string | null = null;
    try {
      res = await withIpcTimeout(window.mnemo.vault.analyzeRepoFolder(folder), 'vault.analyzeRepoFolder', 25_000);
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(showLoading);
    }
    if (!pending.current) return outcome; // superseded or unmounted while reading
    if (res?.success && res.data) {
      if (!res.data.isRepo) finish({ kind: 'ordinary' });
      else if (mounted.current) setState({ phase: 'ready', folder, analysis: res.data });
      return outcome;
    }
    const error = failure ?? res?.error ?? 'UNKNOWN';
    if (error === 'CORE_OUTDATED') {
      console.warn('[REPO-TRIAGE] analysis unavailable (core dist predates doc 204): ordinary path');
      finish({ kind: 'ordinary' });
      return outcome;
    }
    console.warn('[REPO-TRIAGE] analysis failed:', folder, error);
    if (mounted.current) setState({ phase: 'error', folder, error });
    return outcome;
  }, [finish]);

  const modal = state ? (
    <ErrorBoundary fallbackLabel="RepoTriageModal" surface="repo-triage:door"><Suspense fallback={null}>
      <RepoTriageModal
        state={state}
        under={pending.current?.options.under}
        into={pending.current?.options.into}
        onSplit={applied => finish({ kind: 'split', applied })}
        onOrdinary={() => finish({ kind: 'ordinary' })}
        onCancel={() => finish({ kind: 'cancel' })}
      />
    </Suspense></ErrorBoundary>
  ) : null;

  return { ask, modal };
}
