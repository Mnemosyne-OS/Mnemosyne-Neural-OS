// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent.crash.test.tsx — one settings page failing is one page.
 *
 * Twenty-four pages here are lazy chunks behind a single `<Suspense>`. Before
 * 2026-09-12 the nearest boundary was the one around the whole window, so a
 * Profile chunk that did not arrive took the sidebar, the other twenty-three
 * pages and the window with it. That is the same failure Notes hit one level
 * up, in the largest cluster of lazy chunks in the app.
 *
 * The seam, not the pieces: mounted for real, with one page's module made to
 * reject, asserting that the navigation the human needs in order to leave the
 * broken page is still on screen.
 *
 * ⚠️ The harness owns the error WORDING (vitest replaces the error of a
 * rejecting `vi.mock` factory with its own), so this file says nothing about
 * which buttons the card carries. That rule is proven in
 * components/ui/ErrorBoundary.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { setLang } from '../../i18n/useI18n';

// 'setup' is the page SettingsContent opens on when the setup list is not done,
// and 'profile' is its other opening page. Both are mocked so the test does not
// depend on which one the store picks.
vi.mock('./pages/SetupTodoPage', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: SetupTodoPage.tsx')));
vi.mock('./pages/ProfilePage', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: ProfilePage.tsx')));

function mount() {
  // The window-level boundary, kept in the tree exactly so the test can assert
  // it is never the one that catches.
  return render(
    <ErrorBoundary fallbackLabel="Settings" surface="widget:settings">
      <SettingsContent onClose={() => {}} onReset={() => {}} />
    </ErrorBoundary>,
  );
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

describe('a settings page whose chunk never arrives', () => {
  it('🚨 leaves the sidebar standing, and never reaches the window boundary', async () => {
    await act(async () => { mount(); });
    await waitFor(() => {
      expect(document.querySelector('[data-error-boundary]')).toBeTruthy();
    });

    // The card is the PAGE's, not the window's. Without this the crash screen
    // replaced everything and there was no way back to another page.
    expect(document.querySelector('[data-error-boundary="Settings"]')).toBeNull();

    // And the way out is still on screen. The sidebar's close control, by its
    // label rather than its text: the title beside it renders "Settings",
    // which is also what the window boundary would call itself.
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });

  it('🚨 picking another page clears the card, with no reload', async () => {
    // The boundary sits INSIDE the keyed motion.div, so changing the page
    // unmounts it and mounts a fresh one. Move it one level out and the crash
    // screen would outlive the page that caused it: every other page would
    // look broken too, and only a window reload would clear it.
    await act(async () => { mount(); });
    await waitFor(() => expect(document.querySelector('[data-error-boundary]')).toBeTruthy());

    await act(async () => { fireEvent.click(screen.getByLabelText('Shortcuts')); });

    await waitFor(() => expect(document.querySelector('[data-error-boundary]')).toBeNull());
  });
});
