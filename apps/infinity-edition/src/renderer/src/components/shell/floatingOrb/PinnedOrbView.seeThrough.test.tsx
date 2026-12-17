// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb called on the board talks with no fill behind her words (Tony,
 * 2026-10-31): the board shows through. The detached window keeps its dark
 * stage (FloatingOrbApp.bare.test.tsx pins it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import SummonedOrb from './SummonedOrb';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
});
afterEach(() => { resetOrbListenForTests(); });

describe('the orb on the board, in a conversation with words', () => {
  it('has no fill behind the conversation', async () => {
    render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
    await screen.findByTestId('session');
    expect(screen.getByTestId('pinned-orb-live').style.background).toBe('transparent');
  });
});
