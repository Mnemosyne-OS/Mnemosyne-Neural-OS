// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaEntryPopover.test.tsx — a press on a chip SHOWS; the card's buttons
 * ACT, each through the callback the widget owns, and never on the press.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AgendaEntryPopover, { type AgendaPeekEntry } from './AgendaEntryPopover';
import { placePopover, PEEK_WIDTH, PEEK_SCREEN_MARGIN } from './agendaPeekModel';
import type { Task } from '../todo/todoShared';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

// Friday 16 October 2026, 09:00 local.
const START = new Date(2026, 9, 16, 9, 0, 0).getTime();
const anchor = { left: 100, top: 200, bottom: 220, width: 120 };

function mount(entry: AgendaPeekEntry) {
  const cb = {
    onEdit: vi.fn(), onDelete: vi.fn(), onCompleteTask: vi.fn(),
    onOpenBacklog: vi.fn(), onOpenDay: vi.fn(), onClose: vi.fn(),
  };
  render(
    <div data-testid="plane">
      <AgendaEntryPopover entry={entry} anchor={anchor} dayKey="2026-10-16" lang="fr" t={t} {...cb} />
    </div>,
  );
  return cb;
}

const eventEntry = (over: Partial<AgendaPeekEntry & { kind: 'event' }> = {}): AgendaPeekEntry => ({
  kind: 'event',
  event: { id: 'e1', title: 'Marque', startAt: START, endAt: START + 5_400_000, location: 'INPI', description: 'Payer le report' },
  start: START, openLinked: 1, totalLinked: 3,
  ...over,
} as AgendaPeekEntry);

describe('AgendaEntryPopover — an appointment', () => {
  it('is portalled out of the plane and shows the whole appointment', () => {
    mount(eventEntry());
    const card = screen.getByTestId('agenda-peek');
    expect(screen.getByTestId('plane').contains(card)).toBe(false);
    expect(screen.getByTestId('agenda-peek-title').textContent).toBe('Marque');
    expect(screen.getByTestId('agenda-peek-when').textContent).toMatch(/16 oct\..*09:00.*10:30/);
    expect(screen.getByTestId('agenda-peek-location').textContent).toBe('INPI');
    expect(screen.getByTestId('agenda-peek-description').textContent).toBe('Payer le report');
    // done/total, and "absent is not finished" is the widget's count, shown as given.
    expect(screen.getByTestId('agenda-peek-linked').textContent).toContain('2/3');
  });

  it('says all-day instead of a time', () => {
    mount(eventEntry({ event: { id: 'e1', title: 'Trip', startAt: START, allDay: true } }));
    expect(screen.getByTestId('agenda-peek-when').textContent).toContain('agenda.allDay');
    expect(screen.getByTestId('agenda-peek-when').textContent).not.toMatch(/\d\d:\d\d/);
  });

  it('edits and deletes only through its named buttons, closing as it does', () => {
    const cb = mount(eventEntry());
    expect(cb.onEdit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agenda-peek-edit'));
    expect(cb.onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }));
    expect(cb.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('agenda-peek-delete'));
    expect(cb.onDelete).toHaveBeenCalledWith('e1');
    fireEvent.click(screen.getByTestId('agenda-peek-day'));
    expect(cb.onOpenDay).toHaveBeenCalledWith('2026-10-16');
    expect(screen.queryByTestId('agenda-peek-done')).toBeNull();
  });

  it('marks THIS occurrence done through its button, and offers to take the mark back once done', () => {
    const onToggle = vi.fn();
    const { unmount } = render(
      <AgendaEntryPopover entry={eventEntry()} anchor={anchor} dayKey="2026-10-16" lang="fr" t={t}
        onEdit={vi.fn()} onDelete={vi.fn()} onCompleteTask={vi.fn()} onOpenBacklog={vi.fn()} onOpenDay={vi.fn()} onClose={vi.fn()}
        onToggleOccurrenceDone={onToggle} />,
    );
    expect(screen.getByTestId('agenda-peek-title').getAttribute('data-done')).toBeNull();
    const btn = screen.getByTestId('agenda-peek-event-done');
    expect(btn.textContent).toContain('agenda.row.markDone');
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledWith('e1', START, true);
    unmount();

    // Done on its own day: struck through, and the button takes the mark back.
    const done = eventEntry();
    if (done.kind === 'event') done.event.doneDays = ['2026-10-16'];
    render(
      <AgendaEntryPopover entry={done} anchor={anchor} dayKey="2026-10-16" lang="fr" t={t}
        onEdit={vi.fn()} onDelete={vi.fn()} onCompleteTask={vi.fn()} onOpenBacklog={vi.fn()} onOpenDay={vi.fn()} onClose={vi.fn()}
        onToggleOccurrenceDone={onToggle} />,
    );
    expect(screen.getByTestId('agenda-peek-title').getAttribute('data-done')).toBe('true');
    const back = screen.getByTestId('agenda-peek-event-done');
    expect(back.textContent).toContain('agenda.row.markNotDone');
    fireEvent.click(back);
    expect(onToggle).toHaveBeenLastCalledWith('e1', START, false);
  });
});

describe('AgendaEntryPopover — a due task', () => {
  const task = { id: 't1', text: 'Pay the deposit', completed: false, dueAt: START } as Task;
  const entry: AgendaPeekEntry = {
    kind: 'task', task, dueAt: START,
    list: { cat: { key: 'wip', label: 'x', color: '#f0f' } as never, label: 'En cours' },
  };

  it('shows the task, its due time and its list, and completes it only through the button', () => {
    const cb = mount(entry);
    expect(screen.getByTestId('agenda-peek-title').textContent).toBe('Pay the deposit');
    expect(screen.getByTestId('agenda-peek-when').textContent).toContain('agenda.taskDueBadge');
    expect(screen.getByTestId('agenda-peek-list').textContent).toBe('En cours');
    expect(cb.onCompleteTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agenda-peek-done'));
    expect(cb.onCompleteTask).toHaveBeenCalledWith('t1');
    fireEvent.click(screen.getByTestId('agenda-peek-backlog'));
    expect(cb.onOpenBacklog).toHaveBeenCalledWith('wip');
    expect(screen.queryByTestId('agenda-peek-edit')).toBeNull();
  });

  it('opens the backlog with no list when the task has none', () => {
    const cb = mount({ ...entry, list: null });
    expect(screen.queryByTestId('agenda-peek-list')).toBeNull();
    fireEvent.click(screen.getByTestId('agenda-peek-backlog'));
    expect(cb.onOpenBacklog).toHaveBeenCalledWith(null);
  });
});

describe('placePopover', () => {
  const screenBox = { w: 1280, h: 800 };
  it('sits under the chip, flush with its left edge, when there is room', () => {
    expect(placePopover({ left: 100, top: 200, bottom: 220 }, screenBox, 300)).toEqual({ left: 100, top: 226 });
  });
  it('flips above the chip when the bottom of the screen is too close', () => {
    const at = placePopover({ left: 100, top: 700, bottom: 720 }, screenBox, 300);
    expect(at.top).toBe(700 - 6 - 300);
  });
  it('never leaves the screen on the right or the left', () => {
    expect(placePopover({ left: 1250, top: 200, bottom: 220 }, screenBox, 300).left).toBe(1280 - PEEK_WIDTH - PEEK_SCREEN_MARGIN);
    expect(placePopover({ left: 2, top: 200, bottom: 220 }, screenBox, 300).left).toBe(PEEK_SCREEN_MARGIN);
  });
  it('never goes above the top margin even when nothing fits', () => {
    expect(placePopover({ left: 100, top: 100, bottom: 120 }, { w: 1280, h: 300 }, 400).top).toBe(PEEK_SCREEN_MARGIN);
  });
});
