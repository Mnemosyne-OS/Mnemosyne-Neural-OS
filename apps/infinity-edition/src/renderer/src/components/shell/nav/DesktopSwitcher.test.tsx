// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DesktopSwitcher.test.tsx — the pager's promises.
 *
 * What it owes: a chip per world, the one you are in marked, a dot ONLY where
 * there are windows to come back to, an add button that disappears at the cap,
 * and a deletion that says what it closes before it closes it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { DesktopSwitcher, type DesktopChip } from './DesktopSwitcher';

/** The rail's saved fold choice. Written out, not imported: a component file exports components only (Fast Refresh). */
const FOLDED_KEY = 'mnemo:desktops-folded';

const THREE: DesktopChip[] = [
  { id: 'a', name: 'Pro', openWindows: 3, showsUnrouted: true },
  { id: 'b', name: '', openWindows: 0, showsUnrouted: false },
  { id: 'c', name: 'Perso', openWindows: 1, showsUnrouted: true },
];

function setup(over: Partial<Parameters<typeof DesktopSwitcher>[0]> = {}) {
  const handlers = {
    onSwitch: vi.fn(), onCreate: vi.fn(), onRename: vi.fn(), onRemove: vi.fn(),
  };
  const utils = render(
    <DesktopSwitcher
      desktops={THREE} activeId="a" canAdd vertical {...handlers} {...over} />,
  );
  return { handlers, ...utils };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('DesktopSwitcher — the chips', () => {
  it('draws one numbered chip per world', () => {
    setup();
    expect(screen.getByTestId('desktop-chip-a')).toHaveTextContent('1');
    expect(screen.getByTestId('desktop-chip-c')).toHaveTextContent('3');
  });

  it('marks the world you are in', () => {
    setup();
    expect(screen.getByTestId('desktop-chip-a')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('desktop-chip-b')).not.toHaveAttribute('aria-current');
  });

  it('names an unnamed world by its position, never "unnamed"', () => {
    setup();
    expect(screen.getByTestId('desktop-chip-b')).toHaveAttribute('aria-label', 'Desktop 2');
    expect(screen.getByTestId('desktop-chip-c')).toHaveAttribute('aria-label', 'Perso');
  });

  it('switches on click', () => {
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('desktop-chip-c'));
    expect(handlers.onSwitch).toHaveBeenCalledWith('c');
  });
});

describe('DesktopSwitcher — the dot', () => {
  it('marks a world that has windows waiting in it', () => {
    setup();
    expect(screen.getByTestId('desktop-dot-c')).toBeInTheDocument();
  });

  it('leaves an empty world bare — an empty one must be told apart at a glance', () => {
    setup();
    expect(screen.queryByTestId('desktop-dot-b')).not.toBeInTheDocument();
  });

  it('never dots the world you are already looking at', () => {
    setup();
    expect(screen.queryByTestId('desktop-dot-a')).not.toBeInTheDocument();
  });
});

describe('DesktopSwitcher — adding', () => {
  it('offers a new world', () => {
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('desktop-add'));
    expect(handlers.onCreate).toHaveBeenCalled();
  });

  it('drops the button at the cap rather than showing a dead one', () => {
    setup({ canAdd: false });
    expect(screen.queryByTestId('desktop-add')).not.toBeInTheDocument();
  });

  it('keeps the button at the free cap, with a lock, and its press still goes to onCreate', () => {
    const { handlers } = setup({ addLocked: true });
    expect(screen.getByTestId('desktop-add-lock')).toBeInTheDocument();
    expect(screen.getByTestId('desktop-add')).toHaveAttribute('aria-label', 'New desktop: license needed');
    fireEvent.click(screen.getByTestId('desktop-add'));
    expect(handlers.onCreate).toHaveBeenCalled();
  });

  it('wears no lock when a desktop can be made', () => {
    setup();
    expect(screen.queryByTestId('desktop-add-lock')).not.toBeInTheDocument();
  });
});

describe('DesktopSwitcher — renaming and deleting', () => {
  it('renames from the right-click menu', () => {
    const { handlers } = setup();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-c'));
    const input = screen.getByLabelText('Rename');
    fireEvent.change(input, { target: { value: 'Recherche' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(handlers.onRename).toHaveBeenCalledWith('c', 'Recherche');
    expect(screen.queryByTestId('desktop-menu')).not.toBeInTheDocument();
  });

  it('says how many windows a deletion closes BEFORE closing them', () => {
    const { handlers } = setup();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    fireEvent.click(screen.getByTestId('desktop-delete'));
    expect(screen.getByTestId('desktop-menu')).toHaveTextContent('3 open windows');
    // Still nothing done: the first click only arms it.
    expect(handlers.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('desktop-delete-confirm'));
    expect(handlers.onRemove).toHaveBeenCalledWith('a');
  });

  it('says the world is empty when it is, instead of "0 windows"', () => {
    const { handlers } = setup();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-b'));
    fireEvent.click(screen.getByTestId('desktop-delete'));
    expect(screen.getByTestId('desktop-menu')).toHaveTextContent('It is empty');
    expect(handlers.onRemove).not.toHaveBeenCalled();
  });

  it('refuses to arm on the last remaining world', () => {
    setup({ desktops: [THREE[0]!], activeId: 'a' });
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    const del = screen.getByTestId('desktop-delete');
    expect(del).toBeDisabled();
    fireEvent.click(del);
    expect(screen.queryByTestId('desktop-delete-confirm')).not.toBeInTheDocument();
  });

  it('keeps the whole menu on screen from a rail docked at the bottom', () => {
    // Field report: the rail at the bottom, delete armed, and the confirm
    // button sat below the screen — the menu was placed for a guessed height.
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const tall = this.getAttribute('data-testid') === 'desktop-menu';
      return { width: tall ? 224 : 0, height: tall ? 420 : 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    try {
      setup({ vertical: false, onToggleUnrouted: vi.fn() });
      fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'), { clientX: 400, clientY: window.innerHeight - 10 });
      fireEvent.click(screen.getByTestId('desktop-delete'));
      const menu = screen.getByTestId('desktop-menu');
      const top = parseFloat(menu.style.top);
      expect(top + 420).toBeLessThanOrEqual(window.innerHeight - 8);
      // Reachable even when the window is shorter than the menu.
      expect(menu.style.overflowY).toBe('auto');
      expect(menu.style.maxHeight).not.toBe('');
    } finally {
      rect.mockRestore();
    }
  });

  it('closes the menu on Escape without touching anything', () => {
    const { handlers } = setup();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('desktop-menu')).not.toBeInTheDocument();
    expect(handlers.onRename).not.toHaveBeenCalled();
    expect(handlers.onRemove).not.toHaveBeenCalled();
  });
});

/**
 * The box that keeps a board with no project from collecting every homeless
 * agent card (doc 110 §14.6). This is the only surface that can turn it back
 * on, so it must be drawn whenever those cards can exist.
 */
describe('DesktopSwitcher — cards with no home', () => {
  const withToggle = (over: Record<string, unknown> = {}) => {
    const onToggleUnrouted = vi.fn();
    const utils = setup({ onToggleUnrouted, ...over });
    return { onToggleUnrouted, ...utils };
  };

  it('draws no such row when the host offers no such gesture', () => {
    // A shell that has never held an agent card: a control about cards that
    // cannot exist is noise.
    setup();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    expect(screen.queryByTestId('desktop-unrouted-a')).not.toBeInTheDocument();
  });

  it('shows the state of the desktop the menu was opened on', () => {
    withToggle();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    expect(screen.getByTestId('desktop-unrouted-a')).toBeChecked();
    fireEvent.keyDown(document, { key: 'Escape' });
    // 🪤 The menu is one element reused per chip: a box reading the ACTIVE
    // desktop instead of the one right-clicked would pass the line above and
    // fail this one.
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-b'));
    expect(screen.getByTestId('desktop-unrouted-b')).not.toBeChecked();
  });

  it('asks for the opposite of what that desktop currently does', () => {
    const { onToggleUnrouted } = withToggle();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-c'));
    fireEvent.click(screen.getByTestId('desktop-unrouted-c'));
    expect(onToggleUnrouted).toHaveBeenCalledWith('c', false);
  });

  it('asks to show them again on a desktop that hides them', () => {
    const { onToggleUnrouted } = withToggle();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-b'));
    fireEvent.click(screen.getByTestId('desktop-unrouted-b'));
    expect(onToggleUnrouted).toHaveBeenCalledWith('b', true);
  });

  it('says what the box is for, not just its name', () => {
    withToggle();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    const menu = screen.getByTestId('desktop-menu');
    expect(menu).toHaveTextContent('Cards with no home');
    // The label alone names nothing a person can act on; the line under it is
    // what says which desktops this is meant for.
    expect(menu).toHaveTextContent(/Turn it off on a desktop/i);
  });

  it('leaves the rest of the menu alone', () => {
    const { handlers } = withToggle();
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'));
    fireEvent.click(screen.getByTestId('desktop-unrouted-a'));
    expect(handlers.onRename).not.toHaveBeenCalled();
    expect(handlers.onRemove).not.toHaveBeenCalled();
    // The menu stays open: the answer is visible in the switch, and a menu that
    // closed would hide the change the person just made.
    expect(screen.getByTestId('desktop-menu')).toBeInTheDocument();
  });
});

describe('DesktopSwitcher — folded on a short rail', () => {
  it('shows only the world you are in, as its place out of all of them', () => {
    setup({ compact: true, activeId: 'b' });
    expect(screen.getByTestId('desktop-pill')).toHaveTextContent('2/3');
    expect(screen.queryByTestId('desktop-chip-a')).toBeNull();
    expect(screen.queryByTestId('desktop-add')).toBeNull();
  });

  it('steps one world either way with the arrows', () => {
    const { handlers } = setup({ compact: true, activeId: 'b' });
    fireEvent.click(screen.getByTestId('desktop-prev'));
    fireEvent.click(screen.getByTestId('desktop-next'));
    expect(handlers.onSwitch.mock.calls).toEqual([['a'], ['c']]);
  });

  it('greys the arrow that has no world behind it', () => {
    const { handlers } = setup({ compact: true, activeId: 'a' });
    expect(screen.getByTestId('desktop-prev')).toBeDisabled();
    fireEvent.click(screen.getByTestId('desktop-prev'));
    expect(handlers.onSwitch).not.toHaveBeenCalled();
  });

  it('lists every world from the pill, and switches from the list', () => {
    const { handlers } = setup({ compact: true });
    fireEvent.click(screen.getByTestId('desktop-pill'));
    expect(screen.getByTestId('desktop-row-b')).toHaveTextContent('Desktop 2');
    expect(screen.getByTestId('desktop-row-a')).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByTestId('desktop-row-c'));
    expect(handlers.onSwitch).toHaveBeenCalledWith('c');
    expect(screen.queryByTestId('desktop-list')).toBeNull();
  });

  it('keeps the dot in the list, only where windows wait', () => {
    setup({ compact: true });
    fireEvent.click(screen.getByTestId('desktop-pill'));
    expect(screen.getByTestId('desktop-row-dot-c')).toBeInTheDocument();
    expect(screen.queryByTestId('desktop-row-dot-b')).toBeNull();
    expect(screen.queryByTestId('desktop-row-dot-a')).toBeNull();
  });

  it('moves the add button into the list, lock included', () => {
    const { handlers } = setup({ compact: true, addLocked: true });
    fireEvent.click(screen.getByTestId('desktop-pill'));
    fireEvent.click(screen.getByTestId('desktop-list-add'));
    expect(handlers.onCreate).toHaveBeenCalledTimes(1);
  });

  it('drops the add row at the cap', () => {
    setup({ compact: true, canAdd: false });
    fireEvent.click(screen.getByTestId('desktop-pill'));
    expect(screen.queryByTestId('desktop-list-add')).toBeNull();
  });

  it('still renames from a right-click on the pill', () => {
    const { handlers } = setup({ compact: true, activeId: 'c' });
    fireEvent.contextMenu(screen.getByTestId('desktop-pill'));
    fireEvent.change(screen.getByLabelText('Rename'), { target: { value: 'Atelier' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(handlers.onRename).toHaveBeenCalledWith('c', 'Atelier');
  });

  it('closes the list on a second press of the pill', () => {
    setup({ compact: true });
    fireEvent.click(screen.getByTestId('desktop-pill'));
    fireEvent.click(screen.getByTestId('desktop-pill'));
    expect(screen.queryByTestId('desktop-list')).toBeNull();
  });

  it('draws every chip when the rail has room', () => {
    setup({ compact: false });
    expect(screen.getByTestId('desktop-chip-a')).toBeInTheDocument();
    expect(screen.queryByTestId('desktop-pill')).toBeNull();
  });
});

describe('DesktopSwitcher — when it folds by itself', () => {
  const FOUR: DesktopChip[] = [...THREE, { id: 'd', name: '', openWindows: 0, showsUnrouted: false }];
  const original = window.matchMedia;
  /** A window narrower than the rail threshold: every width query matches. */
  function narrowWindow(narrow: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: narrow && query.includes('max-width'),
      media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  }
  afterEach(() => { window.matchMedia = original; });

  it('folds four worlds on a narrow window', () => {
    narrowWindow(true);
    setup({ desktops: FOUR, vertical: false });
    expect(screen.getByTestId('desktop-pill')).toHaveTextContent('1/4');
  });

  it('keeps three worlds as chips: they fit anywhere', () => {
    narrowWindow(true);
    setup({ vertical: false });
    expect(screen.getByTestId('desktop-chip-a')).toBeInTheDocument();
  });

  it('keeps every chip on a wide window', () => {
    narrowWindow(false);
    setup({ desktops: FOUR, vertical: false });
    expect(screen.queryByTestId('desktop-pill')).toBeNull();
  });
});

describe('DesktopSwitcher — folded by the person', () => {
  const FOUR: DesktopChip[] = [...THREE, { id: 'd', name: '', openWindows: 0, showsUnrouted: false }];
  const original = window.matchMedia;
  function narrowWindow(narrow: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: narrow && query.includes('max-width'),
      media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  }
  beforeEach(() => { localStorage.removeItem(FOLDED_KEY); narrowWindow(false); });
  afterEach(() => { window.matchMedia = original; localStorage.removeItem(FOLDED_KEY); });

  it('folds the chips into the pager on a wide rail, and spreads them back', () => {
    setup({ desktops: FOUR, vertical: false });
    fireEvent.click(screen.getByTestId('desktop-fold'));
    expect(screen.getByTestId('desktop-pill')).toHaveTextContent('1/4');
    expect(screen.queryByTestId('desktop-chip-a')).toBeNull();
    fireEvent.click(screen.getByTestId('desktop-fold'));
    expect(screen.getByTestId('desktop-chip-a')).toBeInTheDocument();
  });

  it('remembers the choice across a remount', () => {
    const first = setup({ desktops: FOUR, vertical: false });
    fireEvent.click(screen.getByTestId('desktop-fold'));
    first.unmount();
    setup({ desktops: FOUR, vertical: false });
    expect(screen.getByTestId('desktop-pill')).toBeInTheDocument();
  });

  it('draws no switch where the screen already folds: unfolding would push the dock off', () => {
    narrowWindow(true);
    setup({ desktops: FOUR, vertical: false });
    expect(screen.getByTestId('desktop-pill')).toBeInTheDocument();
    expect(screen.queryByTestId('desktop-fold')).toBeNull();
  });

  it('draws no switch when a host forces the layout', () => {
    setup({ compact: false });
    expect(screen.queryByTestId('desktop-fold')).toBeNull();
  });

  it('draws no switch for a single world', () => {
    setup({ desktops: THREE.slice(0, 1) });
    expect(screen.queryByTestId('desktop-fold')).toBeNull();
  });

  /** The pager sits at the rail's start: it spreads toward the end, folds back toward the start. */
  const foldArrow = () =>
    screen.getByTestId('desktop-fold').querySelector('[data-fold-dir]')?.getAttribute('data-fold-dir');

  it('on a row, points right to spread and left to fold', () => {
    setup({ desktops: FOUR, vertical: false });
    expect(foldArrow()).toBe('left');
    fireEvent.click(screen.getByTestId('desktop-fold'));
    expect(foldArrow()).toBe('right');
  });

  it('on a column, points down to spread and up to fold', () => {
    setup({ desktops: FOUR, vertical: true });
    expect(foldArrow()).toBe('up');
    fireEvent.click(screen.getByTestId('desktop-fold'));
    expect(foldArrow()).toBe('down');
  });

  it('draws the arrow, not a text glyph', () => {
    setup({ desktops: FOUR, vertical: false });
    expect(screen.getByTestId('desktop-fold').textContent).not.toMatch(/[«»]/);
  });
});
