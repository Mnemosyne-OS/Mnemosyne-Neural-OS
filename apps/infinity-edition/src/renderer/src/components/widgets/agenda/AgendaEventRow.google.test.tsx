// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * An imported appointment's row (doc 153): the source said, « Rejoindre »
 * through the one external-open path, a refusal said on the row, and the
 * missing mark shown.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AgendaEventRow from './AgendaEventRow';
import type { AgendaEvent } from './agendaShared';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const base: AgendaEvent = { id: 'e', title: 'Point équipe', startAt: Date.UTC(2026, 9, 15, 9) };

function row(event: AgendaEvent) {
  return render(
    <AgendaEventRow event={event} occurrenceStart={event.startAt} openLinkedCount={0} totalLinkedCount={0} onEdit={vi.fn()} onDelete={vi.fn()} />,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('AgendaEventRow — Google', () => {
  it('an appointment made here shows no source and no join button', () => {
    row(base);
    expect(screen.queryByTestId('agenda-row-source')).toBeNull();
    expect(screen.queryByTestId('agenda-row-join')).toBeNull();
  });

  it('« Rejoindre » opens the Meet link through openExternal', async () => {
    mock(window.mnemo.openExternal).mockResolvedValue({ success: true });
    row({ ...base, sourceId: 'google:primary:a', meetUrl: 'https://meet.google.com/a-b-c' });
    expect(screen.getByTestId('agenda-row-source')).toBeTruthy();
    fireEvent.click(screen.getByTestId('agenda-row-join'));
    await waitFor(() => expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://meet.google.com/a-b-c'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a refused open is said on the row', async () => {
    mock(window.mnemo.openExternal).mockResolvedValue({ success: false, error: 'URL_REFUSED' });
    row({ ...base, sourceId: 'google:primary:a', meetUrl: 'https://meet.google.com/a-b-c' });
    fireEvent.click(screen.getByTestId('agenda-row-join'));
    expect((await screen.findByRole('alert')).textContent).toContain('URL_REFUSED');
  });

  it('an edit its source has not accepted yet says so on the row, and only then', () => {
    const { unmount } = row({ ...base, sourceId: 'google:primary:a', syncPending: Date.UTC(2026, 9, 14) });
    expect(screen.getByTestId('agenda-row-pending')).toBeTruthy();
    unmount();
    row({ ...base, sourceId: 'google:primary:a' });
    expect(screen.queryByTestId('agenda-row-pending')).toBeNull();
  });

  it('an appointment Google no longer returns says so', () => {
    row({ ...base, sourceId: 'google:primary:a', upstreamMissingAt: Date.UTC(2026, 9, 14) });
    expect(screen.getByTestId('agenda-row-missing')).toBeTruthy();
  });
});
