// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget.edit.test.tsx — the EDIT cable, driven the way a person drives
 * it: open an existing appointment with the pencil, empty the fields, press
 * the tick, then look at what is on disk.
 *
 * Written because every piece on this seam had a green test and the seam
 * itself had none: `AgendaAddForm` omits a key when its field is empty (the
 * right convention for a NEW appointment), while `editEvent` reads an absent
 * key as "leave this one alone". Between the two, five things could not be
 * un-set at all — and the widget lit its "SAVED" badge every time.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore, readAgenda } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { emptyAgendaData, defaultAlarm, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'agenda', x: 0, y: 0, width: 360, height: 480, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

/** Two days out, so the appointment is genuinely upcoming whatever day this
 *  suite is run on — a hard-coded 2026 date would quietly stop being in the
 *  list, and the test would pass by testing nothing. */
const START = Date.now() + 2 * 86_400_000;

function loadedEvent(over: Partial<AgendaEvent> = {}): AgendaEvent {
  return {
    id: 'ev1',
    title: 'Standup',
    startAt: START,
    endAt: START + 3_600_000,
    allDay: true,
    location: 'Room 3',
    description: 'Bring the deck',
    recurrence: { kind: 'weekly', weekdays: [] },
    alarm: defaultAlarm(15),
    ...over,
  };
}

function fileOnDisk(event: AgendaEvent) {
  const agenda = emptyAgendaData();
  agenda.events = [event];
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

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
});

async function openTheEditor() {
  render(<AgendaWidget {...shell} />);
  await waitFor(() => expect(screen.getByTestId('agenda-event-row')).toBeTruthy());
  fireEvent.click(screen.getByLabelText('Edit'));
  await waitFor(() => expect(screen.getByTestId('agenda-end-input')).toBeTruthy());
}

function submit() {
  fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form')!);
}

describe('AgendaWidget — editing an existing appointment', () => {
  it('a field emptied in the edit form is emptied on disk', async () => {
    fileOnDisk(loadedEvent());
    await openTheEditor();

    fireEvent.change(screen.getByTestId('agenda-end-input'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('agenda-allday-input'));
    fireEvent.change(screen.getByPlaceholderText('Location (optional)'), { target: { value: '' } });
    fireEvent.change(screen.getByPlaceholderText('Notes (optional)'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('agenda-recurrence-select'), { target: { value: 'none' } });
    submit();

    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const saved = readAgenda().events[0]!;
    expect(saved.endAt).toBeUndefined();
    expect(saved.allDay).toBeUndefined();
    expect(saved.location).toBeUndefined();
    expect(saved.description).toBeUndefined();
    expect(saved.recurrence).toBeUndefined();
  });

  it('turning the reminder off removes it, and picking one adds it', async () => {
    fileOnDisk(loadedEvent());
    await openTheEditor();

    fireEvent.change(screen.getByTestId('agenda-alarm-select'), { target: { value: 'off' } });
    submit();
    await waitFor(() => expect(readAgenda().events[0]?.alarm).toBeUndefined());
  });

  it('a reminder chosen for an appointment that had none is written', async () => {
    fileOnDisk(loadedEvent({ alarm: undefined }));
    await openTheEditor();

    fireEvent.change(screen.getByTestId('agenda-alarm-select'), { target: { value: '60' } });
    submit();
    await waitFor(() => expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(60));
  });

  it('changing only the lead time keeps the reminder the rest of the file describes', async () => {
    fileOnDisk(loadedEvent({
      alarm: { ...defaultAlarm(15), ring: 'chime', volume: 0.3, lastFiredKey: 'ev1:2026-01-01' },
    }));
    await openTheEditor();

    fireEvent.change(screen.getByTestId('agenda-alarm-select'), { target: { value: '30' } });
    submit();
    await waitFor(() => expect(readAgenda().events[0]?.alarm?.minutesBefore).toBe(30));
    const alarm = readAgenda().events[0]!.alarm!;
    expect(alarm.ring).toBe('chime');
    expect(alarm.volume).toBe(0.3);
    expect(alarm.lastFiredKey).toBe('ev1:2026-01-01');
  });

  it('leaves the fields the form does not own alone', async () => {
    fileOnDisk(loadedEvent({ color: '#ff0000', linkedTaskIds: ['t1'], recurrenceUntil: START + 86_400_000 }));
    await openTheEditor();

    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Standup renamed' } });
    submit();

    await waitFor(() => expect(readAgenda().events[0]?.title).toBe('Standup renamed'));
    const saved = readAgenda().events[0]!;
    expect(saved.color).toBe('#ff0000');
    expect(saved.linkedTaskIds).toEqual(['t1']);
    expect(saved.recurrenceUntil).toBe(START + 86_400_000);
  });
});
