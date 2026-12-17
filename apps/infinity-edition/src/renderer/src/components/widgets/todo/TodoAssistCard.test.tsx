// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoAssistCard from './TodoAssistCard';
import { emptyTodoData, type Task, type TodoData } from './todoShared';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

const NOW = 1_800_000_000_000;
const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, text: id, completed: false, ...extra });

function data(extra: Partial<TodoData>): TodoData {
  return { ...emptyTodoData(), ...extra };
}

describe('TodoAssistCard (doc 221)', () => {
  it('renders nothing while both rules are off', () => {
    const { container } = render(<TodoAssistCard data={data({ wip: [task('a')] })} now={NOW} onDone={vi.fn()} t={t} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the locked line with the unlock count', () => {
    const d = data({ wip: [task('a'), task('b')], assist: { cap: { on: true, max: 1, grace: 1, unlockAt: 0 } } });
    render(<TodoAssistCard data={d} now={NOW} onDone={vi.fn()} t={t} />);
    expect(screen.getByTestId('todo-assist-cap').textContent).toContain('todo.assist.capLocked');
  });

  it('the locked line opens the setting that lifts it: Settings › Notifications (2026-11-14, TODO-1)', () => {
    const d = data({ wip: [task('a'), task('b')], assist: { cap: { on: true, max: 1, grace: 1, unlockAt: 0 } } });
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    try {
      render(<TodoAssistCard data={d} now={NOW} onDone={vi.fn()} t={t} />);
      fireEvent.click(screen.getByRole('button', { name: /todo\.capSettings/ }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(consumeSettingsDeepLink()).toEqual({ page: 'notifications' });
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
    }
  });

  it('suggests the overdue task, Done ticks it, Another sets it aside', () => {
    const onDone = vi.fn();
    const d = data({
      wip: [task('late', { dueAt: NOW - 86_400_000 }), task('plain')],
      assist: { pick: { on: true, mode: 'smart', count: 1, horizonDays: 3 } },
    });
    render(<TodoAssistCard data={d} now={NOW} onDone={onDone} t={t} />);
    expect(screen.getByText('late')).toBeTruthy();
    expect(screen.getByText('todo.assist.reason.overdue')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'todo.assist.done' }));
    expect(onDone).toHaveBeenCalledWith('late');
    fireEvent.click(screen.getByRole('button', { name: 'todo.assist.other' }));
    expect(screen.getByText('plain')).toBeTruthy();
  });
});
