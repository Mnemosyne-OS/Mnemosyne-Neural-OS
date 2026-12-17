// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaWeekModel.test.ts — the arithmetic of the week/day grid (doc 168 lot 1).
 *
 * ⚠️ The DST rule (positions from the wall clock, never milliseconds since
 * midnight) is asserted here on ordinary days only: the runner of this repo
 * sits in a zone without clock changes, so a day of 23 or 25 hours cannot be
 * built in this process. The round-trip tests below would catch a millisecond
 * formula only in a zone that shifts.
 */
import { describe, it, expect } from 'vitest';
import {
  addDaysToKey, atMinute, buildGridDays, columnAtX, columnCountFor, edgeScrollSpeed,
  GUTTER_PX, initialScrollTop, layoutColumns, lockReasonFor, MIN_COLUMN_PX,
  minuteAtY, minuteOfDay, moveTimes, resizeEnd, slotFromPress, snapMinute, stepDays, visibleDays,
  type GridBlock,
} from './agendaWeekModel';
import type { AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const ev = (over: Partial<AgendaEvent> & Pick<AgendaEvent, 'id' | 'startAt'>): AgendaEvent => ({ title: over.id, ...over });

describe('views and columns', () => {
  it('draws a full week until the grid is measured, then what fits', () => {
    expect(columnCountFor(null)).toBe(7);
    expect(columnCountFor(GUTTER_PX + 7 * MIN_COLUMN_PX)).toBe(7);
    expect(columnCountFor(GUTTER_PX + 7 * MIN_COLUMN_PX - 1)).toBe(3);
    expect(columnCountFor(GUTTER_PX + 3 * MIN_COLUMN_PX)).toBe(3);
    expect(columnCountFor(GUTTER_PX + 3 * MIN_COLUMN_PX - 1)).toBe(1);
  });

  it('a full week starts on the locale first weekday', () => {
    // 2026-10-23 is a Friday.
    expect(visibleDays('2026-10-23', 'week', 7, true)).toEqual([
      '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25',
    ]);
    expect(visibleDays('2026-10-23', 'week', 7, false)[0]).toBe('2026-10-18');
  });

  it('a narrow week and the day view start on the anchor itself', () => {
    expect(visibleDays('2026-10-23', 'week', 3, true)).toEqual(['2026-10-23', '2026-10-24', '2026-10-25']);
    expect(visibleDays('2026-10-23', 'day', 7, true)).toEqual(['2026-10-23']);
    expect(visibleDays('not-a-day', 'week', 7, true)).toEqual([]);
  });

  it('crosses months and years', () => {
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(stepDays('week', 3)).toBe(3);
    expect(stepDays('day', 7)).toBe(1);
  });
});

describe('minutes and pointers', () => {
  it('round-trips a minute of the day through an instant', () => {
    for (const minute of [0, 15, 570, 1425]) {
      const instant = atMinute('2026-10-23', minute)!;
      expect(minuteOfDay(instant)).toBe(minute);
    }
    // Past midnight lands on the next day.
    expect(atMinute('2026-10-23', 1440 + 30)).toBe(at(2026, 10, 24, 0, 30));
    expect(atMinute('bad', 10)).toBeNull();
  });

  it('snaps to the nearest quarter, inside the day', () => {
    expect(snapMinute(607)).toBe(600);
    expect(snapMinute(608)).toBe(615);
    expect(snapMinute(-20)).toBe(0);
    expect(snapMinute(1500)).toBe(1440);
  });

  it('reads a pointer against the DISPLAYED rectangle, zoom included', () => {
    // A grid drawn at half size (board zoomed out): 1152 px of layout shown as 576.
    expect(minuteAtY(100 + 288, 100, 576)).toBe(720);
    // Not laid out = unknown, never midnight.
    expect(minuteAtY(50, 0, 0)).toBeNull();
    expect(columnAtX(10 + 150, 10, 700, 7)).toBe(1);
    expect(columnAtX(9999, 10, 700, 7)).toBe(6);
    expect(columnAtX(5, 0, 0, 7)).toBeNull();
  });
});

describe('what a day holds', () => {
  it('positions a timed appointment by its local clock', () => {
    const [day] = buildGridDays([ev({ id: 'a', startAt: at(2026, 10, 23, 9, 30), endAt: at(2026, 10, 23, 11) })], [], ['2026-10-23']);
    expect(day!.blocks).toHaveLength(1);
    expect(day!.blocks[0]).toMatchObject({ startMin: 570, endMin: 660, continuesBefore: false, continuesAfter: false, lock: null });
  });

  it('cuts an appointment that crosses midnight into one piece per day', () => {
    const days = buildGridDays(
      [ev({ id: 'n', startAt: at(2026, 10, 23, 22), endAt: at(2026, 10, 24, 2) })],
      [], ['2026-10-23', '2026-10-24'],
    );
    expect(days[0]!.blocks[0]).toMatchObject({ startMin: 1320, endMin: 1440, continuesAfter: true });
    expect(days[1]!.blocks[0]).toMatchObject({ startMin: 0, endMin: 120, continuesBefore: true });
    expect(days[0]!.blocks[0]!.key).not.toBe(days[1]!.blocks[0]!.key);
  });

  it('finds an appointment that started before the first drawn day', () => {
    const [day] = buildGridDays([ev({ id: 'y', startAt: at(2026, 10, 22, 23), endAt: at(2026, 10, 23, 1) })], [], ['2026-10-23']);
    expect(day!.blocks[0]).toMatchObject({ startMin: 0, endMin: 60, continuesBefore: true });
  });

  it('an end exactly at midnight stays on the day before', () => {
    const days = buildGridDays(
      [ev({ id: 'm', startAt: at(2026, 10, 23, 23), endAt: at(2026, 10, 24, 0) })],
      [], ['2026-10-23', '2026-10-24'],
    );
    expect(days[0]!.blocks[0]).toMatchObject({ startMin: 1380, endMin: 1440, continuesAfter: false });
    expect(days[1]!.blocks).toHaveLength(0);
  });

  it('draws a moment without an end on its own day only', () => {
    const days = buildGridDays([ev({ id: 'p', startAt: at(2026, 10, 23, 23, 50) })], [], ['2026-10-23', '2026-10-24']);
    expect(days[0]!.blocks[0]).toMatchObject({ startMin: 1430, endMin: 1440, occEnd: null });
    expect(days[1]!.blocks).toHaveLength(0);
  });

  it('puts all-day appointments in their row, on every day of their span', () => {
    const days = buildGridDays(
      [ev({ id: 'c', startAt: at(2026, 10, 20), endAt: at(2026, 10, 22, 23, 59), allDay: true })],
      [], ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23'],
    );
    expect(days.map(d => d.allDay.length)).toEqual([0, 1, 1, 1, 0]);
    expect(days.every(d => d.blocks.length === 0)).toBe(true);
  });

  it('draws every occurrence of a series, and a series moves (doc 168 lot 2)', () => {
    const series = ev({ id: 's', startAt: at(2026, 10, 1, 8), endAt: at(2026, 10, 1, 9), recurrence: { kind: 'daily' } });
    const days = buildGridDays([series], [], ['2026-10-23', '2026-10-24']);
    expect(days.map(d => d.blocks.length)).toEqual([1, 1]);
    expect(days[0]!.blocks[0]!.lock).toBeNull();
  });

  it('marks the open tasks due on a day, at their time', () => {
    const tasks = [
      { id: 't1', text: 'open', completed: false, dueAt: at(2026, 10, 23, 14) },
      { id: 't2', text: 'done', completed: true, dueAt: at(2026, 10, 23, 15) },
      { id: 't3', text: 'other day', completed: false, dueAt: at(2026, 10, 25, 9) },
    ] as Task[];
    const [day] = buildGridDays([], tasks, ['2026-10-23']);
    expect(day!.tasks.map(m => [m.task.id, m.minute])).toEqual([['t1', 840]]);
  });
});

describe('overlap layout', () => {
  const block = (key: string, startMin: number, endMin: number): GridBlock => ({
    key, event: ev({ id: key, startAt: 0 }), occStart: 0, occEnd: 0,
    startMin, endMin, continuesBefore: false, continuesAfter: false, col: 0, cols: 1, lock: null,
  });

  it('gives two overlapping blocks half the width each', () => {
    const out = layoutColumns([block('a', 600, 660), block('b', 630, 690)]);
    expect(out.map(b => [b.key, b.col, b.cols])).toEqual([['a', 0, 2], ['b', 1, 2]]);
  });

  it('reuses a freed column and shares the group count', () => {
    const out = layoutColumns([block('a', 600, 720), block('b', 610, 640), block('c', 650, 700)]);
    expect(out.map(b => [b.key, b.col, b.cols])).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 1, 2]]);
  });

  it('keeps blocks that only touch at an edge at full width', () => {
    const out = layoutColumns([block('a', 600, 660), block('b', 660, 720)]);
    expect(out.map(b => b.cols)).toEqual([1, 1]);
  });
});

describe('what a gesture writes', () => {
  it('moves start and end together, onto a quarter hour', () => {
    const start = at(2026, 10, 23, 9, 7);
    const end = at(2026, 10, 23, 10, 7);
    const out = moveTimes(start, end, 52, 0)!;
    expect(out.startAt).toBe(at(2026, 10, 23, 10));
    expect(out.endAt! - out.startAt).toBe(end - start);
  });

  it('moves to another day', () => {
    const out = moveTimes(at(2026, 10, 23, 9), at(2026, 10, 23, 10), 0, 2)!;
    expect(out).toEqual({ startAt: at(2026, 10, 25, 9), endAt: at(2026, 10, 25, 10) });
  });

  it('keeps a moment without an end, and writes nothing when nothing moved', () => {
    expect(moveTimes(at(2026, 10, 23, 9), null, 60, 0)).toEqual({ startAt: at(2026, 10, 23, 10), endAt: null });
    expect(moveTimes(at(2026, 10, 23, 9), at(2026, 10, 23, 10), 5, 0)).toBeNull();
  });

  it('resizes to at least a quarter hour and gives an end to a moment', () => {
    const start = at(2026, 10, 23, 9);
    expect(resizeEnd(start, at(2026, 10, 23, 10), '2026-10-23', 11 * 60 + 2)).toBe(at(2026, 10, 23, 11));
    expect(resizeEnd(start, at(2026, 10, 23, 10), '2026-10-23', 8 * 60)).toBe(at(2026, 10, 23, 9, 15));
    expect(resizeEnd(start, null, '2026-10-23', 10 * 60)).toBe(at(2026, 10, 23, 10));
    expect(resizeEnd(start, at(2026, 10, 23, 10), '2026-10-23', 10 * 60)).toBeNull();
  });

  it('a click proposes one hour from the quarter under the pointer', () => {
    expect(slotFromPress('2026-10-23', 10 * 60 + 14, 10 * 60 + 14, false))
      .toEqual({ startAt: at(2026, 10, 23, 10), endAt: at(2026, 10, 23, 11) });
    // The last row of the day stays inside the day.
    expect(slotFromPress('2026-10-23', 1439, 1439, false))
      .toEqual({ startAt: at(2026, 10, 23, 23, 45), endAt: at(2026, 10, 24, 0) });
  });

  it('a drag proposes the span it covered, either direction', () => {
    expect(slotFromPress('2026-10-23', 14 * 60 + 40, 13 * 60 + 5, true))
      .toEqual({ startAt: at(2026, 10, 23, 13), endAt: at(2026, 10, 23, 14, 45) });
    expect(slotFromPress('2026-10-23', 600, 603, true))
      .toEqual({ startAt: at(2026, 10, 23, 10), endAt: at(2026, 10, 23, 10, 15) });
  });
});

describe('locks, scroll and edges', () => {
  it('locks only what comes from a read-only source', () => {
    expect(lockReasonFor({ sourceId: 'ics:holidays:x' })).toBe('imported');
    expect(lockReasonFor({ sourceId: 'google:primary:x' })).toBeNull();
    expect(lockReasonFor({ sourceId: 'caldav:icloud:x' })).toBeNull();
    expect(lockReasonFor({})).toBeNull();
  });

  it('opens an hour before now on today, else at 7 am', () => {
    expect(initialScrollTop(true, 9 * 60)).toBe(8 * 48);
    expect(initialScrollTop(true, 20)).toBe(0);
    expect(initialScrollTop(false, 9 * 60)).toBe(7 * 48);
  });

  it('scrolls only near an edge, faster closer to it', () => {
    expect(edgeScrollSpeed(300, 100, 500)).toBe(0);
    expect(edgeScrollSpeed(101, 100, 500)).toBeLessThan(0);
    expect(edgeScrollSpeed(499, 100, 500)).toBeGreaterThan(0);
    expect(Math.abs(edgeScrollSpeed(100, 100, 500))).toBeGreaterThan(Math.abs(edgeScrollSpeed(125, 100, 500)));
  });
});
