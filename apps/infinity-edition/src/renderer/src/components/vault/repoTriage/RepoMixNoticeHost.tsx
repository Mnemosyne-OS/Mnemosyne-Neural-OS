// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoMixNoticeHost — raises the notice for vaults that ingested a git repo
 * whole, once per session (doc 204 §11).
 *
 * Mounted by App on the primary window, once the profile exists and the boot
 * splash is gone, next to the What's new host. It waits a moment after boot
 * (the vaults mount first), never opens over another modal (it waits for the
 * What's new window to close), asks main's census once, and shows the notice
 * only for the vaults the person did not dismiss for good. The notice itself
 * is lazy: this host is in the boot graph, the window is not.
 *
 * @module components/vault/repoTriage/RepoMixNoticeHost
 */
import { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { closedForAnotherWindow, WHATS_NEW_CLOSED_EVENT } from '../../whatsNew/whatsNewModel';
import {
  dismissForever, isLaterThisSession, laterThisSession, readDismissed, vaultsToRaise, type NoticeVault,
} from './repoMixNoticeModel';

const RepoMixNoticeModal = lazyWithRetry(() => import('./RepoMixNoticeModal'), { name: 'RepoMixNoticeModal' });

/** How long after boot the census starts: the vaults mount first. */
export const NOTICE_DELAY_MS = 12_000;
/** The census walks only the repos that can be mixed; it still gets a deadline. */
const CENSUS_TIMEOUT_MS = 90_000;

/** Another modal on screen (What's new, onboarding): the notice waits for it. */
function otherModalOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

export default function RepoMixNoticeHost({ delayMs = NOTICE_DELAY_MS }: { delayMs?: number }): JSX.Element | null {
  const [vaults, setVaults] = useState<NoticeVault[] | null>(null);

  useEffect(() => {
    if (isLaterThisSession()) return undefined;
    let alive = true;
    let waiting = false;

    const ask = async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.vault.mixedRepoVaults(), 'vault.mixedRepoVaults', CENSUS_TIMEOUT_MS);
        if (!alive) return;
        if (!res?.success) {
          // CORE_OUTDATED and the rest: no notice, said once in the console.
          console.warn('[repo-mix-notice] census unavailable:', res?.error);
          return;
        }
        const raise = vaultsToRaise((res.vaults ?? []) as NoticeVault[], readDismissed());
        if (raise.length > 0) setVaults(raise);
      } catch (err) {
        console.warn('[repo-mix-notice] census failed:', err);
      }
    };

    const onClosed = (e: Event) => {
      if (closedForAnotherWindow(e)) return;
      if (waiting) { waiting = false; void ask(); }
    };
    window.addEventListener(WHATS_NEW_CLOSED_EVENT, onClosed);
    const timer = setTimeout(() => {
      if (otherModalOpen()) { waiting = true; return; }
      void ask();
    }, delayMs);

    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(WHATS_NEW_CLOSED_EVENT, onClosed);
    };
  }, [delayMs]);

  if (!vaults) return null;
  return (
    <ErrorBoundary fallbackLabel="RepoMixNotice" surface="repo-triage:mix-notice"><Suspense fallback={null}>
      <RepoMixNoticeModal
        vaults={vaults}
        onNever={dismissForever}
        onClose={() => { laterThisSession(); setVaults(null); }}
      />
    </Suspense></ErrorBoundary>
  );
}
