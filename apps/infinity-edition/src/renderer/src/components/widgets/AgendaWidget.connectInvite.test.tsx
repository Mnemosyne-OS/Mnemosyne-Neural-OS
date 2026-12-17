// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Agenda's first opening with nothing connected offers to connect the
 * person's calendars, until a calendar is connected or they say never again.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { emptyTodoData } from './todo/todoShared';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const shell = {
  id: 'agenda', x: 0, y: 0, width: 360, height: 480, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

const NOT_CONNECTED = { success: true, data: { hasClient: true, connected: false, canRead: false, canWrite: false } };

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
  mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
  mock(window.mnemo.dialog.readFile).mockImplementation(async (path: unknown) => {
    const p = String(path);
    if (p.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify({ events: [] }) };
    if (p.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(emptyTodoData()) };
    return { success: false, error: 'ENOENT' };
  });
  mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
  mock(window.mnemo.calendarSources.list).mockResolvedValue({ success: true, data: [] });
});

describe('AgendaWidget — the offer to connect calendars', () => {
  it('nothing connected: the offer is shown, and « Connecter » opens the gear', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue(NOT_CONNECTED);
    render(<AgendaWidget {...shell} />);
    const invite = await screen.findByTestId('agenda-connect-invite');
    expect(invite).toBeTruthy();
    fireEvent.click(screen.getByTestId('agenda-connect-invite-open'));
    expect(await screen.findByTestId('agenda-google-section')).toBeTruthy();
  });

  it('« ne plus me le proposer » hides it, and it stays hidden on the next opening', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue(NOT_CONNECTED);
    const first = render(<AgendaWidget {...shell} />);
    fireEvent.click(await screen.findByTestId('agenda-connect-invite-never'));
    expect(screen.queryByTestId('agenda-connect-invite')).toBeNull();
    first.unmount();

    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(window.mnemo.calendar.accountState).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('agenda-connect-invite')).toBeNull();
  });

  it('a calendar source already connected: no offer', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue(NOT_CONNECTED);
    mock(window.mnemo.calendarSources.list).mockResolvedValue({ success: true, data: [{ id: 'ics-1', kind: 'ics', name: 'Cours', url: 'https://example.test/c.ics' }] });
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(window.mnemo.calendarSources.list).toHaveBeenCalled());
    await waitFor(() => expect(window.mnemo.calendar.accountState).toHaveBeenCalled());
    expect(screen.queryByTestId('agenda-connect-invite')).toBeNull();
  });

  it('the calendar list not read yet is not « nothing connected »: no offer', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue(NOT_CONNECTED);
    mock(window.mnemo.calendarSources.list).mockReturnValue(new Promise(() => { /* never answers */ }));
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(window.mnemo.calendar.accountState).toHaveBeenCalled());
    expect(screen.queryByTestId('agenda-connect-invite')).toBeNull();
  });
});
