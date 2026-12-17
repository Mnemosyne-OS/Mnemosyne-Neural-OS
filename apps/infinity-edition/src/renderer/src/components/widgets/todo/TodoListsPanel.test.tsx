// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoListsPanel.test.tsx — the manager's two promises: a list is never deleted
 * with tasks in it, and dragging one by its grip reorders the strip without the
 * canvas ever seeing the gesture.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, createEvent, cleanup } from '@testing-library/react';
import TodoListsPanel from './TodoListsPanel';
import type { TodoCategory } from './todoShared';

const CATS: TodoCategory[] = [
  { key: 'wip', color: '#1' },
  { key: 'perso', color: '#2' },
  { key: 'other', color: '#3' },
  { key: 'c-1', label: 'Courses', color: '#4' },
];

/** Keys pass through, so an assertion names the key it is about. */
const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function show(over: Partial<React.ComponentProps<typeof TodoListsPanel>> = {}) {
  const handlers = {
    onSetPinOnDone: vi.fn(),
    onSetVaultMirror: vi.fn(),
    onAdd: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn().mockResolvedValue('ok' as const),
    onReorder: vi.fn(),
    onMoveNear: vi.fn(),
    onUnpinCompleted: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(
    <TodoListsPanel
      categories={CATS}
      counts={{ wip: 2, perso: 0, other: 0, 'c-1': 2 }}
      pinOnDone="ask"
      vaultMirror={false}
      doneOnBoard={0}
      t={t}
      {...handlers}
      {...over}
    />,
  );
  const row = (key: string) => {
    const el = view.container.querySelector(`[data-cat-key="${key}"]`);
    if (!(el instanceof HTMLElement)) throw new Error(`no row for ${key}`);
    return el;
  };
  return { ...handlers, row, view };
}

/** jsdom implements no DragEvent, so the payload has to be handed in. */
const DT = () => ({ effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn() });

/**
 * Aims at a row's top or bottom half and completes the gesture there.
 *
 * 🪤 jsdom builds a plain Event for a drag and drops `clientY` on the floor, so
 * the coordinate is defined by hand — without it every drop reads as the gap
 * below the row, and half the cases would pass for the wrong reason.
 */
function dropOn(row: HTMLElement, half: 'top' | 'bottom') {
  row.getBoundingClientRect = () => ({
    top: 0, bottom: 40, height: 40, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}),
  });
  const clientY = half === 'top' ? 5 : 35;
  for (const type of ['dragOver', 'drop'] as const) {
    const event = createEvent[type](row, { dataTransfer: DT() } as unknown as EventInit);
    Object.defineProperty(event, 'clientY', { value: clientY });
    fireEvent(row, event);
  }
}

function grab(row: HTMLElement) {
  const grip = row.querySelector('span[title="todo.lists.dragToOrder"]');
  if (!(grip instanceof HTMLElement)) throw new Error('no grip');
  fireEvent.mouseDown(grip);
  fireEvent.dragStart(row, { dataTransfer: DT() });
}

describe('TodoListsPanel — deleting', () => {
  it('refuses a custom list that holds tasks, and says how many', () => {
    const h = show();
    const del = screen.getByLabelText('todo.lists.delete_notEmpty:{"count":2}');
    expect(del).toBeDisabled();
    fireEvent.click(del);
    expect(h.onDelete).not.toHaveBeenCalled();
  });

  it('refuses the three originals for their own reason', () => {
    show();
    // perso is empty and still refuses: it is one of the three.
    expect(screen.getAllByLabelText('todo.lists.delete_builtin').length).toBe(3);
  });
});

describe('TodoListsPanel — the cards of tasks already done', () => {
  it('offers the sweep with its real count, and nothing when there is nothing', () => {
    const h = show({ doneOnBoard: 3 });
    fireEvent.click(screen.getByText('TODO.LISTS.ONDONE.APPLYNOW:{"COUNT":3}'));
    expect(h.onUnpinCompleted).toHaveBeenCalled();

    cleanup();
    show({ doneOnBoard: 0 });
    // 🎭 No button rather than a button that would do nothing.
    expect(screen.queryByText(/applynow/i)).toBeNull();
  });
});

describe('TodoListsPanel — dragging a list by its grip', () => {
  it('scrolls the panel when the pointer nears an edge', async () => {
    const h = show();
    const zone = h.view.container.firstElementChild as HTMLElement;
    // jsdom lays nothing out: the box and the scroll offset are stubbed so the
    // arithmetic under test has something real to read.
    zone.getBoundingClientRect = () => ({
      top: 100, bottom: 400, height: 300, left: 0, right: 300, width: 300, x: 0, y: 100,
      toJSON: () => ({}),
    });
    let scrolled = 0;
    Object.defineProperty(zone, 'scrollTop', {
      configurable: true,
      get: () => scrolled,
      set: (v: number) => { scrolled = v; },
    });

    grab(h.row('wip'));
    const over = createEvent.dragOver(zone, { dataTransfer: DT() } as unknown as EventInit);
    Object.defineProperty(over, 'clientY', { value: 380 }); // 20px from the bottom
    fireEvent(zone, over);
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    expect(scrolled).toBeGreaterThan(0);

    // 🚨 And it STOPS: a list that keeps scrolling after the drop is a list
    // that has run away with the page.
    const before = scrolled;
    fireEvent.dragEnd(h.row('wip'));
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(scrolled).toBe(before);
  });

  it('🪤 a row is draggable only while the grip is held', () => {
    // A permanently draggable row makes its name field unselectable: Chromium
    // hands the gesture to the drag instead of the caret, and renaming a list
    // with the mouse becomes impossible.
    const h = show();
    expect(h.row('wip').getAttribute('draggable')).toBe('false');
    fireEvent.mouseDown(h.row('wip').querySelector('span[title="todo.lists.dragToOrder"]')!);
    expect(h.row('wip').getAttribute('draggable')).toBe('true');
  });

  it('🚨 a release off the grip still disarms it — plain mouse events give no capture', () => {
    // Press on the grip, but the release lands somewhere else entirely (the
    // icon is 12px; a few pixels of drift is normal). `onMouseUp` on the grip
    // itself never fires for that — only a window-level listener sees every
    // release regardless of where it lands.
    const h = show();
    fireEvent.mouseDown(h.row('wip').querySelector('span[title="todo.lists.dragToOrder"]')!);
    expect(h.row('wip').getAttribute('draggable')).toBe('true');
    fireEvent.mouseUp(document.body);
    expect(h.row('wip').getAttribute('draggable')).toBe('false');
  });

  it('drops a list in the gap it was aimed at', () => {
    const h = show();
    grab(h.row('other'));
    dropOn(h.row('wip'), 'top');
    expect(h.onMoveNear).toHaveBeenCalledWith('other', 'wip', true);
  });

  it('reads the lower half as the gap below', () => {
    const h = show();
    grab(h.row('wip'));
    dropOn(h.row('perso'), 'bottom');
    expect(h.onMoveNear).toHaveBeenCalledWith('wip', 'perso', false);
  });

  it('does nothing when a list is dropped on itself', () => {
    const h = show();
    grab(h.row('perso'));
    dropOn(h.row('perso'), 'top');
    expect(h.onMoveNear).not.toHaveBeenCalled();
  });

  it('🚨 keeps the drop away from the canvas file-import handler', () => {
    // The canvas root listens for dragover/drop to import files. A row drag
    // that bubbled would open the capture flow over a gesture about ordering.
    const h = show();
    const onCanvasDrop = vi.fn();
    h.view.container.parentElement?.addEventListener('drop', onCanvasDrop);
    grab(h.row('other'));
    dropOn(h.row('wip'), 'top');
    expect(h.onMoveNear).toHaveBeenCalled();
    expect(onCanvasDrop).not.toHaveBeenCalled();
  });

  it('ignores a drag that is not ours', () => {
    // Nothing armed: a file dragged in from the desktop must reach the canvas.
    const h = show();
    const onCanvasDrop = vi.fn();
    h.view.container.parentElement?.addEventListener('drop', onCanvasDrop);
    dropOn(h.row('wip'), 'top');
    expect(h.onMoveNear).not.toHaveBeenCalled();
    expect(onCanvasDrop).toHaveBeenCalled();
  });
});

describe('its own vault', () => {
  // 🚨 OFF is the state a person must be able to READ, not infer from a button
  // that looks unpressed. The switch writes files into their vault when it is
  // on, so what it currently is has to be legible at a glance.
  it('says which way it is set, and hands the OPPOSITE up when pressed', () => {
    const handlers = show({ vaultMirror: false });
    const sw = screen.getByRole('switch', { name: /todo\.lists\.mirror/i });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.textContent).toBe('TODO.LISTS.MIRROR.OFF');
    fireEvent.click(sw);
    expect(handlers.onSetVaultMirror).toHaveBeenCalledWith(true);
  });

  it('reads as on when it is on, and turns back off', () => {
    const handlers = show({ vaultMirror: true });
    const sw = screen.getByRole('switch', { name: /todo\.lists\.mirror/i });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(sw.textContent).toBe('TODO.LISTS.MIRROR.ON');
    fireEvent.click(sw);
    expect(handlers.onSetVaultMirror).toHaveBeenCalledWith(false);
  });

  it('says what it costs and what it buys, next to the switch', () => {
    show();
    expect(screen.getByText('todo.lists.mirror.hint')).toBeTruthy();
  });
});


describe('asking before a tick', () => {
  // The « don't ask again » box lives in a dialog seen once; the way back to
  // being asked is this switch, and it must read which way it is set.
  it('is on by default, and pressing it stops the question', () => {
    window.localStorage.clear();
    show();
    const sw = screen.getByTestId('todo-confirm-done-switch');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    expect(window.localStorage.getItem('mnemo_todo_confirm_done')).toBe('never');
    expect(screen.getByTestId('todo-confirm-done-switch').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByTestId('todo-confirm-done-switch'));
    expect(window.localStorage.getItem('mnemo_todo_confirm_done')).toBe('ask');
  });
});
