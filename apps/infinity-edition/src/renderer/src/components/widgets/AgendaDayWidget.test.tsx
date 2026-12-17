// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaDayWidget.test.tsx — one day in its own window: it shows that day and
 * only that day, from the same file the Agenda window reads, and its composer
 * writes into that day.
 *
 * ⚠️ Dates derive from `Date.now()` (AgendaWidget.test's lesson): a test that
 * expires is worse than no test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));

import AgendaDayWidget from './AgendaDayWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { dayKey, emptyAgendaData, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'agendaday-x', x: 0, y: 0, width: 340, height: 420, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as Omit<React.ComponentProps<typeof AgendaDayWidget>, 'dayKey'>;

/** A day `offset` days from today, at 14:00 local. */
function day(offset: number): { key: string; at: number } {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + offset, 14, 0, 0, 0);
  return { key: dayKey(d.getTime()), at: d.getTime() };
}

const THE_DAY = day(3);
const OTHER_DAY = day(5);

function fileOnDisk(
  events: AgendaEvent[],
  tasks: Array<{ id: string; text: string; completed: boolean; dueAt?: number }> = [],
) {
  const agenda = emptyAgendaData();
  agenda.events = events;
  const todo = emptyTodoData();
  todo.wip = tasks;
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: unknown) => {
    const p = String(path);
    if (p.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify(agenda) };
    if (p.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(todo) };
    return { success: false, error: 'ENOENT' };
  });
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
});

describe('AgendaDayWidget', () => {
  it('shows the appointments and due tasks of its day, and nothing from another day', async () => {
    fileOnDisk(
      [
        { id: 'e1', title: 'Marque', startAt: THE_DAY.at },
        { id: 'e2', title: 'Elsewhere', startAt: OTHER_DAY.at },
      ],
      [
        { id: 't1', text: 'Pay the deposit', completed: false, dueAt: THE_DAY.at + 3_600_000 },
        { id: 't2', text: 'Already done', completed: true, dueAt: THE_DAY.at },
      ],
    );
    render(<AgendaDayWidget {...shell} dayKey={THE_DAY.key} />);
    await waitFor(() => expect(screen.getByText('Marque')).toBeTruthy());
    expect(screen.getByText('Pay the deposit')).toBeTruthy();
    expect(screen.queryByText('Elsewhere')).toBeNull();
    expect(screen.queryByText('Already done')).toBeNull();
    expect(screen.getByTestId('agenda-day-count').textContent).toBe('2');
    expect(screen.getByTestId('agenda-day-key').textContent).toBe(THE_DAY.key);
  });

  it('a calendar layer hidden in the Agenda is hidden here too (doc 168 §7.6)', async () => {
    localStorage.setItem('mnemo:agenda-hidden-layers', JSON.stringify(['google:primary']));
    try {
      fileOnDisk([
        { id: 'e1', title: 'Mine', startAt: THE_DAY.at },
        { id: 'e2', title: 'From Google', startAt: THE_DAY.at + 3_600_000, sourceId: 'google:primary:a' },
      ]);
      render(<AgendaDayWidget {...shell} dayKey={THE_DAY.key} />);
      await waitFor(() => expect(screen.getByText('Mine')).toBeTruthy());
      expect(screen.queryByText('From Google')).toBeNull();
    } finally {
      localStorage.removeItem('mnemo:agenda-hidden-layers');
    }
  });

  it('says the day is empty only once the file has been read', async () => {
    fileOnDisk([{ id: 'e2', title: 'Elsewhere', startAt: OTHER_DAY.at }]);
    render(<AgendaDayWidget {...shell} dayKey={THE_DAY.key} />);
    expect(screen.queryByTestId('agenda-day-empty')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('agenda-day-empty')).toBeTruthy());
  });

  it('names today as today, in words, rather than by its key', async () => {
    const today = day(0);
    fileOnDisk([]);
    render(<AgendaDayWidget {...shell} dayKey={today.key} />);
    // The test locale is English; the word is the Agenda window's own key.
    await waitFor(() => expect(screen.getByTestId('agenda-day-key').textContent).toBe('Today'));
  });

  it('writes a new appointment INTO its day through the composer', async () => {
    fileOnDisk([]);
    render(<AgendaDayWidget {...shell} dayKey={THE_DAY.key} />);
    const start = screen.getByTestId('agenda-start-input') as HTMLInputElement;
    await waitFor(() => expect(start.value.startsWith(`${THE_DAY.key}T`)).toBe(true));
    await waitFor(() => expect((screen.getByTestId('agenda-title-input') as HTMLInputElement).disabled).toBe(false));

    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Dentist' } });
    fireEvent.submit(start.closest('form') as HTMLFormElement);

    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const written = JSON.parse(String(vi.mocked(window.mnemo.dialog.writeFile).mock.calls.at(-1)?.[1]));
    const saved = written.events.find((e: AgendaEvent) => e.title === 'Dentist');
    expect(saved).toBeTruthy();
    expect(dayKey(saved.startAt)).toBe(THE_DAY.key);
    // And it is on screen in the same window, from the same store.
    await waitFor(() => expect(screen.getByText('Dentist')).toBeTruthy());
  });

  it('carries the day on its title bar', () => {
    fileOnDisk([]);
    render(<AgendaDayWidget {...shell} dayKey="2026-10-16" />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toMatch(/16/);
  });
});
