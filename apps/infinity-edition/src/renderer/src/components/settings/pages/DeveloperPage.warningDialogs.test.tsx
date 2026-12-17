// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DeveloperPage.warningDialogs.test.tsx — the warning dialogs, shown on demand.
 *
 * The real page, one press per dialog. What matters beyond "it opens": a
 * preview accepted here must leave no trace, or opening the orb's text from
 * the Developer page would count as the person's acceptance.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DeveloperPage from './DeveloperPage';
import { ORB_CONSENT_KEY } from '../../shell/voice/orbConsentModel';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('the warning dialogs row', () => {
  it('shows the orb text as it is asked, and accepting it records nothing', () => {
    render(<DeveloperPage />);
    fireEvent.click(screen.getByTestId('dev-warning-orb'));
    const accept = screen.getByTestId('orb-consent-accept') as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('orb-consent-check'));
    fireEvent.click(accept);
    expect(screen.queryByTestId('orb-consent')).toBeNull();
    expect(localStorage.getItem(ORB_CONSENT_KEY)).toBeNull();
    expect(window.mnemo.consent.record).not.toHaveBeenCalled();
  });

  it('shows the Hermes dialog, and confirming it only closes it', () => {
    render(<DeveloperPage />);
    fireEvent.click(screen.getByTestId('dev-warning-hermes'));
    expect(screen.getByTestId('hermes-consent-dialog')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hermes-consent-check'));
    fireEvent.click(screen.getByTestId('hermes-consent-confirm'));
    expect(screen.queryByTestId('hermes-consent-dialog')).toBeNull();
  });
});
