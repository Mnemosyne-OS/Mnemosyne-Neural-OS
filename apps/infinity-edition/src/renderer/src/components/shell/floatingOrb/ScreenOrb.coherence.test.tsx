// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb fixed on the screen, held against the other views of the orb (doc 31
 * §14.14, the night pass of 2026-10-16): what one view does on a gesture, the
 * others do too, unless a reason is written.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import { writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { orbListenState, requestOrbListen, resetOrbListenForTests } from './orbListenStore';
import en from '../../../i18n/locales/en.json';

const box = () => screen.queryByTestId('screen-orb');

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
});
// The last test of the file must not leave the listen's 90 s timer armed.
afterEach(() => { resetOrbListenForTests(); });

describe('a conversation does not outlive the orb that held it', () => {
  it('unpinned while she talks, she comes back silent the next time she is pinned', async () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    fireEvent.click(box()?.querySelector('[data-orb-anchor]') as Element);
    await screen.findByTestId('session');
    // Put away by any path (her menu, « Fermer l'orbe », « Ramener », another window).
    act(() => { writeScreenOrb({ open: false, cx: 400, cy: 400 }); });
    expect(box()).toBeNull();
    // Pinned again later: a pin is not a press, the microphone stays shut.
    act(() => { writeScreenOrb({ open: true, cx: 400, cy: 400 }); });
    await waitFor(() => expect(box()).not.toBeNull());
    expect(screen.queryByTestId('session')).toBeNull();
  });
});

describe('her right click follows the rules of her ring', () => {
  const openMenu = () => fireEvent.contextMenu(box()?.querySelector('[data-orb-anchor]') as Element);
  const item = (label: string) => screen.queryByRole('menuitem', { name: new RegExp(label) }) as HTMLButtonElement | null;

  it('« Sortir l’orbe » is off while she listens: out of Mnemosyne she wears no icon to stop it', async () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    act(() => { requestOrbListen(); });
    vi.mocked(window.mnemo.orbFloat.set).mockClear();
    openMenu();
    const out = item(en.voice.ringTools.detachListening);
    expect(out?.disabled).toBe(true);
    fireEvent.click(out as Element);
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
    expect(item(en.voice.floatOrb.takeOut)).toBeNull();
  });

  it('offers the help switch, the same one as her « ? » (§14.9: one card, both gestures)', () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    expect(screen.queryByTestId('orb-help')).not.toBeNull();
    openMenu();
    fireEvent.click(item(en.voice.help.menuHide) as Element);
    expect(screen.queryByTestId('orb-help')).toBeNull();
    // « Ne plus afficher » says the right click brings it back: here too.
    openMenu();
    fireEvent.click(item(en.voice.help.menuShow) as Element);
    expect(screen.queryByTestId('orb-help')).not.toBeNull();
  });

  // [DOC-31 §14.14] Field 2026-10-16: « orbe seule » hid the help even at rest, so it never came on a new desktop.
  it('« orbe seule » at rest: the help is offered', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    openMenu();
    expect(item(en.voice.help.menuShow) ?? item(en.voice.help.menuHide)).not.toBeNull();
  });

  it('« Retirer l’orbe de l’écran » leaves the listen running (Tony, 2026-10-16: « Oui, on garde »)', async () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    act(() => { requestOrbListen(); });
    openMenu();
    fireEvent.click(item(en.voice.floatOrb.unpinScreen) as Element);
    await waitFor(() => expect(box()).toBeNull());
    // The called orb takes up the listen's icon; « Fermer l'orbe » is what stops it.
    expect(orbListenState().phase).toBe('starting');
  });

  it('no listen: « Sortir l’orbe » is offered as before', async () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    render(<ScreenOrb />);
    await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    openMenu();
    expect(item(en.voice.floatOrb.takeOut)?.disabled).toBe(false);
  });
});
