// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWeekGrid.test.tsx — the gestures of the time grid, through the real
 * component (doc 168 lot 1).
 *
 * jsdom does not lay anything out, so the grid's displayed rectangle is given
 * by hand: 7 columns of 100 px, 48 px per hour from y = 0. Every pointer
 * position below is computed against that rectangle.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import AgendaWeekGrid, { type AgendaWeekGridProps } from './AgendaWeekGrid';
import type { AgendaEvent } from './agendaShared';

const at = (d: number, h: number, mi = 0) => new Date(2026, 9, d, h, mi, 0, 0).getTime();
const t = (key: string) => key;

function setup(events: AgendaEvent[], over: Partial<AgendaWeekGridProps> = {}) {
  const props: AgendaWeekGridProps = {
    view: 'week',
    anchorKey: '2026-10-23', // a Friday: the week drawn is Mon 19 .. Sun 25
    onAnchorChange: vi.fn(),
    events,
    tasks: [],
    lang: 'fr',
    t,
    onOpenEvent: vi.fn(),
    onOpenTask: vi.fn(),
    onCreateSlot: vi.fn(),
    onWriteTimes: vi.fn().mockResolvedValue(true),
    onMoveSeries: vi.fn().mockResolvedValue({ ok: true, undo: vi.fn().mockResolvedValue(true) }),
    ...over,
  };
  const utils = render(<AgendaWeekGrid {...props} />);
  const days = screen.getByTestId('agenda-grid-days');
  const rect = { top: 0, left: 0, width: 700, height: 24 * 48, right: 700, bottom: 24 * 48, x: 0, y: 0, toJSON: () => ({}) };
  days.getBoundingClientRect = () => rect as DOMRect;
  return { props, ...utils };
}

/** The pointer at minute `m` of column `col`. */
const point = (col: number, m: number) => ({ clientX: col * 100 + 50, clientY: (m / 60) * 48, button: 0, pointerId: 1 });

describe('AgendaWeekGrid', () => {
  it('draws the locale week around the anchor', () => {
    setup([]);
    const headers = screen.getAllByTestId('agenda-grid-day-header').map(h => h.getAttribute('data-date'));
    expect(headers).toEqual(['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
  });

  // The mark is per occurrence: a daily series done on the 21st is done on
  // the 21st only, and every other day of the week stays as it was.
  it('marks the occurrence that was done, on its day only', () => {
    setup([
      { id: 'a', title: 'Standup', startAt: at(19, 9), endAt: at(19, 10), recurrence: { kind: 'daily' }, doneDays: ['2026-10-21'] },
      { id: 'b', title: 'Salon', startAt: at(22, 0), allDay: true, doneDays: ['2026-10-22'] },
    ]);
    const done = screen.getAllByTestId('agenda-grid-block').filter(b => b.getAttribute('data-done') === 'true');
    expect(done).toHaveLength(1);
    expect(done[0]!.closest('[data-date]')?.getAttribute('data-date')).toBe('2026-10-21');
    expect(screen.getByTestId('agenda-grid-allday-chip').getAttribute('data-done')).toBe('true');
  });

  it('drags an appointment one hour later and one day earlier, start and end together', async () => {
    const { props } = setup([{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }]);
    const block = screen.getByTestId('agenda-grid-block');
    fireEvent.pointerDown(block, point(4, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(3, 10 * 60 + 10));
    expect(screen.getByTestId('agenda-grid-ghost')).toBeTruthy();
    await act(async () => { fireEvent.pointerUp(window, point(3, 10 * 60 + 10)); });
    expect(props.onWriteTimes).toHaveBeenCalledWith('a', { startAt: at(22, 10), endAt: at(22, 11) });
    expect(props.onOpenEvent).not.toHaveBeenCalled();
  });

  it('a press that does not move opens the card and writes nothing', () => {
    const { props } = setup([{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }]);
    const block = screen.getByTestId('agenda-grid-block');
    fireEvent.pointerDown(block, point(4, 9 * 60 + 10));
    fireEvent.pointerUp(window, point(4, 9 * 60 + 10));
    expect(props.onOpenEvent).toHaveBeenCalledTimes(1);
    expect(props.onWriteTimes).not.toHaveBeenCalled();
  });

  it('pulling the bottom edge changes the end only', async () => {
    const { props } = setup([{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }]);
    const handle = screen.getByTestId('agenda-grid-block').querySelector('[data-resize-handle]') as HTMLElement;
    fireEvent.pointerDown(handle, point(4, 10 * 60 - 2));
    fireEvent.pointerMove(window, point(4, 11 * 60 + 25));
    await act(async () => { fireEvent.pointerUp(window, point(4, 11 * 60 + 25)); });
    expect(props.onWriteTimes).toHaveBeenCalledWith('a', { startAt: at(23, 9), endAt: at(23, 11, 30) });
  });

  it('an appointment from a read-only source does not move under a drag', async () => {
    const { props } = setup([{ id: 'g', title: 'Réunion', startAt: at(23, 9), endAt: at(23, 10), sourceId: 'ics:holidays:x' }]);
    const block = screen.getByTestId('agenda-grid-block');
    expect(block.getAttribute('data-locked')).toBe('imported');
    fireEvent.pointerDown(block, point(4, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 12 * 60));
    await act(async () => { fireEvent.pointerUp(window, point(4, 12 * 60)); });
    expect(props.onWriteTimes).not.toHaveBeenCalled();
    expect(screen.queryByTestId('agenda-grid-ghost')).toBeNull();
  });

  it('Escape during a drag writes nothing', async () => {
    const { props } = setup([{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }]);
    fireEvent.pointerDown(screen.getByTestId('agenda-grid-block'), point(4, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 12 * 60));
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => { fireEvent.pointerUp(window, point(4, 12 * 60)); });
    expect(props.onWriteTimes).not.toHaveBeenCalled();
  });

  it('a click on the empty grid proposes one hour; a drag proposes its span', () => {
    const { props } = setup([]);
    const days = screen.getByTestId('agenda-grid-days');
    fireEvent.pointerDown(days, point(1, 14 * 60 + 5));
    fireEvent.pointerUp(window, point(1, 14 * 60 + 5));
    expect(props.onCreateSlot).toHaveBeenLastCalledWith({ startAt: at(20, 14), endAt: at(20, 15) });

    fireEvent.pointerDown(days, point(2, 8 * 60));
    fireEvent.pointerMove(window, point(2, 9 * 60 + 40));
    fireEvent.pointerUp(window, point(2, 9 * 60 + 40));
    expect(props.onCreateSlot).toHaveBeenLastCalledWith({ startAt: at(21, 8), endAt: at(21, 9, 45) });
  });

  it('offers to undo a move, and the undo writes the old times back', async () => {
    const { props } = setup([{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }]);
    fireEvent.pointerDown(screen.getByTestId('agenda-grid-block'), point(4, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 11 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(4, 11 * 60 + 10)); });
    expect(screen.getByTestId('agenda-grid-notice').textContent).toContain('agenda.grid.moved');
    await act(async () => { fireEvent.click(screen.getByTestId('agenda-grid-undo')); });
    expect(props.onWriteTimes).toHaveBeenLastCalledWith('a', { startAt: at(23, 9), endAt: at(23, 10) });
  });

  it('says « not saved » when the write fails, and offers no undo', async () => {
    setup(
      [{ id: 'a', title: 'Dentiste', startAt: at(23, 9), endAt: at(23, 10) }],
      { onWriteTimes: vi.fn().mockResolvedValue(false) },
    );
    fireEvent.pointerDown(screen.getByTestId('agenda-grid-block'), point(4, 9 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 11 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(4, 11 * 60 + 10)); });
    expect(screen.getByTestId('agenda-grid-notice').textContent).toContain('agenda.grid.saveFailed');
    expect(screen.queryByTestId('agenda-grid-undo')).toBeNull();
  });

  it('a series block dropped elsewhere asks « this time » or « the whole series » before writing', async () => {
    const series = { id: 's', title: 'Yoga', startAt: at(19, 18), endAt: at(19, 19), recurrence: { kind: 'daily' as const } };
    const { props } = setup([series]);
    const blocks = screen.getAllByTestId('agenda-grid-block');
    // Friday's occurrence (column 4), moved one hour later.
    fireEvent.pointerDown(blocks[4]!, point(4, 18 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 19 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(4, 19 * 60 + 10)); });
    expect(props.onWriteTimes).not.toHaveBeenCalled();
    expect(props.onMoveSeries).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('agenda-grid-series-one')); });
    expect(props.onMoveSeries).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's' }), at(23, 18), { startAt: at(23, 19), endAt: at(23, 20) }, 'one',
    );
    expect(screen.queryByTestId('agenda-grid-series-choice')).toBeNull();
  });

  /**
   * 🚨 Field 2026-10-28: a 30-minute series dropped in the full-screen week sat
   * there with no buttons. The ghost kept its span's height with `overflow:
   * hidden`, so « Cette fois » / « Toute la série » started below its edge.
   * jsdom measures nothing: what this pins is that the ghost holding the
   * question is not cut to that height.
   */
  it('the ghost holding the series question grows to show its buttons', async () => {
    setup([{ id: 's', title: 'Vérifier le hub', startAt: at(19, 10), recurrence: { kind: 'weekly' as const, weekdays: [] } }]);
    fireEvent.pointerDown(screen.getByTestId('agenda-grid-block'), point(0, 10 * 60 + 5));
    fireEvent.pointerMove(window, point(1, 11 * 60 + 5));
    await act(async () => { fireEvent.pointerUp(window, point(1, 11 * 60 + 5)); });
    const ghost = screen.getByTestId('agenda-grid-ghost');
    expect(ghost.contains(screen.getByTestId('agenda-grid-series-choice'))).toBe(true);
    expect(ghost.style.height).toBe('auto');
    expect(ghost.style.overflow).not.toBe('hidden');
  });

  it('Escape on the series choice writes nothing', async () => {
    const { props } = setup([{ id: 's', title: 'Yoga', startAt: at(19, 18), endAt: at(19, 19), recurrence: { kind: 'daily' as const } }]);
    fireEvent.pointerDown(screen.getAllByTestId('agenda-grid-block')[4]!, point(4, 18 * 60 + 10));
    fireEvent.pointerMove(window, point(4, 19 * 60 + 10));
    await act(async () => { fireEvent.pointerUp(window, point(4, 19 * 60 + 10)); });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('agenda-grid-series-choice')).toBeNull();
    expect(props.onMoveSeries).not.toHaveBeenCalled();
  });

  it('the arrows move by the days drawn', () => {
    const { props } = setup([]);
    fireEvent.click(screen.getByLabelText('agenda.grid.next'));
    expect(props.onAnchorChange).toHaveBeenCalledWith('2026-10-30');
  });
});
