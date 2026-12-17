// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Rentrer l'orbe dans Mnemosyne » (doc 31 §14.14, Tony 2026-10-16): she
 * comes back resting on the board, like the pinned orb's « Ramener ». The
 * floating orb lives in another window, so the « keep » travels through the
 * relay the board already listens to (ORB_RELAY_EVENTS), no new channel.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import FloatingOrbApp from './FloatingOrbApp';
import { ORB_KEEP_EVENT } from './summonedOrbModel';
import { ORB_RELAY_EVENTS, ORB_RELAY_RAISES } from '../../../../../shared/windows/floatingOrbModel';

beforeEach(() => {
  localStorage.setItem('mnemo:orb_bare', 'false');
  vi.mocked(window.mnemo.orbFloat.relay).mockClear();
  vi.mocked(window.mnemo.orbFloat.set).mockClear();
});

describe('« Rentrer l’orbe dans Mnemosyne »', () => {
  it('the board is asked to keep the called orb resting, through the relay', async () => {
    render(<FloatingOrbApp />);
    fireEvent.contextMenu(screen.getByTestId('orb-ring').querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(en.voice.floatOrb.return) }));
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(false);
    // A CustomEvent with no detail carries `null`.
    await waitFor(() => expect(window.mnemo.orbFloat.relay).toHaveBeenCalledWith(ORB_KEEP_EVENT, null));
  });

  it('the keep is a relayable board event, and never brings Mnemosyne to the front', () => {
    expect(ORB_RELAY_EVENTS as readonly string[]).toContain(ORB_KEEP_EVENT);
    expect(ORB_RELAY_RAISES as readonly string[]).not.toContain(ORB_KEEP_EVENT);
  });
});
