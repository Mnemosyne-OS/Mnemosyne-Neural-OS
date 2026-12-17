// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget.views.test.tsx — the week/day grid inside the real Agenda
 * window (doc 168 lot 1): the view switch, the remembered choice, and the two
 * seams a grid test alone cannot see — a slot pressed on the grid reaching the
 * add dialog with its times, and a dragged block reaching the FILE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { emptyAgendaData, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';
import { visibleDays } from './agenda/agendaWeekModel';
import { weekStartsMondayFor } from './agenda/agendaMonthModel';
import { dayKey } from './agenda/agendaShared';
import { openAgendaWidget } from '../../lib/plannerDeepLink';

const shell = {
  id: 'agenda', x: 0, y: 0, width: 1200, height: 900, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

function fileOnDisk(events: AgendaEvent[]) {
  const agenda = emptyAgendaData();
  agenda.events = events;
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: unknown) => {
    const p = String(path);
    if (p.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify(agenda) };
    if (p.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(emptyTodoData()) };
    return { success: false, error: 'ENOENT' };
  });
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

/** The days the grid draws for today, as the component computes them. */
function drawnDays(): string[] {
  return visibleDays(dayKey(Date.now()), 'week', 7, weekStartsMondayFor('en', navigator.language));
}

/** 7 columns of 100 px, 48 px per hour, from the top-left corner. */
function layOut(el: HTMLElement) {
  const rect = { top: 0, left: 0, width: 700, height: 24 * 48, right: 700, bottom: 24 * 48, x: 0, y: 0, toJSON: () => ({}) };
  el.getBoundingClientRect = () => rect as DOMRect;
}
const point = (col: number, minute: number) => ({ clientX: col * 100 + 50, clientY: (minute / 60) * 48, button: 0, pointerId: 1 });

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
  localStorage.clear();
  fileOnDisk([]);
});

describe('AgendaWidget — a destination raised by the voice (doc 168 §12)', () => {
  it('« montre ma semaine » on an open window lands on the week grid', async () => {
    render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    act(() => { openAgendaWidget({ view: 'week', dayKey: dayKey(Date.now()) }); });
    expect(await screen.findByTestId('agenda-week-grid')).toBeTruthy();
  });

  it('a window opened by the voice reads the destination on mount', async () => {
    openAgendaWidget({ view: 'week' });
    render(<AgendaWidget {...shell} />);
    expect(await screen.findByTestId('agenda-week-grid')).toBeTruthy();
  });

  it('« annule le dentiste » opens the card of that appointment, and deletes nothing', async () => {
    const start = Date.now() + 86_400_000;
    fileOnDisk([{ id: 'd1', title: 'Dentiste', startAt: start, endAt: start + 3_600_000, createdAt: 1, updatedAt: 1 }]);
    render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    act(() => { openAgendaWidget({ eventId: 'd1' }); });
    const dialog = await screen.findByTestId('agenda-quick-add');
    expect((within(dialog).getByTestId('agenda-title-input') as HTMLInputElement).value).toBe('Dentiste');
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});

describe('AgendaWidget — month, week and day views', () => {
  it('opens on the month, and remembers the week once chosen', async () => {
    const { unmount } = render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    expect(screen.queryByTestId('agenda-week-grid')).toBeNull();

    fireEvent.click(within(screen.getByTestId('agenda-view-switch')).getByRole('radio', { name: /week|semaine/i }));
    expect(await screen.findByTestId('agenda-week-grid')).toBeTruthy();
    expect(screen.queryAllByTestId('agenda-month-cell')).toHaveLength(0);
    unmount();

    resetAgendaStore();
    render(<AgendaWidget {...shell} />);
    expect(await screen.findByTestId('agenda-week-grid')).toBeTruthy();
  });

  it('a click on the empty grid opens the add dialog on that slot', async () => {
    localStorage.setItem('mnemo:agenda-view', 'week');
    render(<AgendaWidget {...shell} />);
    const days = await screen.findByTestId('agenda-grid-days');
    layOut(days);
    fireEvent.pointerDown(days, point(0, 14 * 60 + 5));
    fireEvent.pointerUp(window, point(0, 14 * 60 + 5));

    const dialog = await screen.findByTestId('agenda-quick-add');
    const first = drawnDays()[0];
    await waitFor(() => expect((within(dialog).getByTestId('agenda-start-input') as HTMLInputElement).value).toBe(`${first}T14:00`));
    expect((within(dialog).getByTestId('agenda-end-input') as HTMLInputElement).value).toBe(`${first}T15:00`);
  });

  it('a block dragged one hour later is written to the file with both ends', async () => {
    const first = drawnDays()[0] as string;
    const [y, m, d] = first.split('-').map(Number) as [number, number, number];
    const start = new Date(y, m - 1, d, 9, 0, 0, 0).getTime();
    fileOnDisk([{ id: 'e1', title: 'Dentiste', startAt: start, endAt: start + 3_600_000 }]);
    localStorage.setItem('mnemo:agenda-view', 'week');
    render(<AgendaWidget {...shell} />);
    const block = await screen.findByTestId('agenda-grid-block');
    layOut(screen.getByTestId('agenda-grid-days'));

    fireEvent.pointerDown(block, point(0, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(0, 10 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(0, 10 * 60 + 10)); });

    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
    const written = JSON.parse(String(calls[calls.length - 1]?.[1])) as { events: AgendaEvent[] };
    expect(written.events[0]).toMatchObject({ startAt: start + 3_600_000, endAt: start + 7_200_000 });
    expect(await screen.findByTestId('agenda-grid-undo')).toBeTruthy();
  });

  // ── Lot 2 seams: the quick entry and a series, through the real store ─────

  const lastWrite = () => {
    const calls = vi.mocked(window.mnemo.dialog.writeFile).mock.calls;
    return JSON.parse(String(calls[calls.length - 1]?.[1])) as { events: AgendaEvent[] };
  };

  it('« Dentiste demain 14h » typed in the composer is saved as tomorrow at 14:00, titled « Dentiste »', async () => {
    render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Dentiste tomorrow at 2pm' } });
    expect(screen.getByTestId('agenda-quick-preview').textContent).toContain('Dentiste');
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const t = new Date();
    const tomorrow2pm = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 14, 0, 0, 0).getTime();
    expect(lastWrite().events[0]).toMatchObject({ title: 'Dentiste', startAt: tomorrow2pm });
  });

  it('« Garder tel quel » saves the words as the title', async () => {
    render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Meeting tomorrow' } });
    fireEvent.click(screen.getByTestId('agenda-quick-keep'));
    expect(screen.queryByTestId('agenda-quick-preview')).toBeNull();
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    expect(lastWrite().events[0]?.title).toBe('Meeting tomorrow');
  });

  // ── Lot 4 seams: a calendar added from the gear, and its layer's eye ──────

  it('a subscription added from the gear reaches main as an ICS source, and its appointments arrive', async () => {
    const src: CalendarSourceDTO = { id: 'aaaaaaaaaaaa', kind: 'ics', name: 'Fériés', host: 'x.example.com', color: '#33b679', enabled: true, createdAt: 1 };
    vi.mocked(window.mnemo.calendarSources.add).mockResolvedValueOnce({ success: true, data: src });
    const t = new Date();
    const at = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 0, 0, 0, 0).getTime();
    vi.mocked(window.mnemo.calendarSources.fetch).mockResolvedValue({
      success: true,
      data: { events: [{ uid: 'h', key: 'h', recurring: false, title: 'Jour férié', startAt: at, allDay: true }], from: 0, to: at + 1, skipped: 0, calendars: [] },
    });
    render(<AgendaWidget {...shell} />);
    await screen.findAllByTestId('agenda-month-cell');
    fireEvent.click(screen.getByRole('button', { name: /settings|réglages/i }));
    fireEvent.click(await screen.findByTestId('agenda-source-add'));
    const dialog = await screen.findByTestId('agenda-add-source');
    fireEvent.click(within(dialog).getByRole('radio', { name: /subscription|abonnement/i }));
    fireEvent.change(within(dialog).getByTestId('agenda-source-url'), { target: { value: 'webcal://x.example.com/fr.ics' } });
    await act(async () => { fireEvent.click(within(dialog).getByTestId('agenda-source-submit')); });
    expect(window.mnemo.calendarSources.add).toHaveBeenCalledWith({ kind: 'ics', url: 'webcal://x.example.com/fr.ics' });
    await waitFor(() => expect(screen.queryByTestId('agenda-add-source')).toBeNull());
    await waitFor(() => expect(lastWrite().events.some(e => e.title === 'Jour férié' && e.sourceId === 'ics:aaaaaaaaaaaa:h')).toBe(true));
  });

  it('the eye of a layer hides its appointments from the grid, and they stay in the file', async () => {
    const first = drawnDays()[0] as string;
    const [y, m, d] = first.split('-').map(Number) as [number, number, number];
    const start = new Date(y, m - 1, d, 9, 0, 0, 0).getTime();
    fileOnDisk([
      { id: 'mine', title: 'Mine', startAt: start, endAt: start + 3_600_000 },
      { id: 'feed', title: 'Feed', startAt: start, endAt: start + 3_600_000, sourceId: 'ics:aaaaaaaaaaaa:u' },
    ]);
    vi.mocked(window.mnemo.calendarSources.list).mockResolvedValue({
      success: true, data: [{ id: 'aaaaaaaaaaaa', kind: 'ics', name: 'Fériés', host: 'x', color: '#33b679', enabled: false, createdAt: 1 }],
    });
    localStorage.setItem('mnemo:agenda-view', 'week');
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-grid-block')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: /settings|réglages/i }));
    const layer = await screen.findByRole('button', { name: /fériés/i, pressed: true });
    fireEvent.click(layer);
    await waitFor(() => expect(screen.getAllByTestId('agenda-grid-block').map(b => b.textContent)).toEqual([expect.stringContaining('Mine')]));
    expect(JSON.parse(localStorage.getItem('mnemo:agenda-hidden-layers') ?? '[]')).toEqual(['ics:aaaaaaaaaaaa']);
  });

  it('a series occurrence moved « this time » leaves an exception and a one-off in the file', async () => {
    const first = drawnDays()[0] as string;
    const [y, m, d] = first.split('-').map(Number) as [number, number, number];
    const start = new Date(y, m - 1, d, 9, 0, 0, 0).getTime();
    fileOnDisk([{ id: 's1', title: 'Yoga', startAt: start, endAt: start + 3_600_000, recurrence: { kind: 'daily' } }]);
    localStorage.setItem('mnemo:agenda-view', 'week');
    render(<AgendaWidget {...shell} />);
    const blocks = await screen.findAllByTestId('agenda-grid-block');
    layOut(screen.getByTestId('agenda-grid-days'));
    fireEvent.pointerDown(blocks[0]!, point(0, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(0, 11 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(0, 11 * 60 + 10)); });
    await act(async () => { fireEvent.click(screen.getByTestId('agenda-grid-series-one')); });
    await waitFor(() => expect(lastWrite().events).toHaveLength(2));
    const written = lastWrite().events;
    expect(written.find(e => e.id === 's1')?.exdates).toEqual([first]);
    expect(written.find(e => e.id !== 's1')).toMatchObject({ title: 'Yoga', startAt: start + 2 * 3_600_000, seriesId: 's1' });
  });
});
