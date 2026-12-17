// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * An appointment's row and its done mark: an occurrence marked as done is
 * shown struck through, on ITS day only, and the check takes the mark back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AgendaEventRow from './AgendaEventRow';
import { dayKey, type AgendaEvent } from './agendaShared';
import { setOccurrenceDone } from './agendaActions';

vi.mock('./agendaActions', () => ({ setOccurrenceDone: vi.fn(() => Promise.resolve(true)) }));

const DAY = 24 * 3_600_000;
const START = new Date(2026, 10, 9, 15, 0).getTime();
const done: AgendaEvent = { id: 'e', title: 'Standup', startAt: START, recurrence: { kind: 'daily' }, doneDays: [dayKey(START)] };

function row(event: AgendaEvent, occurrenceStart: number) {
  return render(
    <AgendaEventRow event={event} occurrenceStart={occurrenceStart} openLinkedCount={0} totalLinkedCount={0} onEdit={vi.fn()} onDelete={vi.fn()} />,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('AgendaEventRow — done mark', () => {
  it('shows the occurrence that was done as done, and the check takes the mark back', () => {
    row(done, START);
    expect(screen.getByText('Standup').getAttribute('data-done')).toBe('true');
    const check = screen.getByTestId('agenda-row-done');
    expect(check.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(check);
    expect(setOccurrenceDone).toHaveBeenCalledWith('e', dayKey(START), false);
  });

  it('the next occurrence of the same series is not done, and the check marks THAT day', () => {
    row(done, START + DAY);
    expect(screen.getByText('Standup').getAttribute('data-done')).toBeNull();
    const check = screen.getByTestId('agenda-row-done');
    expect(check.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(check);
    expect(setOccurrenceDone).toHaveBeenCalledWith('e', dayKey(START + DAY), true);
  });
});
