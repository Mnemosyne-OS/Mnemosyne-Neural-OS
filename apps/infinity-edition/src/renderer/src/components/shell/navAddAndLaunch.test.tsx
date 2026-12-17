// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * navAddAndLaunch.test — an app picked in the dock's right-click menu.
 *
 * Field 2026-11-18: the app came back at its catalogue position, in the middle
 * of the dock, did not open, and nothing showed where it had gone. It now
 * lands at the END of the dock, opens, and its icon wears a ring for a moment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import NavBar from './NavBar';
import { JUST_ADDED_MS } from './nav/justAdded';
import { TOUR_RAIL_EVENT, type TourRailCommand } from '../../lib/tours/tourEvents';

function renderRail(onToggleWidget = vi.fn()) {
  render(
    <NavBar
      activeWidgets={[]}
      onToggleWidget={onToggleWidget}
      onOpenSettings={vi.fn()}
      onOpenGovernance={vi.fn()}
      onOrganizeGrid={vi.fn()}
      onToggleSolo={vi.fn()}
      soloActive={false}
    />,
  );
  return onToggleWidget;
}

function send(cmd: TourRailCommand) {
  act(() => { window.dispatchEvent(new CustomEvent(TOUR_RAIL_EVENT, { detail: cmd })); });
}

/** The ids of the dock's entries, in the order they are drawn. */
function dockIds(): string[] {
  return [...document.querySelectorAll('[data-tour="rail-dock"] [data-nav-item]')]
    .map(el => el.getAttribute('data-nav-item') ?? '')
    // The ⊕ that opens the Hub on Widgets is a door, not a docked app.
    .filter(id => id !== 'dock-add-widgets');
}

/** Opens the empty-dock menu and presses the first app it offers; returns its id. */
function addFirstMissingApp(): string {
  send({ type: 'open-menu', kind: 'dock', x: 40, y: 300 });
  // Not the capture browser: its icon opens a native window, not a board widget.
  const row = [...document.querySelectorAll<HTMLElement>('[data-dock-add]')]
    .find(el => el.getAttribute('data-dock-add') !== 'webcapture');
  if (!row) throw new Error('the default dock misses no app: nothing to add');
  const id = row.getAttribute('data-dock-add') ?? '';
  fireEvent.click(row);
  return id;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  localStorage.clear();
  window.mnemo.governance.getDuplicateClusters = vi.fn().mockResolvedValue({ success: true, data: { clusters: [] } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('an app added from the dock menu', () => {
  it('lands at the end of the dock, whatever its place in the catalogue', () => {
    renderRail();
    const before = dockIds();
    const id = addFirstMissingApp();
    expect(before).not.toContain(id);
    expect(dockIds()).toEqual([...before, id]);
  });


  it('opens', () => {
    const onToggleWidget = renderRail();
    const id = addFirstMissingApp();
    expect(onToggleWidget).toHaveBeenCalledTimes(1);
    expect(onToggleWidget).toHaveBeenCalledWith(id);
  });

  it('closes the menu, and marks the new icon only, for a moment', () => {
    renderRail();
    const id = addFirstMissingApp();
    expect(document.querySelector('[data-dock-ctx]')).toBeNull();
    const marked = [...document.querySelectorAll('.nav-just-added')].map(el => el.getAttribute('data-nav-item'));
    expect(marked).toEqual([id]);
    act(() => { vi.advanceTimersByTime(JUST_ADDED_MS + 1); });
    expect(document.querySelector('.nav-just-added')).toBeNull();
  });

  it('holds a folded rail out while the new icon is marked', () => {
    localStorage.setItem('mnemo:nav-collapsed', 'true');
    renderRail();
    addFirstMissingApp();
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(false);
    act(() => { vi.advanceTimersByTime(JUST_ADDED_MS + 1); });
    expect(screen.getByTestId('nav').hasAttribute('inert')).toBe(true);
  });
});

/**
 * The dock scroller, given a size along its axis, its entries laid one after
 * the other every 40 px on both axes (jsdom lays nothing out, and either axis
 * may be the rail's).
 */
function dockWithRoom(px: number): HTMLElement {
  const dock = document.querySelector<HTMLElement>('[data-tour="rail-dock"]');
  if (!dock) throw new Error('no dock');
  Object.defineProperty(dock, 'clientHeight', { configurable: true, value: px });
  Object.defineProperty(dock, 'clientWidth', { configurable: true, value: px });
  Array.from(dock.children).forEach((child, i) => {
    const at = i * 40;
    (child as HTMLElement).getBoundingClientRect = () =>
      ({ left: at, top: at, right: at + 36, bottom: at + 36, width: 36, height: 36, x: at, y: at, toJSON: () => ({}) }) as DOMRect;
  });
  return dock;
}
const plus = () => document.querySelector<HTMLElement>('[data-nav-item="dock-add-widgets"]');
/** Far past the last icon: the dock's free room. */
const EMPTY = { clientX: 5000, clientY: 5000 };
/** Over an entry's own box. */
const over = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { clientX: r.left + 10, clientY: r.top + 10 }; };
const firstIcon = (dock: HTMLElement) => {
  const icon = dock.querySelector<HTMLElement>('[data-nav-item]');
  if (!icon) throw new Error('empty dock');
  return icon;
};

describe('the dock ⊕ « Add widgets »', () => {
  it('is not there at rest', () => {
    renderRail();
    expect(plus()).toBeNull();
  });

  it('shows on hovering the empty room of a dock with room, and goes when the pointer leaves', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    fireEvent.pointerMove(dock, EMPTY);
    expect(plus()).not.toBeNull();
    fireEvent.pointerLeave(dock);
    expect(plus()).toBeNull();
  });

  it('🚨 does not show on a full dock', () => {
    renderRail();
    const dock = dockWithRoom(20);
    fireEvent.pointerMove(dock, EMPTY);
    expect(plus()).toBeNull();
  });

  it('does not show while hovering an icon', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    const icon = firstIcon(dock);
    fireEvent.pointerMove(icon, over(icon));
    expect(plus()).toBeNull();
  });

  it('🚨 does not show in the gap BETWEEN two icons: the icons are one block', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    // 38 px: past the first entry's box (0-36), before the next one (40).
    fireEvent.pointerMove(dock, { clientX: 38, clientY: 38 });
    expect(plus()).toBeNull();
  });

  it('🚨 goes again when the pointer moves from the empty room onto an icon', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    fireEvent.pointerMove(dock, EMPTY);
    expect(plus()).not.toBeNull();
    const icon = firstIcon(dock);
    fireEvent.pointerMove(icon, over(icon));
    expect(plus()).toBeNull();
  });

  it('stays while the pointer is on the ⊕ itself', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    fireEvent.pointerMove(dock, EMPTY);
    const p = plus();
    if (!p) throw new Error('no ⊕');
    fireEvent.pointerMove(p, EMPTY);
    expect(plus()).not.toBeNull();
  });

  it('opens the quick list (the empty-dock menu) on a right-click', () => {
    renderRail();
    const dock = dockWithRoom(5000);
    fireEvent.pointerMove(dock, EMPTY);
    const p = plus();
    if (!p) throw new Error('no ⊕');
    fireEvent.contextMenu(p);
    expect(document.querySelector('[data-dock-ctx]')).not.toBeNull();
    expect(document.querySelector('[data-dock-add]')).not.toBeNull();
  });
});
