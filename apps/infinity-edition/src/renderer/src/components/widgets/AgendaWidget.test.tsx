// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget.test.tsx — the seam between the month grid and the rest of
 * the widget: picking a day or a range actually filters the list AND
 * retargets the composer, the exact wiring a per-file unit test on either
 * side cannot see.
 *
 * ⚠️ Every date here is derived from `Date.now()`, never written out. The
 * first version of this file picked days in September 2026 and drove them by
 * `[data-date="2026-09-10"]`: the grid opens on the CURRENT month, so from
 * October 2026 onward those cells simply do not exist and `querySelector(…)!`
 * would have thrown. A test that expires is worse than no test, because for
 * a while it is green.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { dayKey, emptyAgendaData, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'agenda', x: 0, y: 0, width: 360, height: 480, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

/**
 * A day inside the month the grid is showing, `offset` days from the 1st.
 * Kept inside the first fortnight so both a day before and a day after it
 * exist in the same month whatever month this runs in.
 */
function dayOfThisMonth(offset: number): { key: string; at: number } {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), 1 + offset, 14, 0, 0, 0);
  return { key: dayKey(d.getTime()), at: d.getTime() };
}

const DENTIST = dayOfThisMonth(9);

function fileOnDisk(events: AgendaEvent[] = [{ id: 'ev1', title: 'Dentist', startAt: DENTIST.at }]) {
  const agenda = emptyAgendaData();
  agenda.events = events;
  const todo = emptyTodoData();
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: unknown) => {
    const p = String(path);
    if (p.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify(agenda) };
    if (p.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(todo) };
    return { success: false, error: 'ENOENT' };
  });
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

function cell(key: string): HTMLElement {
  const el = document.querySelector(`[data-date="${key}"]`);
  if (!el) throw new Error(`no cell for ${key} in the rendered month`);
  return el as HTMLElement;
}

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
  fileOnDisk();
});

describe('AgendaWidget — month grid ↔ list ↔ composer', () => {
  it('picking the day an event falls on shows only that day, and clicking again clears it', async () => {
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));

    const startInput = () => screen.getByTestId('agenda-start-input') as HTMLInputElement;
    const originalTime = startInput().value.slice(11, 16);

    fireEvent.pointerDown(cell(DENTIST.key));
    fireEvent.pointerUp(window);
    // Only the DATE moves — the time the smart default picked is kept.
    await waitFor(() => expect(startInput().value).toBe(`${DENTIST.key}T${originalTime}`));
    expect(screen.getByText('Dentist')).toBeTruthy();
    expect(cell(DENTIST.key).getAttribute('data-selected')).toBe('true');

    // Clicking the same day again clears the filter (deselecting must not
    // discard what the person was mid-typing in the composer, so its date
    // is left as-is — only the grid's own selection state is checked here).
    fireEvent.pointerDown(cell(DENTIST.key));
    fireEvent.pointerUp(window);
    await waitFor(() => expect(cell(DENTIST.key).getAttribute('data-selected')).toBe('false'));
  });

  it('dragging a range across days sets the composer to an all-day span', async () => {
    const from = dayOfThisMonth(4);
    const to = dayOfThisMonth(6);
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));

    fireEvent.pointerDown(cell(from.key));
    fireEvent.pointerEnter(cell(to.key));
    fireEvent.pointerUp(window);

    await waitFor(() => expect(screen.getByTestId('agenda-start-input')).toHaveValue(`${from.key}T00:00`));
  });
});

describe('AgendaWidget — the prep-task badge', () => {
  function withTasks(linkedTaskIds: string[], tasks: Array<{ id: string; text: string; completed: boolean }>) {
    const agenda = emptyAgendaData();
    agenda.events = [{ id: 'ev1', title: 'Dentist', startAt: DENTIST.at, linkedTaskIds }];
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

  /**
   * 🪤 The badge rides on the event ROW, and the unfiltered list only carries
   * what is still ahead: `upcomingEvents` keeps an event only while
   * `nextOccurrence` still answers for it. DENTIST falls on the 10th of the
   * current month, so these two tests were green for the first ten days of
   * every month and red for the other twenty — on 2026-09-11 they were simply
   * past their own date. The 1.4.5 gate passed them on 08/09 for no better
   * reason than the calendar.
   *
   * Picking the day is what makes the row appear whatever day this runs on: a
   * picked day answers for itself, past occurrences included. It is the same
   * idiom every other test in this file already uses.
   */
  async function renderAndPickTheDay() {
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));
    fireEvent.pointerDown(cell(DENTIST.key));
    fireEvent.pointerUp(window);
    await waitFor(() => expect(screen.getByTestId('agenda-event-row')).toBeTruthy());
  }

  it('counts done out of total', async () => {
    withTasks(['t1', 't2'], [
      { id: 't1', text: 'Find the card', completed: true },
      { id: 't2', text: 'Print the form', completed: false },
    ]);
    await renderAndPickTheDay();
    expect(screen.getByTestId('agenda-event-row').textContent).toContain('1/2');
  });

  it('🎭 a prep task nobody can find is NOT counted as done', async () => {
    // Deleting the task from the Todo widget used to move this badge to
    // "2/2, all ready" — the badge reads `done/total`, and an unresolvable id
    // was counted as not-open, which is the same slot as finished.
    withTasks(['t1', 'gone'], [{ id: 't1', text: 'Find the card', completed: true }]);
    await renderAndPickTheDay();
    expect(screen.getByTestId('agenda-event-row').textContent).toContain('1/2');
  });
});

describe('AgendaWidget — a day that has already passed', () => {
  /**
   * 🚨 The grid dots (and, expanded, lists) every occurrence in the month it
   * is showing, past ones included — it has arrows, going back is invited.
   * The list below it only ever looked FORWARD from now, and picking a day
   * merely filtered that forward list. So a past day with a dot answered
   * "nothing on the calendar yet": two surfaces, two answers, same day.
   */
  it('shows what was on it, instead of contradicting its own dot', async () => {
    // Yesterday, so it is unambiguously past whatever hour this runs at, and
    // still in the month the grid opens on unless today is the 1st.
    const yesterday = new Date(Date.now() - 86_400_000);
    if (yesterday.getMonth() !== new Date().getMonth()) return; // 1st of the month: no past day on screen
    const at = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 10, 0, 0, 0);
    const key = dayKey(at.getTime());
    fileOnDisk([{ id: 'ev-past', title: 'Yesterday review', startAt: at.getTime() }]);

    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));

    fireEvent.pointerDown(cell(key));
    fireEvent.pointerUp(window);
    await waitFor(() => expect(screen.getByText('Yesterday review')).toBeTruthy());
  });

  it('a recurring event is shown on the past day it actually fell on', async () => {
    const anchor = new Date(Date.now() - 30 * 86_400_000);
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9, 0, 0, 0);
    const yesterday = new Date(Date.now() - 86_400_000);
    if (yesterday.getMonth() !== new Date().getMonth()) return;
    const key = dayKey(new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate()).getTime());
    fileOnDisk([{ id: 'ev-daily', title: 'Daily standup', startAt: start.getTime(), recurrence: { kind: 'daily' } }]);

    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));

    fireEvent.pointerDown(cell(key));
    fireEvent.pointerUp(window);
    await waitFor(() => expect(screen.getAllByTestId('agenda-event-row')).toHaveLength(1));
    expect(screen.getByText('Daily standup')).toBeTruthy();
  });

  it('a day with genuinely nothing on it still says so', async () => {
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-cell').length).toBeGreaterThan(0));

    const empty = dayOfThisMonth(DENTIST.at === dayOfThisMonth(9).at ? 1 : 2);
    fireEvent.pointerDown(cell(empty.key));
    fireEvent.pointerUp(window);
    await waitFor(() => expect(screen.queryByTestId('agenda-event-row')).toBeNull());
  });
});

describe('AgendaWidget — the review of the last seven days', () => {
  it('counts what was not done on its button, and a switch in the panel writes the done mark', async () => {
    // Yesterday at noon: inside the window whatever day this runs on.
    const n = new Date();
    const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1, 12, 0, 0, 0).getTime();
    fileOnDisk([{ id: 'ev-y', title: 'Go public', startAt: yesterday }]);

    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('agenda-review-badge').textContent).toBe('1'));

    fireEvent.click(screen.getByTestId('agenda-review-open'));
    expect(screen.getByTestId('agenda-review-item').getAttribute('data-done')).toBe('false');
    fireEvent.click(screen.getByTestId('agenda-review-switch'));

    await waitFor(() => expect(screen.getByTestId('agenda-review-item').getAttribute('data-done')).toBe('true'));
    expect(screen.queryByTestId('agenda-review-badge')).toBeNull();
    const writes = vi.mocked(window.mnemo.dialog.writeFile).mock.calls.filter(c => String(c[0]).endsWith('agenda_widget.json'));
    const saved = JSON.parse(writes[writes.length - 1]![1] as string) as { events: AgendaEvent[] };
    expect(saved.events[0]?.doneDays).toEqual([dayKey(yesterday)]);
  });
});
