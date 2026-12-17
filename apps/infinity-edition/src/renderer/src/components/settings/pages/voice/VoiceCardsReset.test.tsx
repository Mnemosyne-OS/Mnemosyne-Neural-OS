// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The « À dire » cards come back (doc 31 §14.14, Tony 2026-10-16: « je sais pas
 * comment la faire réapparaître »), and every orb card says it is still being
 * built and how to reach a control's options.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { VoiceCardsReset } from './VoiceCardsReset';
import { VOICE_COMMANDS_HIDDEN_KEY, VOICE_COMMANDS_SHOW_ALL_EVENT, hiddenVoiceCommandCount } from '../../../canvas/voiceCommandsCards';
import { OrbDevNotice, OrbPressTips } from '../../../shell/voice/OrbCardNotes';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);

beforeEach(() => { localStorage.removeItem(VOICE_COMMANDS_HIDDEN_KEY); });

describe('the « À dire » cards hidden for good', () => {
  it('counts them, shows them all again, and tells the board', () => {
    localStorage.setItem(VOICE_COMMANDS_HIDDEN_KEY, JSON.stringify(['todo', 'agenda']));
    const heard = vi.fn();
    window.addEventListener(VOICE_COMMANDS_SHOW_ALL_EVENT, heard);
    render(<VoiceCardsReset t={t} />);
    expect(screen.getByTestId('voice-cards-count').textContent).toContain('"count":2');
    fireEvent.click(screen.getByText('voice.cardsShowAll'));
    window.removeEventListener(VOICE_COMMANDS_SHOW_ALL_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(hiddenVoiceCommandCount()).toBe(0);
    expect(screen.getByTestId('voice-cards-count').textContent).toBe('voice.cardsNone');
    expect(screen.queryByText('voice.cardsShowAll')).toBeNull();
  });

  it('offers no button when nothing is hidden, and an unreadable list counts as none', () => {
    localStorage.setItem(VOICE_COMMANDS_HIDDEN_KEY, '{not json');
    render(<VoiceCardsReset t={t} />);
    expect(screen.getByTestId('voice-cards-count').textContent).toBe('voice.cardsNone');
    expect(screen.queryByText('voice.cardsShowAll')).toBeNull();
  });
});

describe('what every orb card says', () => {
  it('warns that the features are still being built, and shows the two ways to a control\x27s options', () => {
    render(<><OrbDevNotice t={t} /><OrbPressTips t={t} /></>);
    expect(screen.getByTestId('orb-dev-notice').textContent).toBe('voice.devNotice');
    const tips = screen.getByTestId('orb-press-tips');
    expect(tips.textContent).toContain('voice.tipLongPress');
    expect(tips.textContent).toContain('voice.tipRightClick');
    // Each tip has its little moving picture.
    expect(tips.querySelectorAll('svg animate').length).toBeGreaterThanOrEqual(3);
  });
});
