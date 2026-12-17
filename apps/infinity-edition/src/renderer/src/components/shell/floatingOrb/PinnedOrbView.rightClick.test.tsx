// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A right click on an icon of the ring's row (doc 31 §14.14, the logic
 * verifier's pass): « on an icon with choices it is the choices »
 * (OrbRingTools), at rest AND in a wordless conversation. The conversation's
 * box caught every right click first, so there it opened her menu instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import SummonedOrb from './SummonedOrb';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'true');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
});
afterEach(() => { resetOrbListenForTests(); });

describe('her right click on an icon of her row', () => {
  it('in a wordless conversation, an icon with choices opens its choices, not her menu', () => {
    render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    fireEvent.contextMenu(screen.getByTestId('orb-ring-tool-listen'));
    expect(screen.queryByTestId('orb-ring-menu-listen')).not.toBeNull();
    expect(screen.queryByRole('menu', { name: en.voice.floatOrb.menu })).toBeNull();
  });

  it('beside the icons, her right click is still her menu', () => {
    render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.contextMenu(screen.getByTestId('orb-ring'));
    expect(screen.queryByRole('menu', { name: en.voice.floatOrb.menu })).not.toBeNull();
  });
});
