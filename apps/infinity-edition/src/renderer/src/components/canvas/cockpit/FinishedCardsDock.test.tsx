// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FinishedCardsDock.test.tsx — the finished cards as a navigator (Tony, 2026-09-26:
 * « je cherche plus à les retrouver car elles sont éparpillées »).
 *
 * What would look like a working feature and is not: a row that says "this
 * desktop" for a card another desktop draws (the camera flies to empty space),
 * a card on NO board that sends the camera anywhere at all, a step that stops
 * at the end of the list, and a position that is forgotten at the next boot.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import FinishedDock from './FinishedCardsDock';
import {
  whereOf, stepIndex, parseDockPosition, dockAnchorStyle, cardSelector, DOCK_POSITION_KEY,
  parseDockPlacement, clampDock, orientationOf, freeAnchorStyle, squareFromBox,
} from './finishedDockModel';
import { resetFinishedDockPositionForTests } from './useFinishedDockPosition';
import { publishCards, pinCard, pinnedIds, resetCockpitForTests, finishedCards, getCockpitState } from './cockpitStore';
import * as pan from '../canvasPan';
import type { PinnedCard } from './cockpitStore';
import type { RoutableDesktop } from '../desktops/desktopProject';

const desktops: RoutableDesktop[] = [
  { id: 'os', name: 'dev OS', project: 'c:/dev/os' },
  { id: 'cafe', name: 'Bakery shop', project: 'c:/dev/bakery' },
  // Hides the cards no desktop claims.
  { id: 'compta', name: 'compta', showsUnrouted: false },
];

const entry = (key: string, tree: string | null, level: 'hud' | 'plane' = 'plane'): PinnedCard =>
  ({
    key, sourceId: `agent:${key}`,
    card: { id: key, title: key, tree, state: 'done' },
    pin: { level },
    publishedAt: 0,
  } as unknown as PinnedCard);

describe('whereOf — where a finished card can be seen', () => {
  it('a floating card is on screen, whatever the desktop', () => {
    expect(whereOf(entry('a', 'c:/dev/bakery', 'hud'), desktops, 'os')).toEqual({ kind: 'screen' });
  });

  it('a card anchored to this desktop is here', () => {
    expect(whereOf(entry('a', 'c:/dev/os'), desktops, 'os')).toEqual({ kind: 'here' });
  });

  it('a card anchored elsewhere names the desktop that draws it', () => {
    expect(whereOf(entry('a', 'c:/dev/bakery'), desktops, 'os'))
      .toEqual({ kind: 'desktop', desktopId: 'cafe', name: 'Bakery shop' });
  });

  it('an unclaimed card hidden here is found on a board that shows unclaimed cards', () => {
    expect(whereOf(entry('a', 'c:/elsewhere'), desktops, 'compta'))
      .toEqual({ kind: 'desktop', desktopId: 'os', name: 'dev OS' });
  });

  it('🎭 says NOWHERE when no desktop draws it, instead of pretending it is here', () => {
    const hiding: RoutableDesktop[] = [
      { id: 'a', name: 'a', showsUnrouted: false },
      { id: 'b', name: 'b', showsUnrouted: false },
    ];
    expect(whereOf(entry('x', 'c:/nobody'), hiding, 'a')).toEqual({ kind: 'nowhere' });
  });

  it('no desktops or an unknown active one: the plane draws everything, so here', () => {
    expect(whereOf(entry('a', 'c:/dev/bakery'), [], 'os')).toEqual({ kind: 'here' });
    expect(whereOf(entry('a', 'c:/dev/bakery'), desktops, null)).toEqual({ kind: 'here' });
  });
});

describe('stepIndex', () => {
  it('starts at the first forward and the last backward, and wraps both ends', () => {
    expect(stepIndex(null, 3, 1)).toBe(0);
    expect(stepIndex(null, 3, -1)).toBe(2);
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(1, 3, 1)).toBe(2);
  });
  it('a cursor left past the end (a card closed meanwhile) restarts, and an empty list has no step', () => {
    expect(stepIndex(5, 3, 1)).toBe(0);
    expect(stepIndex(null, 0, 1)).toBeNull();
  });
});

describe('position', () => {
  it('an unreadable position is the default, never a spot nobody chose', () => {
    expect(parseDockPosition('bottom-right')).toBe('bottom-right');
    expect(parseDockPosition('middle')).toBe('top-center');
    expect(parseDockPosition(null)).toBe('top-center');
  });
  it('anchors to the chosen edge, and centres only the centre spots', () => {
    expect(dockAnchorStyle('bottom-left', false)).toEqual({ bottom: 10, left: 16 });
    expect(dockAnchorStyle('top-center', false)).toMatchObject({ top: 10, left: '50%', transform: 'translateX(-50%)' });
  });
});

describe('a spot dragged by hand', () => {
  const vp = { w: 1200, h: 800 };

  it('is read back from storage, and an unreadable one is the default, never NaN', () => {
    expect(parseDockPlacement('{"x":120,"y":80}')).toEqual({ x: 120, y: 80 });
    expect(parseDockPlacement('{"x":"a","y":80}')).toBe('top-center');
    expect(parseDockPlacement('{broken')).toBe('top-center');
    expect(parseDockPlacement('bottom-left')).toBe('bottom-left');
  });

  it('keeps the whole square on a screen that shrank since, and leaves an unmeasured one alone', () => {
    expect(clampDock({ x: 5000, y: -40 }, 44, vp)).toEqual({ x: 1156, y: 0 });
    expect(clampDock({ x: 5000, y: -40 }, 44, { w: 0, h: 0 })).toEqual({ x: 5000, y: -40 });
  });

  it('opens its list INTO the screen: up from the bottom half, leftward from the right third', () => {
    expect(orientationOf({ x: 20, y: 20 }, 44, vp)).toEqual({ v: 'down', h: 'left' });
    expect(orientationOf({ x: 1100, y: 700 }, 44, vp)).toEqual({ v: 'up', h: 'right' });
    expect(orientationOf({ x: 580, y: 20 }, 44, vp)).toEqual({ v: 'down', h: 'center' });
  });

  it('reading the square back from the list it anchors gives the same square', () => {
    // The drag starts from whatever is drawn; if this inverse drifted, every
    // grab of the unfolded list would make it jump under the hand.
    for (const sq of [{ x: 20, y: 20 }, { x: 1100, y: 700 }, { x: 580, y: 600 }]) {
      const o = orientationOf(sq, 44, vp);
      const css = freeAnchorStyle(sq, 44, vp, o, true);
      const W = 280;
      const H = 300;
      const left = css.left !== undefined
        ? (css.transform ? css.left - W / 2 : css.left)
        : vp.w - (css.right as number) - W;
      const top = css.top !== undefined ? css.top : vp.h - (css.bottom as number) - H;
      expect(squareFromBox({ left, top, right: left + W, bottom: top + H }, 44, o, true)).toEqual(sq);
    }
  });
});

describe('cardSelector', () => {
  it('finds a floating card by its HUD box and an anchored one by its ornament', () => {
    expect(cardSelector(entry('k', null, 'hud'))).toBe('[data-cockpit-hud-card="k"]');
    expect(cardSelector(entry('k', null, 'plane'))).toBe('[data-ornament-id="cockpit-k"]');
  });
});

describe('FinishedDock', () => {
  const SRC = '@mnemosyne-plugins/ariadne';
  const dock = () => document.querySelector('[data-cockpit-finished-dock]') as HTMLElement | null;
  const row = (id: string) =>
    document.querySelector(`[data-cockpit-finished-row$="${id}"] button`) as HTMLElement;

  function seed(cards: { id: string; level: 'hud' | 'plane'; tree?: string }[]): PinnedCard[] {
    const now = Date.now();
    publishCards(SRC, cards.map(c => ({ id: c.id, title: c.id, state: 'done', tone: 'live', tree: c.tree })), now);
    for (const c of cards) pinCard(SRC, c.id, { level: c.level, at: { x: 10, y: 10 }, unlessDismissed: true });
    return finishedCards(getCockpitState(), false);
  }

  beforeEach(() => {
    resetCockpitForTests();
    resetFinishedDockPositionForTests();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('folds into a square that says how many, one dot per card', () => {
    const entries = seed([{ id: 'a', level: 'hud' }, { id: 'b', level: 'plane' }]);
    render(<FinishedDock entries={entries} includeKept={false} />);
    expect(dock()!.textContent).toBe('2');
    expect(dock()!.querySelectorAll('span > span')).toHaveLength(2);
    expect(document.querySelector('[data-cockpit-finished-panel]')).toBeNull();
  });

  it('a card on this board: the press flies the camera to IT, and moves nothing', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const entries = seed([{ id: 'a', level: 'plane' }]);
    const before = JSON.stringify(getCockpitState().pins);
    render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(row('a')); });
    expect(focus).toHaveBeenCalledWith(cardSelector(entries[0]!));
    expect(JSON.stringify(getCockpitState().pins)).toBe(before);
  });

  it('a floating card is already on screen: no camera trip, it is rung instead', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const entries = seed([{ id: 'a', level: 'hud' }]);
    const box = document.createElement('div');
    box.setAttribute('data-cockpit-hud-card', entries[0]!.key);
    document.body.appendChild(box);
    render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(row('a')); });
    expect(focus).not.toHaveBeenCalled();
    expect(box.classList.contains('cockpit-found')).toBe(true);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(box.classList.contains('cockpit-found')).toBe(false);
    box.remove();
  });

  it('a card on another desktop: switches there, then flies once the card is drawn', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const entries = seed([{ id: 'a', level: 'plane', tree: 'c:/dev/bakery' }]);
    const onSwitch = vi.fn();
    render(<FinishedDock entries={entries} includeKept={false} desktops={desktops} activeDesktopId="os" onSwitchDesktop={onSwitch} />);
    act(() => { fireEvent.click(dock()!); });
    expect(document.body.textContent).toContain('Bakery shop');
    act(() => { fireEvent.click(row('a')); });
    expect(onSwitch).toHaveBeenCalledWith('cafe');
    // Not drawn yet: no trip to empty space.
    act(() => { vi.advanceTimersByTime(50); });
    expect(focus).not.toHaveBeenCalled();

    const box = document.createElement('div');
    box.setAttribute('data-ornament-id', `cockpit-${entries[0]!.key}`);
    document.body.appendChild(box);
    act(() => { vi.advanceTimersByTime(50); });
    expect(focus).toHaveBeenCalledWith(cardSelector(entries[0]!));
    box.remove();
  });

  it('🎭 the other desktop never draws it: SAYS so after the wait, instead of silence', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const entries = seed([{ id: 'a', level: 'plane', tree: 'c:/dev/bakery' }]);
    render(<FinishedDock entries={entries} includeKept={false} desktops={desktops} activeDesktopId="os" onSwitchDesktop={vi.fn()} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(row('a')); });
    act(() => { vi.advanceTimersByTime(2500); });
    expect(focus).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')).toBeTruthy();
  });

  it('🎭 a card on no board sends the camera NOWHERE and says why', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const onSwitch = vi.fn();
    const hiding: RoutableDesktop[] = [{ id: 'a', name: 'a', showsUnrouted: false }];
    const entries = seed([{ id: 'x', level: 'plane', tree: 'c:/nobody' }]);
    render(<FinishedDock entries={entries} includeKept={false} desktops={hiding} activeDesktopId="a" onSwitchDesktop={onSwitch} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(row('x')); });
    expect(focus).not.toHaveBeenCalled();
    expect(onSwitch).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')).toBeTruthy();
  });

  it('› steps through every card and comes back to the first', () => {
    const focus = vi.spyOn(pan, 'requestElementFocus');
    const entries = seed([{ id: 'a', level: 'plane' }, { id: 'b', level: 'plane' }]);
    render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    const next = document.querySelectorAll('[data-cockpit-finished-panel] button')[1] as HTMLElement;
    act(() => { fireEvent.click(next); });
    act(() => { fireEvent.click(next); });
    act(() => { fireEvent.click(next); });
    expect(focus.mock.calls.map(c => c[0])).toEqual(
      [cardSelector(entries[0]!), cardSelector(entries[1]!), cardSelector(entries[0]!)],
    );
  });

  it('close all frames what is left of the board, once, and only when something closed', () => {
    const recenter = vi.spyOn(pan, 'requestCanvasRecenter');
    const entries = seed([{ id: 'a', level: 'hud' }, { id: 'b', level: 'plane' }]);
    const { rerender } = render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(document.querySelector('[data-cockpit-clear-finished]')!); });
    expect(pinnedIds(SRC)).toEqual([]);
    expect(recenter).toHaveBeenCalledTimes(1);

    // A stale list (its cards already gone): the press closes nothing, so the
    // view the person is looking at stays where it is.
    rerender(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    act(() => { fireEvent.click(document.querySelector('[data-cockpit-clear-finished]')!); });
    expect(recenter).toHaveBeenCalledTimes(1);
  });

  it('closes one card from its row, and only that one', () => {
    const entries = seed([{ id: 'a', level: 'hud' }, { id: 'b', level: 'hud' }]);
    render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    const x = document.querySelector('[data-cockpit-finished-row$="a"] > button:last-child') as HTMLElement;
    act(() => { fireEvent.click(x); });
    expect(pinnedIds(SRC)).toEqual(['b']);
  });

  it('drags the square anywhere, remembers the spot, and the release is not a click', () => {
    const entries = seed([{ id: 'a', level: 'hud' }]);
    vi.spyOn(pan, 'getCanvasViewport').mockReturnValue({ w: 1200, h: 800 });
    const { unmount } = render(<FinishedDock entries={entries} includeKept={false} />);
    fireEvent.pointerDown(dock()!, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 130, clientY: 90 });
    // Live, not stored yet.
    expect(localStorage.getItem(DOCK_POSITION_KEY)).toBeNull();
    act(() => { fireEvent.pointerUp(window, { pointerId: 1, clientX: 130, clientY: 90 }); });
    act(() => { fireEvent.click(dock()!); });
    expect(document.querySelector('[data-cockpit-finished-panel]')).toBeNull();
    expect(JSON.parse(localStorage.getItem(DOCK_POSITION_KEY)!)).toEqual({ x: 120, y: 80 });
    unmount();
    render(<FinishedDock entries={entries} includeKept={false} />);
    const wrap = dock()!.parentElement as HTMLElement;
    expect(wrap.style.left).toBe('120px');
    expect(wrap.style.top).toBe('80px');
  });

  it('a press that did not travel opens the list and moves nothing', () => {
    const entries = seed([{ id: 'a', level: 'hud' }]);
    render(<FinishedDock entries={entries} includeKept={false} />);
    fireEvent.pointerDown(dock()!, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 11, clientY: 11 });
    act(() => { fireEvent.pointerUp(window, { pointerId: 2, clientX: 11, clientY: 11 }); });
    act(() => { fireEvent.click(dock()!); });
    expect(document.querySelector('[data-cockpit-finished-panel]')).toBeTruthy();
    expect(localStorage.getItem(DOCK_POSITION_KEY)).toBeNull();
  });

  it('remembers where the person put it', () => {
    const entries = seed([{ id: 'a', level: 'hud' }]);
    const { unmount } = render(<FinishedDock entries={entries} includeKept={false} />);
    act(() => { fireEvent.click(dock()!); });
    const moveBtn = document.querySelectorAll('[data-cockpit-finished-panel] button')[3] as HTMLElement;
    act(() => { fireEvent.click(moveBtn); });
    act(() => { fireEvent.click(document.querySelector('[data-dock-position="bottom-right"]')!); });
    expect(localStorage.getItem(DOCK_POSITION_KEY)).toBe('bottom-right');
    unmount();
    render(<FinishedDock entries={entries} includeKept={false} />);
    expect((dock()!.parentElement as HTMLElement).style.bottom).toBe('10px');
    expect((dock()!.parentElement as HTMLElement).style.right).toBe('16px');
  });
});
