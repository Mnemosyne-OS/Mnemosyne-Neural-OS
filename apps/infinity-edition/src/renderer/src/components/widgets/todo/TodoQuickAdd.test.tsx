// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoQuickAdd.test.tsx — the one-line composer of the distance view.
 *
 * What it must get right: it writes to the list the person CHOSE (preset to the
 * one on screen), it never hands up an empty task, and it closes only when the
 * parent says the write happened — a dialog that vanished on a failed save would
 * be the failure with an animation.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TodoQuickAdd from './TodoQuickAdd';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const lists = [
  { cat: { key: 'wip', color: 'var(--accent)' }, label: 'WIP' },
  { cat: { key: 'perso', color: '#00e5ff' }, label: 'Perso' },
  { cat: { key: 'c-x', color: '#ff9900', label: 'Courses' }, label: 'Courses' },
];

function mount(over: Partial<React.ComponentProps<typeof TodoQuickAdd>> = {}) {
  const onAdd = vi.fn(async () => true);
  const onClose = vi.fn();
  render(
    <TodoQuickAdd lists={lists} initialKey="perso" onAdd={onAdd} onClose={onClose} t={t} {...over} />,
  );
  return { onAdd, onClose };
}

describe('TodoQuickAdd', () => {
  it('renders every list as a chip, with the one on screen preselected', () => {
    mount();
    expect(screen.getByText('WIP')).toBeTruthy();
    expect(screen.getByText('Perso')).toBeTruthy();
    expect(screen.getByText('Courses')).toBeTruthy();
    expect(screen.getByTestId('todo-quick-add-list-perso').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('todo-quick-add-list-wip').getAttribute('aria-checked')).toBe('false');
  });

  it('is mounted outside the plane, on the document body', () => {
    mount();
    const dialog = screen.getByTestId('todo-quick-add');
    // Its backdrop is a direct child of body: nothing transformed sits above it.
    expect(screen.getByTestId('todo-quick-add-backdrop').parentElement).toBe(document.body);
    expect(dialog.getAttribute('role')).toBe('dialog');
  });

  it('adds to the preset list on Enter and closes once the write succeeded', async () => {
    const { onAdd, onClose } = mount();
    fireEvent.change(screen.getByTestId('todo-quick-add-text'), { target: { value: '  Call the notary  ' } });
    fireEvent.submit(screen.getByTestId('todo-quick-add'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith('perso', 'Call the notary'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('writes to the list the person picked instead', async () => {
    const { onAdd } = mount();
    fireEvent.click(screen.getByTestId('todo-quick-add-list-c-x'));
    expect(screen.getByTestId('todo-quick-add-list-c-x').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('todo-quick-add-list-perso').getAttribute('aria-checked')).toBe('false');
    fireEvent.change(screen.getByTestId('todo-quick-add-text'), { target: { value: 'Milk' } });
    fireEvent.click(screen.getByTestId('todo-quick-add-submit'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith('c-x', 'Milk'));
  });

  it('never hands up an empty task', () => {
    const { onAdd, onClose } = mount();
    fireEvent.change(screen.getByTestId('todo-quick-add-text'), { target: { value: '   ' } });
    expect((screen.getByTestId('todo-quick-add-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByTestId('todo-quick-add'));
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when the write failed', async () => {
    const onAdd = vi.fn(async () => false);
    const { onClose } = mount({ onAdd });
    fireEvent.change(screen.getByTestId('todo-quick-add-text'), { target: { value: 'Milk' } });
    fireEvent.submit(screen.getByTestId('todo-quick-add'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    // The draft is still there to retry with, not wiped by the failure.
    expect((screen.getByTestId('todo-quick-add-text') as HTMLInputElement).value).toBe('Milk');
  });

  it('falls back to the first list when the preset one no longer exists', async () => {
    const { onAdd } = mount({ initialKey: 'gone' });
    expect(screen.getByTestId('todo-quick-add-list-wip').getAttribute('aria-checked')).toBe('true');
    fireEvent.change(screen.getByTestId('todo-quick-add-text'), { target: { value: 'Milk' } });
    fireEvent.submit(screen.getByTestId('todo-quick-add'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith('wip', 'Milk'));
  });

  it('closes on the close button, on Escape, and on a press outside the panel', () => {
    const { onClose } = mount();
    fireEvent.click(screen.getByTitle('todo.far.close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    // 🪤 pointerdown, never mousedown: the canvas pan suppresses the latter.
    fireEvent.pointerDown(screen.getByTestId('todo-quick-add-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(3);

    // A press INSIDE the panel is not a dismissal.
    fireEvent.pointerDown(screen.getByTestId('todo-quick-add-text'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
