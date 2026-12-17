// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoListMenu.test.tsx — the door to the lists the strip hides.
 *
 * What it must get right: it shows EVERY list (that is the whole complaint it
 * answers), it closes on `pointerdown` rather than `mousedown` (the canvas pan
 * suppresses the compatibility mouse events, so a mousedown listener would
 * never fire on the plane), its trigger counts as inside, and it draws nothing
 * rather than parking itself at the top-left when its anchor is not laid out.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoListMenu, { type TodoListMenuEntry } from './TodoListMenu';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const lists: TodoListMenuEntry[] = [
  { key: 'wip', label: 'En cours', color: '#111', open: 4 },
  { key: 'perso', label: 'Perso', color: '#222', open: 0 },
  { key: 'other', label: 'Autre', color: '#333', open: 2 },
  { key: 'c-1', label: 'Courses', color: '#444', open: 7 },
  { key: 'c-2', label: 'Sprint', color: '#555', open: 1 },
];

/**
 * jsdom gives every element a 0x0 rect, and the component treats that as "not
 * laid out". So the anchor is measured on purpose here — the guard has its own
 * case below.
 */
function anchorWith(rect: Partial<DOMRect> | null): { current: HTMLElement | null } {
  const ref = createRef<HTMLElement>() as { current: HTMLElement | null };
  const button = document.createElement('button');
  button.textContent = 'lists';
  document.body.appendChild(button);
  if (rect) {
    button.getBoundingClientRect = () => ({
      top: 40, left: 100, bottom: 60, right: 140, width: 40, height: 20,
      x: 100, y: 40, toJSON: () => ({}), ...rect,
    }) as DOMRect;
  }
  ref.current = button;
  return ref;
}

function mount(over: Partial<React.ComponentProps<typeof TodoListMenu>> = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const anchorRef = (over.anchorRef ?? anchorWith({})) as React.RefObject<HTMLElement | null>;
  render(
    <TodoListMenu
      lists={lists}
      activeKey="other"
      anchorRef={anchorRef}
      onPick={onPick}
      onClose={onClose}
      t={t}
      {...over}
    />,
  );
  return { onPick, onClose, anchorRef };
}

beforeEach(() => { document.body.innerHTML = ''; });

describe('TodoListMenu', () => {
  it('shows EVERY list, which is the whole point — the strip already shows some', () => {
    mount();
    for (const list of lists) expect(screen.getByText(list.label)).toBeTruthy();
  });

  it('prints the open count it was handed, including a measured zero', () => {
    mount();
    const perso = screen.getByText('Perso').closest('button') as HTMLElement;
    expect(perso.textContent).toContain('0');
    const courses = screen.getByText('Courses').closest('button') as HTMLElement;
    expect(courses.textContent).toContain('7');
  });

  it('ticks the list the window is showing, and only that one', () => {
    mount();
    const checked = screen.getAllByRole('menuitemradio').filter(el => el.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(checked[0]?.textContent).toContain('Autre');
  });

  it('picking a list hands the KEY up and closes', () => {
    const { onPick, onClose } = mount();
    fireEvent.click(screen.getByText('Sprint'));
    expect(onPick).toHaveBeenCalledWith('c-2');
    expect(onClose).toHaveBeenCalled();
  });

  // 🪤 The canvas pan calls preventDefault on its own pointerdown, which kills
  // the compatibility mouse events. A menu listening for `mousedown` stays open
  // forever when you click the plane — the one place people click to dismiss.
  it('closes on a pointerdown outside, not on a mousedown', () => {
    const { onClose } = mount();
    fireEvent.mouseDown(document.body);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape — a menu you can only close with the mouse is one gesture short', () => {
    const { onClose } = mount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('counts its TRIGGER as inside, or it could never stay open', () => {
    const { onClose, anchorRef } = mount();
    fireEvent.pointerDown(anchorRef.current as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close when the press lands inside the menu itself', () => {
    const { onClose } = mount();
    fireEvent.pointerDown(screen.getByRole('menu'));
    expect(onClose).not.toHaveBeenCalled();
  });

  // 🎭 A position guessed before the first measurement is a menu painted where
  // the button is not. Nothing is drawn rather than something drawn wrong.
  it('draws NOTHING when its anchor has no measurable box', () => {
    mount({ anchorRef: anchorWith(null) as React.RefObject<HTMLElement | null> });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps itself on screen when the button sits near the right edge', () => {
    const wide = 320;
    Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true });
    mount({ anchorRef: anchorWith({ left: 300, right: 316 }) as React.RefObject<HTMLElement | null> });
    const panel = screen.getByRole('menu') as HTMLElement;
    // 232 wide + 8 of margin cannot start at 300 in a 320px window.
    expect(parseInt(panel.style.left, 10)).toBeLessThan(300);
    expect(parseInt(panel.style.left, 10)).toBeGreaterThanOrEqual(8);
  });
});
