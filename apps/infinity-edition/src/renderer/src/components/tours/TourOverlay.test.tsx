// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TourOverlay.test — the running tour (doc 247 §2-§3): the veil with its hole,
 * the bubble's walk, « À toi », fail open on a missing target, and the rail
 * held then released.
 *
 * jsdom has no layout: each target gets a stubbed `getBoundingClientRect`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import TourOverlay from './TourOverlay';
import { MENU_BASICS, MENU_RIGHT_CLICK } from '../../lib/tours/menuTours';
import { TOUR_RAIL_EVENT, type TourRailCommand } from '../../lib/tours/tourEvents';

const added: HTMLElement[] = [];

function place(html: string, rect: { left: number; top: number; width: number; height: number }): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  const el = host.firstElementChild as HTMLElement;
  el.getBoundingClientRect = () => ({
    ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON: () => rect,
  }) as DOMRect;
  document.body.appendChild(el);
  added.push(el);
  return el;
}

let rail: TourRailCommand[] = [];
const onRail = (e: Event) => { rail.push((e as CustomEvent<TourRailCommand>).detail); };

function frames(ms: number) {
  act(() => { vi.advanceTimersByTime(ms); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  rail = [];
  window.addEventListener(TOUR_RAIL_EVENT, onRail);
});
afterEach(() => {
  cleanup();
  window.removeEventListener(TOUR_RAIL_EVENT, onRail);
  for (const el of added.splice(0)) el.remove();
  vi.useRealTimers();
});

describe('a tour over the rail', () => {
  it('lights the target, blocks the rest, and walks with the bubble', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(50);
    expect(screen.getAllByTestId('tour-veil')).toHaveLength(4);
    expect(screen.getByTestId('tour-ring')).toBeTruthy();
    expect(screen.getByTestId('tour-counter').textContent).toBe('1 / 6');
    expect(screen.getByTestId('tour-body').textContent).toContain('Everything starts here');

    fireEvent.click(screen.getByTestId('tour-next'));
    frames(50);
    expect(screen.getByTestId('tour-counter').textContent).toBe('2 / 6');
  });

  it('drops its veil when the target never shows (fail open) and offers to skip', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(50);
    fireEvent.click(screen.getByTestId('tour-next'));   // the orb: no such button here
    frames(400);
    expect(screen.queryAllByTestId('tour-veil')).toHaveLength(0);   // no hole yet, so no veil either
    frames(1500);
    expect(screen.queryAllByTestId('tour-veil')).toHaveLength(0);
    expect(screen.getByTestId('tour-body').textContent).toContain('not visible');
    expect(screen.getByTestId('tour-next').textContent).toBe('Skip');
  });

  it('holds the rail for the whole tour, and on leaving closes its menu and releases it', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    const { unmount } = render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />);
    expect(rail[0]).toEqual({ type: 'hold', on: true });
    rail = [];
    unmount();
    expect(rail).toEqual([{ type: 'close-menu' }, { type: 'hold', on: false }]);
  });

  it('lives in <body>, and its presses never reach the canvas it is mounted in', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    const canvasPress = vi.fn();
    const canvasMenu = vi.fn();
    const canvasWheel = vi.fn();
    render(
      <div data-testid="canvas" onPointerDown={canvasPress} onContextMenu={canvasMenu} onWheel={canvasWheel}>
        <TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />
      </div>,
    );
    frames(50);
    const band = screen.getAllByTestId('tour-veil')[0]!;
    expect(screen.getByTestId('canvas').contains(band)).toBe(false);
    fireEvent.pointerDown(band);
    fireEvent.contextMenu(band);
    fireEvent.wheel(band);
    fireEvent.pointerDown(screen.getByTestId('tour-bubble'));
    expect(canvasPress).not.toHaveBeenCalled();
    expect(canvasMenu).not.toHaveBeenCalled();
    expect(canvasWheel).not.toHaveBeenCalled();
  });

  it('walks with the arrows, and leaves modified arrows to their own shortcuts', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(20);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    frames(20);
    expect(screen.getByTestId('tour-counter').textContent).toBe('2 / 6');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    frames(20);
    expect(screen.getByTestId('tour-counter').textContent).toBe('1 / 6');

    const shortcut = vi.fn();
    window.addEventListener('keydown', shortcut);
    try {
      fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true, altKey: true });   // next desktop
      fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });                   // view back
    } finally {
      window.removeEventListener('keydown', shortcut);
    }
    frames(20);
    expect(screen.getByTestId('tour-counter').textContent).toBe('1 / 6');
    expect(shortcut).toHaveBeenCalledTimes(2);
  });

  it('never takes the keys of a text field', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    const onExit = vi.fn();
    render(<TourOverlay tour={MENU_BASICS} onExit={onExit} onStartTour={vi.fn()} />);
    const field = place('<input />', { left: 60, top: 60, width: 120, height: 24 });
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    fireEvent.keyDown(field, { key: 'Escape' });
    frames(20);
    expect(screen.getByTestId('tour-counter').textContent).toBe('1 / 6');
    expect(onExit).not.toHaveBeenCalled();
  });

  it('leaves the hole clickable: the ring and the ghost never take a press', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(50);
    expect(screen.getByTestId('tour-ring').style.pointerEvents).toBe('none');
    expect(screen.getByTestId('tour-ghost').style.pointerEvents).toBe('none');
  });

  it('leaves on Escape', () => {
    const onExit = vi.fn();
    render(<TourOverlay tour={MENU_BASICS} onExit={onExit} onStartTour={vi.fn()} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('ends on a card that offers the next tour', () => {
    place('<nav data-testid="nav"></nav>', { left: 0, top: 0, width: 52, height: 700 });
    const onStartTour = vi.fn();
    render(<TourOverlay tour={MENU_BASICS} onExit={vi.fn()} onStartTour={onStartTour} />);
    for (let i = 0; i < MENU_BASICS.steps.length; i++) {
      fireEvent.click(screen.getByTestId('tour-next'));
      frames(20);
    }
    expect(screen.queryByTestId('tour-counter')).toBeNull();
    fireEvent.click(screen.getByTestId('tour-next-tour'));
    expect(onStartTour).toHaveBeenCalledWith('menu-right-click');
  });
});

describe('the right-click tour', () => {
  function dock() {
    const d = place('<div data-tour="rail-dock"></div>', { left: 0, top: 100, width: 52, height: 400 });
    const app = document.createElement('button');
    app.setAttribute('data-nav-item', 'notes');
    app.setAttribute('draggable', 'true');
    app.getBoundingClientRect = () => ({ left: 8, top: 110, width: 36, height: 36, x: 8, y: 110, right: 44, bottom: 146, toJSON: () => null }) as DOMRect;
    d.appendChild(app);
    return d;
  }

  it('the ghost asks the rail for the real app menu, never for a write', () => {
    dock();
    render(<TourOverlay tour={MENU_RIGHT_CLICK} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(2000);
    const open = rail.find(c => c.type === 'open-menu');
    expect(open).toEqual({ type: 'open-menu', kind: 'item', itemId: 'notes', x: 26, y: 128 });
    expect(rail.every(c => c.type === 'hold' || c.type === 'open-menu' || c.type === 'close-menu')).toBe(true);
  });

  it('a press still on its way when the step is left never fires on the next one', () => {
    dock();
    render(<TourOverlay tour={MENU_RIGHT_CLICK} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(150);                                        // the ghost is gliding, its press not yet due
    fireEvent.click(screen.getByTestId('tour-next'));   // « À toi » before the press
    frames(2000);
    expect(rail.some(c => c.type === 'open-menu')).toBe(false);
  });

  it('on a folded rail, waits for the slide to end and opens the menu where the app landed', () => {
    const d = dock();
    const app = d.querySelector('button') as HTMLElement;
    let left = -48;   // still off screen: the rail starts its 250 ms slide when the tour holds it
    app.getBoundingClientRect = () => ({ left, top: 110, width: 36, height: 36, x: left, y: 110, right: left + 36, bottom: 146, toJSON: () => null }) as DOMRect;
    render(<TourOverlay tour={MENU_RIGHT_CLICK} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(150);
    left = -20;       // mid-slide
    frames(100);
    left = 8;         // landed
    frames(2000);
    const open = rail.find(c => c.type === 'open-menu');
    expect(open).toEqual({ type: 'open-menu', kind: 'item', itemId: 'notes', x: 26, y: 128 });
  });

  it('the empty-dock right-click lands after the last app, never on an icon', () => {
    const d = dock();
    // A second app right on the dock's centre (y 300): aiming at the centre would hit it.
    const second = document.createElement('button');
    second.setAttribute('data-nav-item', 'agenda');
    second.setAttribute('draggable', 'true');
    second.getBoundingClientRect = () => ({ left: 8, top: 280, width: 36, height: 36, x: 8, y: 280, right: 44, bottom: 316, toJSON: () => null }) as DOMRect;
    d.appendChild(second);
    render(<TourOverlay tour={MENU_RIGHT_CLICK} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(50);
    fireEvent.click(screen.getByTestId('tour-next'));   // « À toi »
    frames(50);
    fireEvent.click(screen.getByTestId('tour-next'));   // skip it: the empty-dock step
    frames(2000);
    const open = rail.filter(c => c.type === 'open-menu').at(-1);
    expect(open).toMatchObject({ type: 'open-menu', kind: 'dock', x: 26 });
    const y = (open as { y: number }).y;
    expect(y).toBeGreaterThan(316);   // below the last app (280 → 316)
    expect(y).toBeLessThanOrEqual(500);
  });

  it('« À toi » moves on by itself once the person opened a menu, not on the menu left from before', () => {
    dock();
    const leftover = place('<div data-dock-ctx></div>', { left: 60, top: 110, width: 200, height: 200 });
    render(<TourOverlay tour={MENU_RIGHT_CLICK} onExit={vi.fn()} onStartTour={vi.fn()} />);
    frames(50);
    fireEvent.click(screen.getByTestId('tour-next'));
    frames(100);
    expect(screen.getByTestId('tour-counter').textContent).toBe('2 / 4');   // the leftover menu does not count
    expect(rail.at(-1)).toEqual({ type: 'close-menu' });

    leftover.remove();                                                      // the close lands
    frames(50);
    expect(screen.getByTestId('tour-waiting')).toBeTruthy();
    place('<div data-dock-ctx></div>', { left: 60, top: 160, width: 200, height: 200 });   // the person's right-click
    frames(50);
    expect(screen.getByTestId('tour-counter').textContent).toBe('3 / 4');
  });
});
