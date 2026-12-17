// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaWeekModel — the pure half of the week/day time grid (doc 168 lot 1).
 *
 * Which days are drawn, where an appointment sits in its day, how overlapping
 * appointments share the width, and what a gesture on the grid writes. Out of
 * the .tsx for the Fast Refresh rule (a module exporting both a component and
 * plain functions loses fast refresh), and so the arithmetic is tested without
 * a layout engine — jsdom has none.
 *
 * 🚨 Every position comes from the LOCAL wall clock (`getHours`/`getMinutes`),
 * never from milliseconds since midnight. A day with a clock change is 23 or 25
 * hours long; a millisecond offset would draw everything after the change one
 * hour off. The reverse direction (`atMinute`) builds the instant with the
 * `Date` constructor for the same reason.
 *
 * @module widgets/agenda/agendaWeekModel
 */
import { occurrencesInRange } from './agendaRecurrence';
import { dayKey, dayKeyEnd, dayKeyStart, isWritableSource, type AgendaEvent } from './agendaShared';
import type { Task } from '../todo/todoShared';

/** One hour of the grid, in layout pixels (before the board's zoom). */
export const HOUR_PX = 48;
export const DAY_MINUTES = 1440;
/** Every gesture lands on a quarter hour. */
export const SNAP_MINUTES = 15;
/** The shortest appointment a resize or a dragged slot can make. */
export const MIN_DURATION_MINUTES = 15;
/** How tall an appointment WITHOUT an end is drawn. Its row shows only its start. */
export const POINT_EVENT_MINUTES = 30;
/** What a plain click on an empty slot proposes. */
export const CLICK_SLOT_MINUTES = 60;
/** The hour labels on the left of the grid. */
export const GUTTER_PX = 44;
/** Below this a day column cannot hold a readable title. */
export const MIN_COLUMN_PX = 64;

/** The two views drawn on this grid (the month has its own, agendaMonthModel). */
export type GridView = 'week' | 'day';

/**
 * How many day columns the week view draws in a grid `width` pixels wide.
 *
 * `null` = not measured yet (the frame before the first ResizeObserver
 * callback, and jsdom) → a full week. That is a layout choice, never a number
 * shown to anyone, so drawing the common case first costs nothing.
 */
export function columnCountFor(width: number | null): 1 | 3 | 7 {
  if (width === null || !Number.isFinite(width)) return 7;
  if (width >= GUTTER_PX + 7 * MIN_COLUMN_PX) return 7;
  if (width >= GUTTER_PX + 3 * MIN_COLUMN_PX) return 3;
  return 1;
}

/** `key` shifted by `days` local days, or null when `key` is not a day. */
export function addDaysToKey(key: string, days: number): string | null {
  const start = dayKeyStart(key);
  if (start === null) return null;
  const d = new Date(start);
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime());
}

/**
 * The days a view draws around `anchorKey`, oldest first.
 *
 * A full week starts on the locale's first weekday; a narrower week (3 columns)
 * and the day view start on the anchor itself — the day the person is looking
 * at must be on screen. An unreadable anchor draws nothing rather than a guess.
 */
export function visibleDays(
  anchorKey: string,
  view: GridView,
  columns: number,
  weekStartsMonday: boolean,
): string[] {
  const start = dayKeyStart(anchorKey);
  if (start === null) return [];
  const count = view === 'day' ? 1 : Math.max(1, Math.round(columns));
  let first = anchorKey;
  if (view === 'week' && count === 7) {
    const weekday = new Date(start).getDay(); // 0 = Sunday
    const back = weekStartsMonday ? (weekday + 6) % 7 : weekday;
    first = addDaysToKey(anchorKey, -back) ?? anchorKey;
  }
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const key = addDaysToKey(first, i);
    if (key) out.push(key);
  }
  return out;
}

/** How far the arrows move the view: one screen of days. */
export function stepDays(view: GridView, columns: number): number {
  return view === 'day' ? 1 : Math.max(1, Math.round(columns));
}

/** Minutes since local midnight on the wall clock (DST-safe, see the header). */
export function minuteOfDay(at: number): number {
  const d = new Date(at);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * The instant at `minute` past local midnight of `key`, or null when `key` is
 * not a day. `minute` may fall outside 0..1440: the `Date` constructor carries
 * it into the neighbouring day, which is what a block dragged past midnight means.
 */
export function atMinute(key: string, minute: number): number | null {
  const start = dayKeyStart(key);
  if (start === null || !Number.isFinite(minute)) return null;
  const d = new Date(start);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.round(minute), 0, 0).getTime();
}

/** `minute` rounded to the nearest quarter hour, kept inside the day. */
export function snapMinute(minute: number, step: number = SNAP_MINUTES): number {
  const snapped = Math.round(minute / step) * step;
  return Math.max(0, Math.min(DAY_MINUTES, snapped));
}

/**
 * The minute under a pointer, from the grid's DISPLAYED rectangle.
 *
 * The board can be zoomed and the grid scrolled; `getBoundingClientRect`
 * already carries both, so a pointer position converts to minutes without
 * knowing either. A rectangle with no height (an element not laid out) gives
 * null — never minute 0, which would read as "dragged to midnight".
 */
export function minuteAtY(clientY: number, rectTop: number, rectHeight: number): number | null {
  if (!(rectHeight > 0)) return null;
  const minute = ((clientY - rectTop) / rectHeight) * DAY_MINUTES;
  return Math.max(0, Math.min(DAY_MINUTES, minute));
}

/** The column under a pointer, clamped to the drawn columns; null when not laid out. */
export function columnAtX(clientX: number, rectLeft: number, rectWidth: number, columns: number): number | null {
  if (!(rectWidth > 0) || columns < 1) return null;
  const col = Math.floor(((clientX - rectLeft) / rectWidth) * columns);
  return Math.max(0, Math.min(columns - 1, col));
}

// ── What a day holds ──────────────────────────────────────────────────────────

/** Why an appointment does not move under a drag (doc 168 §4.4). */
export type LockReason = 'imported';

/**
 * An appointment from a read-only source (an ICS subscription) would be put
 * back by its next sync, so it does not move under a drag; it opens on a click
 * like any other. Google and CalDAV edits are sent back (agendaShared).
 *
 * `readOnly` holds the source prefixes (`google:<calendarId>:`) of the
 * calendars the person can only read, a colleague's shared one: Google
 * refuses an edit there, so a drag would move a copy the next sync puts back.
 */
export function lockReasonFor(event: Pick<AgendaEvent, 'sourceId'>, readOnly?: ReadonlySet<string>): LockReason | null {
  const sid = event.sourceId;
  if (!sid) return null;
  if (!isWritableSource(sid)) return 'imported';
  if (readOnly) for (const prefix of readOnly) if (sid.startsWith(prefix)) return 'imported';
  return null;
}

export interface GridBlock {
  /** Unique per occurrence AND per day (a block cut at midnight has two). */
  key: string;
  event: AgendaEvent;
  occStart: number;
  /** The occurrence's real end; null for an appointment without one. */
  occEnd: number | null;
  /** Position inside THIS day, in minutes. */
  startMin: number;
  endMin: number;
  /** The occurrence began on an earlier day / goes on past midnight. */
  continuesBefore: boolean;
  continuesAfter: boolean;
  /** Overlap layout: this block's column, out of `cols` in its group. */
  col: number;
  cols: number;
  lock: LockReason | null;
}

export interface GridAllDay {
  key: string;
  event: AgendaEvent;
  occStart: number;
}

export interface GridTaskMark {
  task: Task;
  dueAt: number;
  minute: number;
}

export interface GridDay {
  key: string;
  allDay: GridAllDay[];
  blocks: GridBlock[];
  tasks: GridTaskMark[];
}

/**
 * Overlap layout, in place: blocks that overlap (directly or through a chain)
 * form a group; each block takes the first column of its group whose last block
 * has ended; every block of a group shares the group's column count.
 */
export function layoutColumns(blocks: GridBlock[]): GridBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || (b.endMin - b.startMin) - (a.endMin - a.startMin));
  let group: GridBlock[] = [];
  let colEnds: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const b of group) b.cols = colEnds.length;
    group = [];
    colEnds = [];
  };
  for (const block of sorted) {
    if (group.length > 0 && block.startMin >= groupEnd) close();
    let col = colEnds.findIndex(end => end <= block.startMin);
    if (col < 0) { col = colEnds.length; colEnds.push(block.endMin); } else colEnds[col] = block.endMin;
    block.col = col;
    group.push(block);
    groupEnd = Math.max(groupEnd, block.endMin);
  }
  if (group.length > 0) close();
  return sorted;
}

/** One day of the grid, its bounds known. */
interface DayCell { key: string; from: number; to: number }
/** One occurrence, as `occurrencesInRange` returns it. */
interface GridOcc { key: string; start: number; end: number | null }

/** Every occurrence of `event` in the window, on each day it touches. */
function placeEvent(
  event: AgendaEvent,
  bounds: ReadonlyArray<{ key: string; from: number | null; to: number | null }>,
  days: GridDay[],
  windowFrom: number,
  windowTo: number,
  readOnly: ReadonlySet<string> | undefined,
): void {
  const duration = event.endAt != null && event.endAt > event.startAt ? event.endAt - event.startAt : 0;
  for (const occ of occurrencesInRange(event, windowFrom - duration, windowTo)) {
    const occEnd = occ.end;
    const drawnEnd = occEnd ?? occ.start + POINT_EVENT_MINUTES * 60_000;
    bounds.forEach((b, i) => {
      if (b.from === null || b.to === null) return;
      const day = days[i];
      if (!day) return;
      const cell: DayCell = { key: b.key, from: b.from, to: b.to };
      if (event.allDay) {
        placeAllDay(day, cell, event, occ);
        return;
      }
      placeTimedBlock(day, cell, event, occ, drawnEnd, readOnly);
    });
  }
}

/** An all-day occurrence on the row of one day. */
function placeAllDay(day: GridDay, b: DayCell, event: AgendaEvent, occ: GridOcc): void {
  const occEnd = occ.end;
  // An all-day span covers every day from its first to its last, ends included.
  const lastDay = occEnd ?? occ.start;
  if (occ.start <= b.to && lastDay >= b.from) day.allDay.push({ key: `${occ.key}@${b.key}`, event, occStart: occ.start });
}

/** A timed occurrence as a block of one day, cut at its midnights. */
function placeTimedBlock(day: GridDay, b: DayCell, event: AgendaEvent, occ: GridOcc, drawnEnd: number, readOnly: ReadonlySet<string> | undefined): void {
  const occEnd = occ.end;
  // A timed block touches a day when it starts before the day ends and
  // ends after it begins. An end exactly at midnight belongs to the day before.
  if (occ.start > b.to || drawnEnd <= b.from) return;
  // An appointment without an end is a moment: it belongs to the day it
  // happens on, even when its drawn half hour would cross midnight.
  if (occEnd === null && occ.start < b.from) return;
  const continuesBefore = occ.start < b.from;
  const continuesAfter = occEnd !== null && drawnEnd > b.to + 1;
  const startMin = continuesBefore ? 0 : minuteOfDay(occ.start);
  let endMin = continuesAfter ? DAY_MINUTES : (drawnEnd > b.to ? DAY_MINUTES : minuteOfDay(drawnEnd));
  if (occEnd === null) endMin = Math.min(DAY_MINUTES, startMin + POINT_EVENT_MINUTES);
  if (endMin <= startMin) endMin = Math.min(DAY_MINUTES, startMin + MIN_DURATION_MINUTES);
  day.blocks.push({
    key: `${occ.key}@${b.key}`,
    event, occStart: occ.start, occEnd,
    startMin, endMin, continuesBefore, continuesAfter,
    col: 0, cols: 1,
    lock: lockReasonFor(event, readOnly),
  });
}

/** An open task with a due date, marked on the day it is due. */
function placeTask(task: Task, bounds: ReadonlyArray<{ key: string; from: number | null; to: number | null }>, days: GridDay[]): void {
  const due = task.dueAt;
  if (task.completed || due == null || !Number.isFinite(due)) return;
  const i = bounds.findIndex(b => b.from !== null && b.to !== null && due >= b.from && due <= b.to);
  const day = i >= 0 ? days[i] : undefined;
  if (day) day.tasks.push({ task, dueAt: due, minute: minuteOfDay(due) });
}

/**
 * Everything the grid draws on `dayKeys`: all-day appointments, timed blocks
 * (cut at midnight, laid out in columns), and the open To-do tasks due there.
 *
 * Occurrences are asked for from `first day − the appointment's own duration`:
 * `occurrencesInRange` only returns occurrences that START in the window, and
 * an appointment that began yesterday evening still belongs on this morning.
 */
export function buildGridDays(
  events: readonly AgendaEvent[],
  tasks: readonly Task[],
  dayKeys: readonly string[],
  readOnly?: ReadonlySet<string>,
): GridDay[] {
  const bounds = dayKeys.map(key => ({ key, from: dayKeyStart(key), to: dayKeyEnd(key) }));
  const days: GridDay[] = bounds.map(b => ({ key: b.key, allDay: [], blocks: [], tasks: [] }));
  const valid = bounds.filter((b): b is { key: string; from: number; to: number } => b.from !== null && b.to !== null);
  if (valid.length === 0) return days;
  const windowFrom = Math.min(...valid.map(b => b.from));
  const windowTo = Math.max(...valid.map(b => b.to));

  for (const event of events) placeEvent(event, bounds, days, windowFrom, windowTo, readOnly);

  for (const task of tasks) placeTask(task, bounds, days);

  for (const day of days) {
    day.blocks = layoutColumns(day.blocks);
    day.allDay.sort((a, b) => a.occStart - b.occStart);
    day.tasks.sort((a, b) => a.dueAt - b.dueAt);
  }
  return days;
}

// ── What a gesture writes ────────────────────────────────────────────────────

export interface EventTimes {
  startAt: number;
  /** `null` = the appointment keeps having no end. */
  endAt: number | null;
}

/**
 * A block moved by `deltaMinutes` (raw, snapped here) and `deltaDays`.
 *
 * The new start lands on a quarter hour; the duration is kept in real elapsed
 * time. Null when the gesture lands where it started (nothing to write) or the
 * start is not a readable instant.
 */
export function moveTimes(occStart: number, occEnd: number | null, deltaMinutes: number, deltaDays: number): EventTimes | null {
  if (!Number.isFinite(occStart)) return null;
  const targetKey = addDaysToKey(dayKey(occStart), deltaDays);
  if (!targetKey) return null;
  const targetMinute = Math.round((minuteOfDay(occStart) + deltaMinutes) / SNAP_MINUTES) * SNAP_MINUTES;
  const startAt = atMinute(targetKey, targetMinute);
  if (startAt === null || startAt === occStart) return null;
  const endAt = occEnd !== null && occEnd > occStart ? startAt + (occEnd - occStart) : null;
  return { startAt, endAt };
}

/**
 * The new end of a block whose bottom edge was pulled to `pointerMinute` of
 * `columnKey`. Snapped, at least {@link MIN_DURATION_MINUTES} after the start.
 * Null when nothing changes. An appointment without an end GETS one: pulling
 * its edge is how a point becomes a block.
 */
export function resizeEnd(occStart: number, occEnd: number | null, columnKey: string, pointerMinute: number): number | null {
  const raw = atMinute(columnKey, snapMinute(pointerMinute));
  if (raw === null || !Number.isFinite(occStart)) return null;
  const endAt = Math.max(raw, occStart + MIN_DURATION_MINUTES * 60_000);
  return endAt === occEnd ? null : endAt;
}

/**
 * The slot a press on the empty grid proposes.
 *
 * A click (no movement): one hour, starting at the quarter hour under the
 * pointer (floored, so a click in the 10:00 row proposes 10:00). A drag: the
 * span it covered, snapped, at least {@link MIN_DURATION_MINUTES}, either
 * direction. Kept inside the day.
 */
export function slotFromPress(
  key: string, downMinute: number, upMinute: number, moved: boolean,
): { startAt: number; endAt: number } | null {
  let a: number;
  let b: number;
  if (!moved) {
    a = Math.min(DAY_MINUTES - SNAP_MINUTES, Math.floor(downMinute / SNAP_MINUTES) * SNAP_MINUTES);
    b = Math.min(DAY_MINUTES, a + CLICK_SLOT_MINUTES);
  } else {
    a = snapMinute(Math.min(downMinute, upMinute));
    b = snapMinute(Math.max(downMinute, upMinute));
    if (b - a < MIN_DURATION_MINUTES) b = Math.min(DAY_MINUTES, a + MIN_DURATION_MINUTES);
    if (b - a < MIN_DURATION_MINUTES) a = b - MIN_DURATION_MINUTES;
  }
  const startAt = atMinute(key, a);
  const endAt = atMinute(key, b);
  if (startAt === null || endAt === null) return null;
  return { startAt, endAt };
}

/**
 * Where the grid opens: an hour before now when today is on screen, else 7 am.
 * In layout pixels.
 */
export function initialScrollTop(todayVisible: boolean, nowMinute: number): number {
  const minute = todayVisible ? Math.max(0, nowMinute - 60) : 7 * 60;
  return (minute / 60) * HOUR_PX;
}

/**
 * Auto-scroll speed while a gesture is near the top or bottom edge of the
 * scrolling area, in pixels per frame: negative upwards, 0 away from the edges.
 */
export function edgeScrollSpeed(clientY: number, top: number, bottom: number, edge = 32, max = 14): number {
  if (!(bottom > top)) return 0;
  if (clientY < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - clientY) / edge));
  if (clientY > bottom - edge) return Math.ceil(max * Math.min(1, (clientY - (bottom - edge)) / edge));
  return 0;
}

/** « 20 – 26 oct. 2026 » for the drawn days, in the app language. */
export function rangeLabel(dayKeys: readonly string[], lang: string): string {
  const first = dayKeys[0];
  const last = dayKeys[dayKeys.length - 1];
  const a = first ? dayKeyStart(first) : null;
  const b = last ? dayKeyStart(last) : null;
  if (a === null || b === null) return '';
  const fmt = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  if (a === b) {
    return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(a));
  }
  const ranged = fmt as Intl.DateTimeFormat & { formatRange?: (x: Date, y: Date) => string };
  return typeof ranged.formatRange === 'function'
    ? ranged.formatRange(new Date(a), new Date(b))
    : `${fmt.format(new Date(a))} – ${fmt.format(new Date(b))}`;
}

/** The two lines of a column header: short weekday and day of the month. */
export function dayHeader(key: string, lang: string): { weekday: string; day: string } {
  const at = dayKeyStart(key);
  if (at === null) return { weekday: '', day: key };
  const d = new Date(at);
  return {
    weekday: new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(d),
    day: String(d.getDate()),
  };
}

/** « 09:30 » from a minute of the day. */
export function clockLabel(minute: number): string {
  const m = Math.max(0, Math.min(DAY_MINUTES, Math.round(minute)));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
