// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's consent in Settings › Voice › Orb (doc 184 §5): the link to the
 * tab lands on the card, the card says when the text was accepted, and
 * « Read the message » opens the same text, read-only.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import VoiceSettings from '../VoiceSettings';
import { openSettingsAt, consumeSettingsDeepLink } from '../../../../lib/settingsDeepLink';
import { forgetSessionConsent, recordOrbConsent } from '../../../shell/voice/orbConsentModel';

const list = () => window.mnemo.consent.list as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => { localStorage.clear(); forgetSessionConsent(); list().mockReset(); list().mockResolvedValue({ success: true, data: { entries: [] } }); });
afterEach(() => { cleanup(); localStorage.clear(); consumeSettingsDeepLink(); });

describe('OrbConsentSection', () => {
  it('the link to Voice › Orb lands on the card, and « Read the message » opens the text', () => {
    openSettingsAt({ page: 'voice', tab: 'orb' });
    render(<VoiceSettings />);
    expect(document.getElementById('voice-panel-orb')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('orb-consent-status').textContent).toMatch(/Not accepted yet/);
    fireEvent.click(screen.getByTestId('orb-consent-read'));
    expect(screen.getByTestId('orb-consent')).toBeTruthy();
    expect(screen.getByTestId('orb-consent-dev').textContent).toMatch(/Voice mode is still in development/);
    // Read-only: nothing to accept from here.
    expect(screen.queryByTestId('orb-consent-accept')).toBeNull();
    fireEvent.click(screen.getByTestId('orb-consent-done'));
    expect(screen.queryByTestId('orb-consent')).toBeNull();
  });

  it('says when the text was accepted, and follows an acceptance given elsewhere', () => {
    openSettingsAt({ page: 'voice', tab: 'orb' });
    render(<VoiceSettings />);
    act(() => { recordOrbConsent('en', new Date('2026-10-27T21:15:00.000Z')); });
    const status = screen.getByTestId('orb-consent-status').textContent ?? '';
    expect(status).toMatch(/Accepted on/);
    expect(status).toMatch(/2026/);
    fireEvent.click(screen.getByTestId('orb-consent-read'));
    expect(screen.getByTestId('orb-consent-date').textContent).toMatch(/Accepted on .*2026/);
  });

  it('reads the journal of main once: a journal that reads adds no line', async () => {
    openSettingsAt({ page: 'voice', tab: 'orb' });
    render(<VoiceSettings />);
    await waitFor(() => expect(list()).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('orb-consent-journal')).toBeNull();
  });

  it('a journal that cannot be read says so in one line, and the acceptance date stays', async () => {
    list().mockResolvedValue({ success: false, error: 'JOURNAL_UNREADABLE' });
    recordOrbConsent('en', new Date('2026-10-27T21:15:00.000Z'));
    openSettingsAt({ page: 'voice', tab: 'orb' });
    render(<VoiceSettings />);
    expect((await screen.findByTestId('orb-consent-journal')).textContent).toMatch(/cannot be read/);
    expect(screen.getByTestId('orb-consent-status').textContent).toMatch(/Accepted on/);
  });

  it('a journal that does not answer is told apart from one that cannot be read', async () => {
    list().mockRejectedValue(new Error('consent:list timed out'));
    openSettingsAt({ page: 'voice', tab: 'orb' });
    render(<VoiceSettings />);
    const line = await screen.findByTestId('orb-consent-journal');
    expect(line.textContent).toMatch(/did not answer/);
    expect(line.textContent).not.toMatch(/cannot be read/);
  });
});
