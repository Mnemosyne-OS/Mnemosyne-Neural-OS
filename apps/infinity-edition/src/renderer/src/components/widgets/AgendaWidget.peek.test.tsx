// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget.peek.test.tsx — the whole path a chip opens, end to end:
 * expanded grid → chip → card → Modifier → the dialog with the Notes editor
 * → save → the file is written and the WINDOW IS STILL THERE.
 *
 * Field 2026-09-26: « j'applique, le widget disparaît ». Every piece had a
 * green suite of its own; nothing had walked the seam between them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
// The expanded grid needs a measured height jsdom never gives.
vi.mock('./agenda/useExpandedHeight', () => ({ useExpandedHeight: () => true }));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { dayKey, emptyAgendaData, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'agenda', x: 0, y: 0, width: 1200, height: 900, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

function dayOfThisMonth(offset: number): { key: string; at: number } {
  const n = new Date();
  const d = new Date(n.getFullYear(), n.getMonth(), 1 + offset, 14, 0, 0, 0);
  return { key: dayKey(d.getTime()), at: d.getTime() };
}
const MARQUE = dayOfThisMonth(9);

function fileOnDisk(events: AgendaEvent[]) {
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

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
  fileOnDisk([{ id: 'e1', title: 'Marque', startAt: MARQUE.at, description: 'Payer le report' }]);
});

describe('AgendaWidget — the card’s deletes (doc 168 §5.3, §6, §7.5)', () => {
  async function openCard(event: AgendaEvent) {
    fileOnDisk([event]);
    render(<AgendaWidget {...shell} />);
    fireEvent.click((await screen.findAllByTestId('agenda-month-entry'))[0] as HTMLElement);
    return screen.findByTestId('agenda-peek');
  }

  it('a repeated appointment offers « this time »', async () => {
    await openCard({ id: 's', title: 'Yoga', startAt: MARQUE.at, recurrence: { kind: 'weekly', weekdays: [] } });
    expect(screen.getByTestId('agenda-peek-delete-one')).toBeTruthy();
  });

  it('a one-off has no « this time »', async () => {
    await openCard({ id: 'e1', title: 'Marque', startAt: MARQUE.at });
    expect(screen.queryByTestId('agenda-peek-delete-one')).toBeNull();
  });

  it('a subscription offers no « delete there too »', async () => {
    await openCard({ id: 'i', title: 'Fête', startAt: MARQUE.at, sourceId: 'ics:aaaaaaaaaaaa:u1' });
    expect(screen.queryByTestId('agenda-peek-delete-upstream')).toBeNull();
  });

  it('a refusal from Google deletes NOTHING here', async () => {
    vi.mocked(window.mnemo.calendar.deleteEvent).mockResolvedValue({ success: false, error: 'NETWORK_OFFLINE' });
    await openCard({ id: 'g', title: 'Point', startAt: MARQUE.at, sourceId: 'google:primary:a' });
    fireEvent.click(screen.getByTestId('agenda-peek-delete-upstream'));
    await waitFor(() => expect(window.mnemo.calendar.deleteEvent).toHaveBeenCalled());
    const removed = vi.mocked(window.mnemo.dialog.writeFile).mock.calls
      .some(c => String(c[0]).endsWith('agenda_widget.json') && !String(c[1]).includes('"id":"g"'));
    expect(removed).toBe(false);
    expect(screen.getAllByTestId('agenda-month-entry')[0]?.textContent).toContain('Point');
  });
});

describe('AgendaWidget — chip → card → Modifier → save', () => {
  it('writes the edit and keeps the window on screen', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AgendaWidget {...shell} />);
    const chip = await screen.findByTestId('agenda-month-entry');
    expect(chip.textContent).toContain('Marque');

    fireEvent.click(chip);
    const card = await screen.findByTestId('agenda-peek');
    expect(card.textContent).toContain('Payer le report');

    fireEvent.click(screen.getByTestId('agenda-peek-edit'));
    expect(screen.queryByTestId('agenda-peek')).toBeNull();
    const dialog = await screen.findByTestId('agenda-quick-add');
    expect(dialog.textContent).toMatch(/Edit|Modifier/);
    // Two composers are on screen: the one at the foot of the window and the
    // dialog's. Everything below is asked of the DIALOG's.
    const q = within(dialog);
    await waitFor(() => expect((q.getByTestId('agenda-title-input') as HTMLInputElement).value).toBe('Marque'));
    // The Notes editor lands, with the note in it.
    await waitFor(() => expect(dialog.querySelector('.wysiwyg-editor')?.textContent).toContain('Payer le report'));

    fireEvent.change(q.getByTestId('agenda-title-input'), { target: { value: 'Rendez-vous banque' } });
    fireEvent.submit(q.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);

    await waitFor(() => expect(window.mnemo.dialog.writeFile).toHaveBeenCalled());
    const written = JSON.parse(String(vi.mocked(window.mnemo.dialog.writeFile).mock.calls.at(-1)?.[1]));
    expect(written.events[0].title).toBe('Rendez-vous banque');
    expect(written.events[0].description).toBe('Payer le report');

    // The dialog is gone, the window is not.
    await waitFor(() => expect(screen.queryByTestId('agenda-quick-add')).toBeNull());
    expect(screen.getByTestId('shell')).toBeTruthy();
    expect(screen.getByTestId('agenda-month-cells')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('agenda-month-entry').textContent).toContain('Rendez-vous banque'));

    const thrown = errors.mock.calls.filter(c => /Error|error/.test(String(c[0])) && !/act\(/.test(String(c[0])));
    errors.mockRestore();
    expect(thrown).toEqual([]);
  });
});
