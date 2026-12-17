// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaReviewPanel.test.tsx — the review of the last seven days: one switch a
 * line, which says done or not, and hands its own line back when pressed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import AgendaReviewPanel from './AgendaReviewPanel';
import type { AgendaReview, ReviewItem } from './agendaReviewModel';

const t = (key: string, p?: Record<string, string | number>) => (p ? `${key}(${Object.values(p).join(',')})` : key);
const AT = new Date(2026, 10, 6, 14, 0).getTime();

const EVENT: ReviewItem = { kind: 'event', key: 'e:a', title: 'Dentist', at: AT, allDay: false, done: false, eventId: 'a', day: '2026-11-06' };
const TASK: ReviewItem = { kind: 'task', key: 't:b', title: 'Send the quote', at: AT + 3_600_000, done: true, taskId: 'b' };
const REVIEW: AgendaReview = { days: [{ dayKey: '2026-11-06', items: [EVENT, TASK] }], done: 1, total: 2 };

beforeEach(() => cleanup());

describe('AgendaReviewPanel', () => {
  it('draws one switch a line, off for what was not done and on for what was', () => {
    render(<AgendaReviewPanel review={REVIEW} lang="en" t={t} onClose={vi.fn()} onToggle={vi.fn()} />);
    const rows = screen.getAllByTestId('agenda-review-item');
    expect(rows.map(r => r.getAttribute('data-done'))).toEqual(['false', 'true']);
    expect(screen.getAllByTestId('agenda-review-switch').map(s => s.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(screen.getByTestId('agenda-review-count').textContent).toBe('agenda.review.count(1,2) · agenda.review.missed(1)');
  });

  it('a switch hands back ITS line, appointment or task', () => {
    const onToggle = vi.fn();
    render(<AgendaReviewPanel review={REVIEW} lang="en" t={t} onClose={vi.fn()} onToggle={onToggle} />);
    const switches = screen.getAllByTestId('agenda-review-switch');
    fireEvent.click(switches[1]!);
    expect(onToggle).toHaveBeenCalledWith(TASK);
    fireEvent.click(switches[0]!);
    expect(onToggle).toHaveBeenLastCalledWith(EVENT);
  });

  it('says so when nothing was planned, and closes', () => {
    const onClose = vi.fn();
    render(<AgendaReviewPanel review={{ days: [], done: 0, total: 0 }} lang="en" t={t} onClose={onClose} onToggle={vi.fn()} />);
    expect(screen.getByTestId('agenda-review-empty').textContent).toBe('agenda.review.empty');
    expect(screen.queryByTestId('agenda-review-count')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'agenda.review.close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
