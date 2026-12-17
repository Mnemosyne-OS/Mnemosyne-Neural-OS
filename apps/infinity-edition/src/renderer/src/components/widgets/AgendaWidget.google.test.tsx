// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Agenda window's Google wiring (doc 153, verifier pass): an expired
 * sign-in is said under the toolbar with « Reconnecter », and that button
 * opens the consent — the seam no unit test of the hook or the row could see.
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

beforeEach(() => {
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
});

describe('AgendaWidget — Google Calendar', () => {
  it('an expired sign-in is said under the toolbar, and « Reconnecter » opens the consent', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'TOKEN_EXPIRED' });
    mock(window.mnemo.calendar.connect).mockResolvedValue({ success: false, error: 'GOOGLE_CONSENT_ACCESS_DENIED' });
    render(<AgendaWidget {...shell} />);
    const banner = await screen.findByTestId('agenda-google-error');
    const button = banner.querySelector('button');
    expect(button).toBeTruthy();
    fireEvent.click(button as HTMLButtonElement);
    await waitFor(() => expect(window.mnemo.calendar.connect).toHaveBeenCalledTimes(1));
  });

  it('not connected is not an error: no banner', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: false, connected: false, canRead: false, canWrite: false } });
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(window.mnemo.calendar.accountState).toHaveBeenCalled());
    expect(screen.queryByTestId('agenda-google-error')).toBeNull();
  });
});
