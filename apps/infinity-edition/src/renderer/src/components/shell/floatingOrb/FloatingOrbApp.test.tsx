// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FloatingOrbApp — the page of the orb out of Mnemosyne (doc 156). Pinned:
 * the page is transparent; a press starts a conversation and grows the window,
 * its end shrinks it back; the right click offers the way home and the way to
 * Mnemosyne; the ring, not the orb, is what drags.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

const session = { onClose: null as null | (() => void) };
vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: (p: { onClose: () => void; sessionId?: string; variant?: string }) => {
    session.onClose = p.onClose;
    return <div data-testid="session" data-id={p.sessionId} data-variant={p.variant} />;
  },
}));
vi.mock('../voice/OrbAura', () => ({ default: () => <canvas data-testid="pinned-aura" /> }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));

import FloatingOrbApp from './FloatingOrbApp';

const orbFloat = () => window.mnemo.orbFloat as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  session.onClose = null;
  for (const fn of Object.values(orbFloat())) fn.mockClear();
  document.body.style.background = '';
  // These pin the orb WITH her words (the person's « Afficher les mots »); the
  // default, « orb only », has its own file (FloatingOrbApp.bare.test.tsx).
  localStorage.setItem('mnemo:orb_bare', 'false');
});

describe('FloatingOrbApp', () => {
  // [DOC-31 §14.14] Field 2026-10-16: « y a pas les icônes sur l'orbe externe ».
  it('wears her ring row: back into Mnemosyne and close, no listen', () => {
    render(<FloatingOrbApp />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    expect(screen.queryByTestId('orb-ring-tool-bringBack')).not.toBeNull();
    expect(screen.queryByTestId('orb-ring-tool-close')).not.toBeNull();
    expect(screen.queryByTestId('orb-ring-tool-listen')).toBeNull();
    fireEvent.click(screen.getByTestId('orb-ring-tool-close'));
    expect(orbFloat().set).toHaveBeenLastCalledWith(false);
  });

  it('clears the page so only the orb shows on the desktop', () => {
    const { unmount } = render(<FloatingOrbApp />);
    expect(document.body.style.background).toBe('transparent');
    unmount();
    expect(document.body.style.background).toBe('');
  });

  it('moves its window by the ring through main, never by a native drag region', () => {
    // Field 2026-10-14: the native region swallowed the orb's clicks, then never
    // moved this transparent window at all. The ring's press goes to main.
    const { container } = render(<FloatingOrbApp />);
    const ring = screen.getByTestId('orb-ring');
    expect(container.querySelector('.titlebar-drag-region')).toBeNull();
    fireEvent.pointerDown(ring, { button: 0, screenX: 100, screenY: 100 });
    expect(orbFloat().drag).toHaveBeenCalledWith({ phase: 'start' });
    fireEvent.pointerUp(window, { button: 0, screenX: 130, screenY: 90 });
    expect(orbFloat().drag).toHaveBeenCalledWith({ phase: 'move', dx: 30, dy: -10 });
    expect(orbFloat().drag).toHaveBeenLastCalledWith({ phase: 'end' });
  });

  it('keeps the orb and its menu pressable INSIDE the ring: a press on them moves nothing', () => {
    render(<FloatingOrbApp />);
    const ring = screen.getByTestId('orb-ring');
    const orb = ring.querySelector('[data-orb-anchor]') as HTMLElement;
    expect(orb.tagName).toBe('BUTTON');
    fireEvent.pointerDown(orb, { button: 0, screenX: 100, screenY: 100 });
    fireEvent.contextMenu(orb);
    for (const item of screen.getAllByRole('menuitem')) {
      expect(ring.contains(item)).toBe(true);
      fireEvent.pointerDown(item, { button: 0 });
    }
    expect(orbFloat().drag).not.toHaveBeenCalled();
  });

  it('starts a conversation on a press, grown around the orb, and shrinks back at its end', async () => {
    const { container } = render(<FloatingOrbApp />);
    expect(orbFloat().expand).toHaveBeenLastCalledWith('rest');
    fireEvent.click(container.querySelector('[data-orb-anchor]') as Element);
    const s = await screen.findByTestId('session');
    expect(s.getAttribute('data-variant')).toBe('inline');
    expect(orbFloat().expand).toHaveBeenLastCalledWith('live');
    act(() => { session.onClose?.(); });
    expect(screen.queryByTestId('session')).toBeNull();
    expect(orbFloat().expand).toHaveBeenLastCalledWith('rest');
  });

  it('offers the way home and the way to Mnemosyne on a right click', () => {
    const { container } = render(<FloatingOrbApp />);
    // Two entries, in this order: home, then Mnemosyne.
    fireEvent.contextMenu(container.querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[1] as Element);
    expect(orbFloat().focusMain).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.contextMenu(container.querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[0] as Element);
    expect(orbFloat().set).toHaveBeenCalledWith(false);
  });

  it('keeps the right click during a conversation', async () => {
    const { container } = render(<FloatingOrbApp />);
    fireEvent.click(container.querySelector('[data-orb-anchor]') as Element);
    const session = await screen.findByTestId('session');
    fireEvent.contextMenu(session);
    const items = screen.getAllByRole('menuitem');
    // Home, Mnemosyne, « orb only », the model's own tone (doc 159 §14): the same four as at rest.
    expect(items).toHaveLength(4);
    fireEvent.click(items[0] as Element);
    expect(orbFloat().set).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('lights her at rest only when « also at rest » is on', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp' }));
    const { unmount } = render(<FloatingOrbApp />);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('pinned-aura')).toBeNull();
    unmount();
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'warp', auraAtRest: true }));
    render(<FloatingOrbApp />);
    // [DOC-31 §14.14] Placed just before the orb's ring, at the middle of her box (no measure).
    const aura = await screen.findByTestId('pinned-aura');
    expect(aura.nextElementSibling?.getAttribute('data-testid')).toBe('orb-ring');
    localStorage.removeItem('mnemo:orb_face');
  });
});
