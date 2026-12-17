// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb fixed on the screen on a machine with no speech engine (doc 31
 * §14.14, Tony 2026-10-16): she shows the written field like the called orb
 * (doc 159 C), and her card says to write, instead of « Appuie sur moi pour
 * parler » over a press that can only fail.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

interface SessionProps { typedField?: boolean; firstUtterance?: string; micOff?: boolean }
const session = { props: null as SessionProps | null };
vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: (p: SessionProps) => { session.props = p; return <div data-testid="session" />; },
}));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
const hearing = { engine: (async () => null) as () => Promise<string | null> };
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: () => hearing.engine() }));

import ScreenOrb from './ScreenOrb';
import { writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';
import { SUMMONED_ORB_FIELD_ROOM } from './summonedOrbModel';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
  session.props = null;
  hearing.engine = async () => null;
  writeScreenOrb({ open: true, cx: 400, cy: 400 });
});
afterEach(() => { resetOrbListenForTests(); });

describe('ScreenOrb with no speech engine', () => {
  it('shows the written field at rest, and her card says to write', async () => {
    render(<ScreenOrb />);
    expect(await screen.findByTestId('orb-typed')).toBeTruthy();
    expect(screen.getByTestId('orb-help').textContent).toContain(en.voice.help.startTyped);
    expect(screen.getByTestId('orb-help').textContent).not.toContain(en.voice.help.start);
  });

  it('a sentence typed at rest opens her conversation, as its first turn, microphone shut', async () => {
    render(<ScreenOrb />);
    const input = (await screen.findByTestId('orb-typed')).querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  ouvre mes notes  ' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    await screen.findByTestId('session');
    expect(session.props).toMatchObject({ firstUtterance: 'ouvre mes notes', typedField: true, micOff: true });
  });

  it('at her default place the field fits in the window: her box keeps its room above the bottom edge', async () => {
    writeScreenOrb({ open: true, cx: null, cy: null });
    render(<ScreenOrb />);
    await screen.findByTestId('orb-typed');
    const box = screen.getByTestId('screen-orb');
    const bottom = parseFloat(box.style.top) + parseFloat(box.style.height);
    // The called orb rises by the same room for her field (summonedOrbCentre).
    expect(bottom).toBeLessThanOrEqual(window.innerHeight - SUMMONED_ORB_FIELD_ROOM);
  });

  it('asked again each time she is pinned: an engine installed meanwhile is heard on the next pin', async () => {
    render(<ScreenOrb />);
    await screen.findByTestId('orb-typed');
    act(() => { writeScreenOrb({ open: false, cx: 400, cy: 400 }); });
    hearing.engine = async () => 'stream';
    act(() => { writeScreenOrb({ open: true, cx: 400, cy: 400 }); });
    await waitFor(() => expect(screen.queryByTestId('orb-typed')).toBeNull());
  });

  it('with an engine, nothing changes: no field, « press to speak »', async () => {
    hearing.engine = async () => 'stream';
    render(<ScreenOrb />);
    await waitFor(() => expect(screen.getByTestId('orb-help').textContent).toContain(en.voice.help.start));
    expect(screen.queryByTestId('orb-typed')).toBeNull();
  });

  it('a probe that fails is an unknown, never « no engine »: nothing is forced', async () => {
    hearing.engine = async () => { throw new Error('ipc down'); };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<ScreenOrb />);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByTestId('orb-typed')).toBeNull();
    warn.mockRestore();
  });
});
