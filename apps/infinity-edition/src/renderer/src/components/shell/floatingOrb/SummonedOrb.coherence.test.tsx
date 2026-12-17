// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The called orb, held against the other views of the orb (doc 31 §14.14, the
 * night pass of 2026-10-16).
 *
 * A listen keeps her on the board once it is over (§14.5: stopping the listen
 * is not putting her away). Only when she was SHOWN with it: a listen run from
 * the orb fixed on the screen, or with the orb out of Mnemosyne, never drew
 * her, and keeping her then made « Fermer l'orbe » on the pinned orb bring the
 * called one up on a board full of windows.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor, screen, fireEvent } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import { LONG_PRESS_MS } from '../../../hooks/useLongPress';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import SummonedOrb from './SummonedOrb';
import { SCREEN_ORB_START_EVENT, readScreenOrb, writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { ORB_KEEP_EVENT } from './summonedOrbModel';
import { failOrbListen, orbListenState, reportOrbListen, requestOrbListen, resetOrbListenForTests, stopOrbListen } from './orbListenStore';

const kept = vi.fn();

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
  kept.mockClear();
  window.addEventListener(ORB_KEEP_EVENT, kept);
});
afterEach(() => { window.removeEventListener(ORB_KEEP_EVENT, kept); resetOrbListenForTests(); });

/** As the board mounts her while a listen holds her (summonedOrbMount: atRest). */
const held = () => render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);

describe('a listen keeps the called orb only where it showed her', () => {
  it('shown at rest while a listen runs: the board is asked to keep her', async () => {
    held();
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(kept).toHaveBeenCalled());
  });

  it('out of Mnemosyne: not kept, even in the instant before main says she is out', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    try {
      held();
      act(() => { requestOrbListen(); });
      await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); });
      act(() => { stopOrbListen('person'); });
      expect(kept).not.toHaveBeenCalled();
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('main unable to say where the orb is: an unknown is not « hidden », she is kept', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: false, error: 'refused' } as never);
    try {
      held();
      act(() => { requestOrbListen(); });
      await waitFor(() => expect(kept).toHaveBeenCalled());
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('hidden by the orb fixed on the screen: never kept, so closing that one brings no other', () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    held();
    act(() => { requestOrbListen(); });
    act(() => { stopOrbListen('person'); });
    expect(kept).not.toHaveBeenCalled();
  });

  it('unpinned while the listen still runs: she is shown with it, and kept from then on', async () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    held();
    act(() => { requestOrbListen(); });
    expect(kept).not.toHaveBeenCalled();
    act(() => { writeScreenOrb({ open: false, cx: 400, cy: 400 }); });
    await waitFor(() => expect(kept).toHaveBeenCalled());
  });

  it('no listen, nothing kept', () => {
    held();
    expect(kept).not.toHaveBeenCalled();
  });
});

describe('pinned elsewhere while she is on the board (the logic verifier, §14.14)', () => {
  it('pinned on the screen DURING her conversation: it ends, and the pinned orb is not started', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const started = vi.fn();
    window.addEventListener(SCREEN_ORB_START_EVENT, started);
    try {
      const onDismiss = vi.fn();
      render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
      // Her « détacher › Fixer à l'écran », or the chat's menu: the screen is pinned now.
      act(() => { writeScreenOrb({ open: true, cx: 400, cy: 400 }); });
      expect(onDismiss).toHaveBeenCalled();
      // Nobody pressed the pinned orb: no microphone opens there.
      expect(started).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SCREEN_ORB_START_EVENT, started);
    }
  });

  it('called while an orb is already fixed here: that one answers (doc 159 A, unchanged)', () => {
    writeScreenOrb({ open: true, cx: 400, cy: 400 });
    const started = vi.fn();
    window.addEventListener(SCREEN_ORB_START_EVENT, started);
    try {
      render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
      expect(started).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(SCREEN_ORB_START_EVENT, started);
    }
  });

  it('taken out of Mnemosyne from elsewhere DURING her conversation (the chat’s menu): it ends here', async () => {
    const pushes: Array<(s: { open: boolean }) => void> = [];
    vi.mocked(window.mnemo.orbFloat.onChanged).mockImplementation((cb: (s: { open: boolean }) => void) => { pushes.push(cb); return () => {}; });
    try {
      localStorage.setItem('mnemo:orb_bare', 'true');
      const onDismiss = vi.fn();
      render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
      // Main has said the floating orb is in (the default mock): the pin is known.
      await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); });
      expect(onDismiss).not.toHaveBeenCalled();
      // « Sortir l'orbe au-dessus de tout » from the chat: main pushes « open ». Never two orbs talking.
      act(() => { for (const cb of pushes) cb({ open: true }); });
      expect(onDismiss).toHaveBeenCalled();
    } finally {
      vi.mocked(window.mnemo.orbFloat.onChanged).mockReset().mockReturnValue(() => {});
    }
  });

  it('called by the rail while the orb is already out: her conversation opens here, as before (doc 159)', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    try {
      const onDismiss = vi.fn();
      render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
      await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('mounted before main has answered, then told the orb is out: never seen, so not dismissed (the « Rentrer » race)', async () => {
    // The floating orb's « Rentrer » relays the keep, then main closes her window:
    // the called orb mounts and may hear « still out » once before « closed ».
    vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: true } });
    try {
      const onDismiss = vi.fn();
      render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
      await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('kept by a listen, then hidden by an orb pinned from elsewhere: no longer kept', async () => {
    const onDismiss = vi.fn();
    render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
    act(() => { requestOrbListen(); });
    await waitFor(() => expect(kept).toHaveBeenCalled());
    // The chat's right click › « Fixer l'orbe à l'écran »: she is replaced, like her own « détacher » ends her.
    act(() => { writeScreenOrb({ open: true, cx: 400, cy: 400 }); });
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe('« Détacher » during a listen (Tony, 2026-10-16: « laisser offert »)', () => {
  const ring = () => screen.getByTestId('orb-ring');
  const tool = (key: string) => screen.queryByTestId(`orb-ring-tool-${key}`);
  const listeningOrb = async () => {
    render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.pointerEnter(ring());
    await waitFor(() => expect(tool('detach')?.getAttribute('aria-disabled')).toBeNull());
    act(() => { requestOrbListen(); reportOrbListen({ live: true }); });
    vi.mocked(window.mnemo.orbFloat.set).mockClear();
  };

  it('greyed until main has said where the orb is, a listen or not (§14.1)', async () => {
    vi.mocked(window.mnemo.orbFloat.state).mockReturnValue(new Promise(() => {}) as never);
    try {
      render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
      fireEvent.pointerEnter(ring());
      expect(tool('detach')?.getAttribute('aria-disabled')).toBe('true');
      expect(tool('detach')?.getAttribute('aria-label')).toBe(en.voice.ringTools.detachWait);
      act(() => { requestOrbListen(); reportOrbListen({ live: true }); });
      expect(tool('detach')?.getAttribute('aria-disabled')).toBe('true');
    } finally {
      vi.mocked(window.mnemo.orbFloat.state).mockResolvedValue({ success: true, data: { open: false } });
    }
  });

  it('a short press fixes her on the screen, whatever place is remembered, and the listen goes on', async () => {
    await listeningOrb();
    expect(tool('detach')?.getAttribute('aria-disabled')).toBeNull();
    expect(tool('detach')?.getAttribute('aria-label')).toBe(en.voice.ringTools.detach.replace('{{action}}', en.voice.floatOrb.pinScreen));
    fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
    fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
    await waitFor(() => expect(readScreenOrb().open).toBe(true));
    // Never out of Mnemosyne: there she would wear no icon to stop the listen.
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
    expect(orbListenState().phase).toBe('listening');
  });

  it('a long press offers the screen, and « above every app » greyed with its reason', async () => {
    await listeningOrb();
    const hold = () => {
      vi.useFakeTimers();
      try {
        fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
        act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
        fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
      } finally {
        vi.useRealTimers();
      }
    };
    hold();
    const out = screen.getByTestId('orb-ring-variant-desktop') as HTMLButtonElement;
    expect(out.disabled).toBe(true);
    expect(out.textContent).toContain(en.voice.ringTools.detachListening);
    fireEvent.click(out);
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
    // jsdom lets a click on a disabled button bubble to the menu, which closes; Chromium does not.
    if (!screen.queryByTestId('orb-ring-variant-screen')) hold();
    fireEvent.click(screen.getByTestId('orb-ring-variant-screen'));
    await waitFor(() => expect(readScreenOrb().open).toBe(true));
  });
});

describe('a source picked over a listen that stopped in error (Tony, 2026-10-16)', () => {
  it('puts the error away first, like the short press: it is chosen, nothing restarts', () => {
    render(<SummonedOrb summoned={false} atRest centred={false} onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    act(() => { requestOrbListen(); failOrbListen({ key: 'lost' }); });
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(screen.getByTestId('orb-ring-tool-listen'), { button: 0 });
      act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
      fireEvent.pointerUp(screen.getByTestId('orb-ring-tool-listen'), { button: 0 });
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(screen.getByTestId('orb-ring-variant-meet'));
    // The error was read and put away; a retry on the same gesture would hide it.
    expect(orbListenState().phase).toBe('off');
    // The source is chosen: the next press listens to it.
    expect(screen.getByTestId('orb-ring-tool-listen').getAttribute('aria-label')).toBe(en.voice.listenSource.listenFrom.replace('{{name}}', 'Meet'));
  });
});

describe('one microphone, decided on the edge that moved', () => {
  it('pressed while a listen is still starting, her conversation opens and the listen stops', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const onDismiss = vi.fn();
    const props = { atRest: true, centred: false, onSummon: vi.fn(), onDismiss };
    const view = render(<SummonedOrb summoned={false} {...props} />);
    act(() => { requestOrbListen(); });
    // The press on her: the board asks for her conversation.
    view.rerender(<SummonedOrb summoned {...props} />);
    expect(orbListenState().phase).toBe('off');
    // The listen that was starting is not a listen that STARTS now: it must not end her.
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('resting first, then pressed, then a listen asked for elsewhere: her conversation ends', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const onDismiss = vi.fn();
    const props = { atRest: true, centred: false, onSummon: vi.fn(), onDismiss };
    const view = render(<SummonedOrb summoned={false} {...props} />);
    view.rerender(<SummonedOrb summoned {...props} />);
    act(() => { requestOrbListen(); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('a listen asked for while she talks still ends her conversation (§14.12)', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const onDismiss = vi.fn();
    render(<SummonedOrb summoned atRest={false} centred={false} onSummon={vi.fn()} onDismiss={onDismiss} />);
    act(() => { requestOrbListen(); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
