// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScreenOrb — the orb fixed on Mnemosyne's screen (doc 156 lot 3). Pinned:
 * nothing is drawn when it is off; it sits OUTSIDE the board (portaled to the
 * body, so neither the pan nor the zoom touches it); the ring drags it and the
 * place is saved where it is shown; a press grows it around the orb; its menu
 * takes it off the screen or out of Mnemosyne, one or the other.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
// A machine that can hear: without an engine she shows the written field (doc 31 §14.14).
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import OrbPinMenu from './OrbPinMenu';
import { readScreenOrb, writeScreenOrb } from './screenOrbStore';
import { writeOrbBare } from './orbBareStore';
import { ORB_BARE_SIZE, ORB_LIVE_SIZE, ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';
import { orbFreeArea } from './orbHelpPlacement';
import { ringRowArea } from './orbRingToolsModel';

const box = () => screen.getByTestId('screen-orb');

beforeEach(() => {
  localStorage.removeItem('mnemo:orb_screen');
  // The orb with her words (painted, named ring; a box that grows); « orb only »,
  // the default, is set by the test that pins it.
  localStorage.setItem('mnemo:orb_bare', 'false');
  (window.mnemo.orbFloat.set as unknown as { mockClear: () => void }).mockClear();
});

describe('ScreenOrb', () => {
  it('draws nothing while it is not pinned', () => {
    render(<ScreenOrb />);
    expect(screen.queryByTestId('screen-orb')).toBeNull();
  });

  it('sits on the screen, outside the board, centred where it was put', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 400 });
    const { container } = render(<div style={{ transform: 'scale(0.5)' }}><ScreenOrb /></div>);
    expect(container.querySelector('[data-testid="screen-orb"]')).toBeNull(); // not under the board
    expect(box().parentElement).toBe(document.body);
    expect(box().style.position).toBe('fixed');
    expect(box().style.left).toBe(`${300 - ORB_REST_SIZE / 2}px`);
    expect(box().style.top).toBe(`${400 - ORB_REST_SIZE / 2}px`);
  });

  it('is dragged by its ring and saved where it is shown', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 400 });
    render(<ScreenOrb />);
    const ring = box().querySelector('[title]') as HTMLElement;
    fireEvent.pointerDown(ring, { button: 0, clientX: 10, clientY: 10 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 })); });
    expect(box().style.left).toBe(`${350 - ORB_REST_SIZE / 2}px`);
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})); });
    expect(readScreenOrb()).toEqual({ open: true, cx: 350, cy: 430 });
  });

  it('grows around the orb for a conversation', async () => {
    writeScreenOrb({ open: true, cx: 600, cy: 400 });
    render(<ScreenOrb />);
    fireEvent.click(box().querySelector('[data-orb-anchor]') as Element);
    await screen.findByTestId('session');
    expect(box().style.width).toBe(`${ORB_LIVE_SIZE.width}px`);
  });

  it('keeps the size of her light, talking or not, in « orb only » (doc 156 §6)', async () => {
    writeOrbBare(true);
    writeScreenOrb({ open: true, cx: 600, cy: 400 });
    render(<ScreenOrb />);
    fireEvent.click(box().querySelector('[data-orb-anchor]') as Element);
    await screen.findByTestId('session');
    expect(box().style.width).toBe(`${ORB_BARE_SIZE}px`);
    expect(box().style.left).toBe(`${600 - ORB_BARE_SIZE / 2}px`);
    // A box that big takes no click: only her ring and the orb do, the board keeps the rest.
    expect(box().style.pointerEvents).toBe('none');
  });

  it('comes off the screen from its menu', async () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[0] as Element);
    await waitFor(() => expect(screen.queryByTestId('screen-orb')).toBeNull());
    expect(readScreenOrb().open).toBe(false);
  });

  it('goes out of Mnemosyne from its menu, and leaves the screen for it', async () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[1] as Element);
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(true);
    // Off the screen only once main CONFIRMED the floating orb is out.
    await waitFor(() => expect(readScreenOrb().open).toBe(false));
  });
});

describe('ScreenOrb — the edges, and the exclusive choice', () => {
  it('saves the place it is SHOWN at when dragged off the window', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    const ring = box().querySelector('[title]') as HTMLElement;
    fireEvent.pointerDown(ring, { button: 0, clientX: 300, clientY: 200 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: -5000, clientY: -5000 })); });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})); });
    // Pushed back against the top-left corner: the orb centre is half a box in,
    // and at rest her ring's row keeps its room under the title bar (doc 31 §14.10).
    const top = ringRowArea(orbFreeArea({ w: window.innerWidth, h: window.innerHeight }, 'left')).y;
    expect(readScreenOrb()).toEqual({ open: true, cx: ORB_REST_SIZE / 2, cy: top + ORB_REST_SIZE / 2 });
  });

  it('brings the floating orb home when the screen is chosen', async () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockResolvedValueOnce: (v: unknown) => void };
    state.mockResolvedValueOnce({ success: true, data: { open: true } }); // she is out
    render(<OrbPinMenu x={10} y={10} onClose={() => {}} />);
    await waitFor(() => expect((screen.getAllByRole('menuitem')[0] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByRole('menuitem')[0] as Element); // « pin to the screen »
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(false);
    expect(readScreenOrb().open).toBe(true);
  });
});

describe('ScreenOrb — a press on the orb is a press, not a drag', () => {
  it('does not move when the orb itself is pressed', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    const orb = box().querySelector('[data-orb-anchor]') as HTMLElement;
    fireEvent.pointerDown(orb, { button: 0, clientX: 10, clientY: 10 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200, clientY: 200 })); });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})); });
    expect(box().style.left).toBe(`${300 - ORB_REST_SIZE / 2}px`);
    expect(readScreenOrb()).toEqual({ open: true, cx: 300, cy: 200 });
  });
});

describe('ScreenOrb — above the cockpit, and never gone on a guess (verifier pass)', () => {
  it('sits above the cockpit cards (9150) and under the nav rail', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    expect(Number(box().style.zIndex)).toBeGreaterThan(9150);
    expect(Number(box().style.zIndex)).toBeLessThan(11000);
  });

  it('keeps « out of Mnemosyne » off while main has not answered, and stays on the screen', () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockReturnValueOnce: (v: unknown) => void };
    state.mockReturnValueOnce(new Promise(() => {}));
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    const [remove, out] = screen.getAllByRole('menuitem') as HTMLButtonElement[];
    expect(remove?.disabled).toBe(false); // putting her away never waits for main
    expect(out?.disabled).toBe(true);
    fireEvent.click(out as Element);
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
    expect(readScreenOrb().open).toBe(true);
  });

  it('stays on the screen when main refuses to take her out', async () => {
    const set = window.mnemo.orbFloat.set as unknown as { mockResolvedValueOnce: (v: unknown) => void };
    set.mockResolvedValueOnce({ success: false, error: 'no display' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    await waitFor(() => expect(window.mnemo.orbFloat.state).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[1] as Element);
    await new Promise(r => setTimeout(r, 10));
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(true);
    expect(readScreenOrb().open).toBe(true);
    expect(screen.getByTestId('screen-orb')).toBeTruthy();
    warn.mockRestore();
  });
});

describe('ScreenOrb — putting her away never waits, and every window follows (verifier pass)', () => {
  it('comes off the screen from its menu even while main is silent', async () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockReturnValueOnce: (v: unknown) => void };
    state.mockReturnValueOnce(new Promise(() => {}));
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[0] as Element);
    await waitFor(() => expect(screen.queryByTestId('screen-orb')).toBeNull());
    expect(readScreenOrb().open).toBe(false);
  });

  it('follows another window of the app moving or removing it', async () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    // Another window wrote the key: this one only hears the native storage event.
    localStorage.setItem('mnemo:orb_screen', JSON.stringify({ open: false, cx: 300, cy: 200 }));
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'mnemo:orb_screen' })); });
    await waitFor(() => expect(screen.queryByTestId('screen-orb')).toBeNull());
  });
});
