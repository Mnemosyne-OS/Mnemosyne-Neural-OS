// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutPage.test.tsx — the "What's new" row reopens the RUNNING version's notes
 * only.
 *
 * Main may hand over the newest notes the bundle carries when the running
 * version has none (the dev preview, doc 105), and names them with
 * `pageVersion`. About must not offer them under the current version number:
 * that is the app presenting another version's changes as its own. The guard
 * existed and no test held it (verifier pass, 2026-09-25): a mutant that
 * dropped `pageVersion === version` left every test green.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import AboutPage from './AboutPage';

const NO_NOTES = (en as { whatsNew: { aboutNoNotes: string } }).whatsNew.aboutNoNotes;

const page = { version: '1.6.0', title: 'The Assistant', locale: 'en', intro: '', sections: [] };

function statusAnswers(data: Record<string, unknown>): void {
  window.mnemo.whatsNew.status = vi.fn().mockResolvedValue({
    success: true,
    data: {
      seenVersion: null, show: false, pageLocale: 'en', folder: null, ...data,
    },
  });
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
});

describe('AboutPage — the "What\'s new" row', () => {
  it('offers the notes when they ARE the running version\'s', async () => {
    statusAnswers({ version: '1.6.0', page, pageVersion: '1.6.0' });
    render(<AboutPage />);
    expect(await screen.findByTestId('about-whats-new-open')).toBeTruthy();
  });

  it('🚨 never offers another version\'s notes under the running version', async () => {
    // Running 1.6.1, the bundle's newest notes are 1.6.0: named, never offered.
    statusAnswers({ version: '1.6.1', page, pageVersion: '1.6.0' });
    render(<AboutPage />);
    // The "no notes" line proves the answer was READ: an absence asserted
    // before it lands would pass on a page that never loaded.
    expect(await screen.findByText(NO_NOTES)).toBeTruthy();
    expect(screen.queryByTestId('about-whats-new-open')).toBeNull();
  });
});

describe('AboutPage — where to find us', () => {
  it('links the community it still has, and no longer the subreddit', async () => {
    statusAnswers({ version: '1.6.0', page, pageVersion: '1.6.0' });
    render(<AboutPage />);
    expect(await screen.findByLabelText('Discord')).toBeTruthy();
    expect(screen.queryByLabelText('Reddit')).toBeNull();
    expect(document.querySelector('a[href*="reddit.com"]')).toBeNull();
  });
});
