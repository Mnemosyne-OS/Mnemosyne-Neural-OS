// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './src/App';
import { ErrorBoundary } from './src/components/ui/ErrorBoundary';
import { applyStoredTheme } from './src/theme/useTheme';
import { installErrorCapture } from './src/lib/errorCapture';
import { lazyWithRetry } from './src/lib/lazyWithRetry';
import { isCaptureRewindWindow, isCaptureVeilWindow, isFloatingOrbWindow, isPrimaryShellWindow, isSentinelWindow } from './src/lib/shellWindow';
import { restoreDeskPrefsAtBoot } from './src/lib/deskPrefs';
import { bootOnce } from './src/lib/bootOnce';
import { getDisplayId } from './src/hooks/useLayoutPersistence';
import './src/styles/globals.css';

// Before anything renders, so a crash during the first paint is caught too —
// that is precisely the failure nobody can describe afterwards.
installErrorCapture();

// Dev builds only: `await mnemoBench.explorerSearch()` in DevTools runs the
// doc 174 §8.1 bench. The dynamic import keeps it out of the boot graph and,
// with the DEV branch removed, out of a packaged build.
if (import.meta.env.DEV) {
  void import('./src/lib/explorerSearchBench')
    .then(m => m.installExplorerSearchBench())
    .catch(err => console.warn('[bench] explorer search bench not installed:', err));
}

/**
 * The orb taken out of Mnemosyne (doc 156) loads this same page with
 * `?orb=float` and draws the orb alone: no title bar, no board, no singletons.
 * Its own chunk, so the shell never pays for it.
 */
const FloatingOrbApp = lazyWithRetry(() => import('./src/components/shell/floatingOrb/FloatingOrbApp'), { name: 'FloatingOrbApp' });
/** The Sentinel screen of a display with no board window (doc 152 §21.7): its own chunk too. */
const SentinelWindowApp = lazyWithRetry(() => import('./src/components/canvas/guard/SentinelWindowApp'), { name: 'SentinelWindowApp' });
/** The veil of a screen capture (doc 220): its own chunk, the shell never pays for it. */
const CaptureVeilApp = lazyWithRetry(() => import('./src/components/captures/CaptureVeilApp'), { name: 'CaptureVeilApp' });
/** The hidden recorder of the capture rewind (doc 220 §9): its own chunk too. */
const CaptureRewindApp = lazyWithRetry(() => import('./src/components/captures/CaptureRewindApp'), { name: 'CaptureRewindApp' });

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found in index.html');
const rootElement: HTMLElement = rootEl;
/**
 * The last boundary, and until 2026-09-12 the missing one.
 *
 * App mounts three boundaries INSIDE itself (plugin, canvas, onboarding) and
 * nothing around what it renders beside them: the title bar, the bug-report
 * provider, the toasts, the card stack. React unmounts the whole root when a
 * throw finds no boundary, so a failure in any of those did not produce a
 * crash screen, it produced a BLANK WINDOW — no message, no reload button, no
 * way to file the report, and nothing on screen to describe afterwards.
 *
 * It catches what the inner three do not, and it is deliberately outside
 * BugReportProvider, so it still works when the provider is what failed. The
 * price is that its screen has no report control (absent, not dead), and
 * `installErrorCapture` above has the crash in the journal either way.
 */
function render(): void {
  // Theme must be applied here: useTheme.tsx is otherwise only reached through
  // the lazy-loaded Appearance settings chunk, long after first paint.
  applyStoredTheme();
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <ErrorBoundary fallbackLabel="Mnemosyne" surface="shell">
        {isFloatingOrbWindow()
          ? <Suspense fallback={null}><FloatingOrbApp /></Suspense>
          : isSentinelWindow()
            ? <Suspense fallback={null}><SentinelWindowApp /></Suspense>
            : isCaptureVeilWindow()
              ? <Suspense fallback={null}><CaptureVeilApp /></Suspense>
              : isCaptureRewindWindow()
                ? <Suspense fallback={null}><CaptureRewindApp /></Suspense>
              : <App />}
      </ErrorBoundary>
    </React.StrictMode>
  );
}

/**
 * The desk settings localStorage lost come back from the layout file BEFORE
 * the first render (doc 194), so every hook reads them on mount. Only the
 * primary window: a cartridge window would wait for a file that is not its
 * own, and a second display would keep a second, diverging copy. The others
 * share the storage the primary restores, and send no copy (main keeps it).
 */
// 🚨 Once per page: a hot re-run of this entry mounted a second App on the same
// container and cost Tony 8 of his 9 desktops on 2026-11-02 (lib/bootOnce).
bootOnce(import.meta.hot?.data, () => {
  if (!isPrimaryShellWindow() || !window.mnemo?.layout?.get) {
    render();
  } else {
    void restoreDeskPrefsAtBoot(() => window.mnemo.layout.get(getDisplayId())).finally(render);
  }
}, () => window.location.reload());
