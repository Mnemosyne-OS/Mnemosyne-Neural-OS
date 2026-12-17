// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BugReportProvider.crash.test.tsx — the provider wraps the whole app, so its
 * own failure may not be the app's.
 *
 * This one is the worst case of the 2026-09-12 audit. The provider sits above
 * the canvas boundary and below nothing at all: until the root boundary landed,
 * a throw in here found no boundary anywhere and React unmounted the root, so
 * a modal chunk that did not arrive turned the whole window BLANK. Not a crash
 * screen. Nothing.
 *
 * The static guard (lazyBoundaryDrift) can only see that this file mentions a
 * boundary. What it cannot see is whether the boundary wraps the modal and not,
 * say, the children. That is this file's job, and it is the reason it exists
 * rather than trusting the grep.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import BugReportProvider from './BugReportProvider';
import { useBugReport } from './bugReportContext';
import { setLang } from '../../i18n/useI18n';

// The modal's chunk never arrives.
vi.mock('./BugReportModal', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: BugReportModal.tsx')));

/** The app, and a gesture asking for the report the moment it mounts. */
function AppThatAsks() {
  const bugReport = useBugReport();
  useEffect(() => { bugReport.open({ surface: 'canvas', title: 'Spatial Canvas' }); }, [bugReport]);
  return <div data-testid="the-app">the whole app</div>;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  document.body.innerHTML = '';
});

describe('the report modal whose chunk never arrives', () => {
  it('🚨 leaves the app it wraps standing', async () => {
    await act(async () => { render(<BugReportProvider><AppThatAsks /></BugReportProvider>); });

    // The failure has happened by now: the boundary logged it.
    await waitFor(() => {
      const logged = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls
        .some(c => String(c[0]).startsWith('[ErrorBoundary]'));
      expect(logged).toBe(true);
    });

    // And the app is still there. Before the containment, this assertion is
    // what the blank window failed.
    expect(screen.getByTestId('the-app')).toBeTruthy();

    // Silent by choice: the modal is an overlay, and a crash card rendered at
    // this position would land under the app. The journal above is the only
    // trace, which the comment at the call site says out loud.
    expect(document.querySelector('[data-error-boundary]')).toBeNull();
  });
});
