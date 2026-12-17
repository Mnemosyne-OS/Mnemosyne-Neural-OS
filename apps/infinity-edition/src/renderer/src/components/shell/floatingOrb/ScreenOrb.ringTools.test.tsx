// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The ring row of the orb fixed on the screen, and « Fermer l'orbe » on both
 * orbs (doc 31 §14.9). Tony, 2026-10-16: « fixer l'orbe à l'écran fait que
 * l'icône disparaît, reste que record », and « manque fermer l'orbe ».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import SummonedOrb from './SummonedOrb';
import { readScreenOrb, writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { ORB_KEEP_EVENT } from './summonedOrbModel';
import { orbListenState, requestOrbListen, resetOrbListenForTests } from './orbListenStore';

const tool = (key: string) => screen.queryByTestId(`orb-ring-tool-${key}`);
const press = (key: string) => {
  fireEvent.pointerDown(tool(key) as Element, { button: 0 });
  fireEvent.pointerUp(tool(key) as Element, { button: 0 });
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
});

describe('the orb fixed on the screen wears the whole row', () => {
  function pinned() {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
  }

  it('help, back onto the board, listen and close; no « détacher »', () => {
    pinned();
    for (const key of ['help', 'bringBack', 'listen', 'close']) expect(tool(key)).not.toBeNull();
    expect(tool('detach')).toBeNull();
  });

  it('« ? » shows its card, whose right-click line names only what her menu offers', () => {
    pinned();
    expect(screen.getByTestId('orb-help').textContent).toContain(en.voice.help.rightClickNoMic);
    press('help');
    expect(screen.queryByTestId('orb-help')).toBeNull();
    press('help');
    expect(screen.queryByTestId('orb-help')).not.toBeNull();
  });

  it('« ramener »: unpinned, and the board is asked to keep the called orb', async () => {
    pinned();
    const kept = vi.fn();
    window.addEventListener(ORB_KEEP_EVENT, kept);
    await act(async () => { press('bringBack'); });
    expect(readScreenOrb().open).toBe(false);
    expect(kept).toHaveBeenCalledTimes(1);
    window.removeEventListener(ORB_KEEP_EVENT, kept);
  });

  it('« Fermer l’orbe »: unpinned like her right-click entry, and her listen stops', async () => {
    pinned();
    act(() => { requestOrbListen(); });
    const kept = vi.fn();
    window.addEventListener(ORB_KEEP_EVENT, kept);
    await act(async () => { press('close'); });
    expect(readScreenOrb().open).toBe(false);
    expect(orbListenState().phase).toBe('off');
    expect(kept).not.toHaveBeenCalled();
    window.removeEventListener(ORB_KEEP_EVENT, kept);
  });
});

describe('« Fermer l’orbe » on the called orb', () => {
  it('offered when the board passes onClose, and runs it; absent otherwise', () => {
    const onClose = vi.fn();
    const { unmount } = render(<SummonedOrb summoned={false} atRest centred onSummon={vi.fn()} onDismiss={vi.fn()} onClose={onClose} />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    expect(tool('close')?.getAttribute('aria-label')).toBe(en.voice.ringTools.close);
    press('close');
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    render(<SummonedOrb summoned={false} atRest centred onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    expect(tool('close')).toBeNull();
  });
});
