// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BugReportProvider — one bug-report modal for the whole window.
 *
 * Mounted once, near the root, so every widget shell can offer the control
 * without any of them owning a dialog. Two of them open at once is impossible by
 * construction: there is one target, and opening replaces it.
 *
 * @module components/feedback/BugReportProvider
 */
import { Suspense, useCallback, useMemo, useState, type ReactNode } from 'react';
import { BugReportContext, type BugReportApi, type BugReportTarget } from './bugReportContext';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';

/**
 * The dialog opens on a gesture most sessions never make, and until 2026-09-06
 * it was in the first paint of every window. The PROVIDER is what has to be
 * mounted everywhere; the modal is a surface, and a surface behind a gesture
 * belongs behind a lazy boundary — the rule `bootImportsDrift` exists to hold.
 */
const BugReportModal = lazyWithRetry(() => import('./BugReportModal'), { name: 'BugReportModal' });

/**
 * Mounts the bug-report modal for every window below it. Without a provider the
 * report button is ABSENT, never greyed out (doc 101 §3.2).
 */
export default function BugReportProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [target, setTarget] = useState<BugReportTarget | null>(null);

  const open = useCallback((next: BugReportTarget) => { setTarget(next); }, []);
  const close = useCallback(() => { setTarget(null); }, []);

  // Stable, because it travels into the memoised widget layer: a fresh object
  // here would re-render every open window on any render of this provider.
  const api = useMemo<BugReportApi>(() => ({ available: true, open }), [open]);

  return (
    <BugReportContext.Provider value={api}>
      {children}
      {target && (
        // No fallback: the chunk arrives in a few milliseconds and a spinner
        // flashing under a dialog that is about to open is worse than nothing.
        <Suspense fallback={null}>
          {/* This provider wraps the WHOLE app, so a throw in here had no
              boundary under the root and took everything with it. Contained,
              and drawing nothing: the modal is an overlay, and a crash card
              rendered at this DOM position would land under the app.
              ⚠️ The price is a "Report a problem" that does nothing when its
              own chunk is the thing that failed. Named, not solved. */}
          <ErrorBoundary fallbackLabel="BugReportModal" surface="shell:bug-report" wrapFallback={() => null}>
            <BugReportModal target={target} onClose={close} />
          </ErrorBoundary>
        </Suspense>
      )}
    </BugReportContext.Provider>
  );
}
