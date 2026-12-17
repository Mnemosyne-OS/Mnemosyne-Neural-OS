// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceSettings.test.tsx — the page itself mounts, with its four tabs.
 *
 * Every section of this page had its own test and none mounted the page: a
 * name the page used but never imported (a rename that over-matched
 * `<VoiceCard` into `<VoiceCardsReset`) passed the whole suite and would have
 * thrown on the first open of Settings › Voice.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import VoiceSettings from './VoiceSettings';
import { openSettingsAt, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { VOICE_TAB_KEY } from './voice/voiceSharedValues';

afterEach(() => { cleanup(); localStorage.clear(); consumeSettingsDeepLink(); });

const status = () => window.mnemo.voiceprint.status as unknown as ReturnType<typeof vi.fn>;

describe('VoiceSettings', () => {
  it('mounts with four tabs, and a tab shows its own panel only', () => {
    render(<VoiceSettings />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);

    fireEvent.click(tabs[2]!);
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(document.getElementById('voice-panel-orb')).not.toHaveAttribute('hidden');
    expect(document.getElementById('voice-panel-listen')).toHaveAttribute('hidden');
    // The help card lives on the Orb tab, mounted.
    expect(screen.getByRole('region', { name: 'Help' })).toBeInTheDocument();
  });

  it('mounts « My voice » at the first visit of its tab, never before (it reads main)', async () => {
    status().mockClear();
    render(<VoiceSettings />);
    expect(screen.queryByRole('region', { name: 'My voice' })).toBeNull();
    expect(status()).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: /My voice/ }));
    expect(screen.getByRole('region', { name: 'My voice' })).toBeInTheDocument();
    // The panel is lazy: what proves it mounted is that it asked main.
    await waitFor(() => expect(status()).toHaveBeenCalled(), { timeout: 5000 });

    // Kept once visited: leaving the tab hides it and does not unmount it.
    fireEvent.click(screen.getByRole('tab', { name: /Listening/ }));
    expect(screen.getByRole('region', { name: 'My voice', hidden: true })).toBeInTheDocument();
  });

  it('a link from the recorder opens « My voice », and leaves the remembered tab alone', () => {
    localStorage.setItem(VOICE_TAB_KEY, 'orb');
    openSettingsAt({ page: 'voice', tab: 'voiceprint' });
    render(<VoiceSettings />);

    expect(screen.getByRole('tab', { name: /My voice/ })).toHaveAttribute('aria-selected', 'true');
    expect(localStorage.getItem(VOICE_TAB_KEY)).toBe('orb');
  });

  it('serves a link that fires while the page is already open', () => {
    render(<VoiceSettings />);
    expect(screen.getByRole('tab', { name: /Listening/ })).toHaveAttribute('aria-selected', 'true');

    act(() => { openSettingsAt({ page: 'voice', tab: 'voiceprint' }); });
    expect(screen.getByRole('tab', { name: /My voice/ })).toHaveAttribute('aria-selected', 'true');
  });
});
