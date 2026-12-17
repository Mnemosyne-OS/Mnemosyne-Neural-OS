// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FloatingOrbApp in « orb only » (doc 156 §6). Field 2026-10-14 (Tony, over a
 * YouTube page): the orb out of Mnemosyne talked in a dark panel full of
 * words; he wanted to see the orb and its motion alone. Pinned:
 *
 *  - on by default (Tony, the same evening), the words shown from the orb's
 *    own menu, and the choice is kept;
 *  - on: no painted ring and no tooltip at rest (the ring shows under the
 *    pointer), the session asked for no word, the window the size of her light
 *    at rest AND while she talks (field: the rest-sized window cut it square),
 *    the light fading out before the edge, and the clicks around her let
 *    through to the app behind (a transparent window still takes them);
 *  - the conversation's words coming back (a card, an error) grow it, and their
 *    leaving shrinks it;
 *  - without words the whole disc moves her, the orb still talks, and the menu
 *    offers the « Terminer » that is no longer on screen;
 *  - switching while she talks restyles the conversation, never restarts it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useEffect } from 'react';

const session = {
  mounts: 0,
  bare: undefined as boolean | undefined,
  onClose: null as null | (() => void),
  onNeedsWords: null as null | ((needs: boolean) => void),
};
vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: (p: { onClose: () => void; bare?: boolean; onNeedsWords?: (needs: boolean) => void }) => {
    session.onClose = p.onClose;
    session.bare = p.bare;
    session.onNeedsWords = p.onNeedsWords ?? null;
    useEffect(() => { session.mounts += 1; }, []);
    // What the real bare session draws: a wrapper, and the orb you press inside it.
    return <div data-testid="session"><button data-orb-anchor data-testid="session-orb" /></div>;
  },
}));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import FloatingOrbApp from './FloatingOrbApp';
import { readOrbBare, writeOrbBare } from './orbBareStore';

const orbFloat = () => window.mnemo.orbFloat as unknown as Record<string, ReturnType<typeof vi.fn>>;
const orb = (container: HTMLElement) => container.querySelector('[data-orb-anchor]') as HTMLElement;
/** The menu's « orb only » / « show the words » entry: third, after home and Mnemosyne. */
const bareItem = () => screen.getAllByRole('menuitem')[2] as HTMLElement;

beforeEach(() => {
  Object.assign(session, { mounts: 0, bare: undefined, onClose: null, onNeedsWords: null });
  for (const fn of Object.values(orbFloat())) fn.mockClear();
  localStorage.removeItem('mnemo:orb_bare');
});

describe('FloatingOrbApp — « orb only »', () => {
  it('is the default: nothing painted, nothing to read, the ring under the pointer only', () => {
    // Tony, the same evening: « fais de l'orbe seule le défaut ».
    const { container } = render(<FloatingOrbApp />);
    const ring = screen.getByTestId('orb-ring');
    expect(ring.className).toContain('pinned-orb-ring-bare');
    expect(ring.getAttribute('title')).toBeNull();
    expect(orb(container).getAttribute('title')).toBeNull();
    expect(ring.style.background).toBe('');
  });

  it('reads anything but the person\'s « show the words » as the default', () => {
    localStorage.setItem('mnemo:orb_bare', 'garbage');
    expect(readOrbBare()).toBe(true);
    localStorage.setItem('mnemo:orb_bare', 'false');
    expect(readOrbBare()).toBe(false);
  });

  it('shows the words from the orb menu, keeps the choice, and the same entry hides them again', () => {
    const { container } = render(<FloatingOrbApp />);
    fireEvent.contextMenu(orb(container));
    fireEvent.click(bareItem());
    expect(readOrbBare()).toBe(false);
    const ring = screen.getByTestId('orb-ring');
    expect(ring.className).not.toContain('pinned-orb-ring-bare');
    expect(ring.getAttribute('title')).toBeTruthy();
    expect(ring.style.background).toContain('--voice-orb-ring');
    fireEvent.contextMenu(orb(container));
    fireEvent.click(bareItem());
    expect(readOrbBare()).toBe(true);
    expect(screen.getByTestId('orb-ring').className).toContain('pinned-orb-ring-bare');
  });

  it('gives the window the size of her light, at rest and while she talks without words', async () => {
    // Field 2026-10-14: in the rest-sized window her light was cut square.
    const { container } = render(<FloatingOrbApp />);
    expect(orbFloat().expand).toHaveBeenLastCalledWith('bare');
    fireEvent.click(orb(container));
    await screen.findByTestId('session');
    expect(session.bare).toBe(true);
    expect(orbFloat().expand).not.toHaveBeenCalledWith('live');
    const live = screen.getByTestId('pinned-orb-live');
    expect(live.style.background).toBe('');
    // The light fades out before the window's edge, and the box takes no click.
    expect(live.style.pointerEvents).toBe('none');
    expect(live.style.maskImage || live.style.webkitMaskImage).toContain('radial-gradient');
    expect(screen.getByTestId('orb-ring').className).toContain('pinned-orb-ring-bare');
  });

  it('grows the window when the words come back, and shrinks it when they go', async () => {
    writeOrbBare(true);
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(orb(container));
    await screen.findByTestId('session');
    act(() => { session.onNeedsWords?.(true); });
    expect(orbFloat().expand).toHaveBeenLastCalledWith('live');
    expect(screen.getByTestId('pinned-orb-live').style.background).toContain('--voice-stage');
    act(() => { session.onNeedsWords?.(false); });
    expect(orbFloat().expand).toHaveBeenLastCalledWith('bare');
  });

  it('moves by her ring while she talks without words; the orb itself still talks', async () => {
    writeOrbBare(true);
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(orb(container));
    await screen.findByTestId('session');
    fireEvent.pointerDown(screen.getByTestId('session-orb'), { button: 0, screenX: 10, screenY: 10 });
    expect(orbFloat().drag).not.toHaveBeenCalled();
    // The ring sits UNDER the session, so a press around the orb lands on it.
    fireEvent.pointerDown(screen.getByTestId('orb-ring'), { button: 0, screenX: 10, screenY: 10 });
    expect(orbFloat().drag).toHaveBeenCalledWith({ phase: 'start' });
    fireEvent.pointerUp(window, { button: 0, screenX: 20, screenY: 10 });
  });

  it('offers « Terminer » in the menu, since it is no longer on screen', async () => {
    writeOrbBare(true);
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(orb(container));
    await screen.findByTestId('session');
    fireEvent.contextMenu(screen.getByTestId('session'));
    const items = screen.getAllByRole('menuitem');
    // Home, Mnemosyne, « orb only », the model's own tone (doc 159 §14), then « Terminer » last.
    expect(items).toHaveLength(5);
    fireEvent.click(items[4] as HTMLElement);
    expect(screen.queryByTestId('session')).toBeNull();
    expect(orbFloat().expand).toHaveBeenLastCalledWith('bare');
  });

  it('restyles a running conversation when switched, never restarts it', async () => {
    writeOrbBare(false);
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(orb(container));
    await screen.findByTestId('session');
    expect(orbFloat().expand).toHaveBeenLastCalledWith('live');
    fireEvent.contextMenu(screen.getByTestId('session'));
    fireEvent.click(bareItem());
    expect(session.bare).toBe(true);
    expect(orbFloat().expand).toHaveBeenLastCalledWith('bare');
    expect(session.mounts).toBe(1);
  });

  it('lets the clicks around her through to the app behind, and takes them back on her', () => {
    render(<FloatingOrbApp />);
    const move = (x: number, y: number, buttons = 0) => fireEvent.mouseMove(document, { clientX: x, clientY: y, buttons });
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    move(5, 5);
    expect(orbFloat().passThrough).toHaveBeenLastCalledWith(true);
    move(cx, cy);
    expect(orbFloat().passThrough).toHaveBeenLastCalledWith(false);
    orbFloat().passThrough?.mockClear();
    // A press held on her (a drag) keeps the window, even out on the margin.
    move(5, 5, 1);
    expect(orbFloat().passThrough).not.toHaveBeenCalled();
  });

  it('takes every click back when the words are shown', () => {
    render(<FloatingOrbApp />);
    fireEvent.mouseMove(document, { clientX: 5, clientY: 5 });
    expect(orbFloat().passThrough).toHaveBeenLastCalledWith(true);
    act(() => { writeOrbBare(false); });
    expect(orbFloat().passThrough).toHaveBeenLastCalledWith(false);
    expect(orbFloat().expand).toHaveBeenLastCalledWith('rest');
  });

  it('follows the choice made in another window of the app', () => {
    render(<FloatingOrbApp />);
    act(() => {
      localStorage.setItem('mnemo:orb_bare', 'false');
      window.dispatchEvent(new StorageEvent('storage', { key: 'mnemo:orb_bare' }));
    });
    expect(screen.getByTestId('orb-ring').className).not.toContain('pinned-orb-ring-bare');
  });
});
