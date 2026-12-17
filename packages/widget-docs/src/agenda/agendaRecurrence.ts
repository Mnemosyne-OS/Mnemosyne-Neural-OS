// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRecurrence — turns one stored event into the concrete occurrences
 * that fall inside a visible window.
 *
 * A recurring event's anchor (`startAt`) can be years before the window
 * being drawn, so this fast-forwards to just before `rangeStart` with
 * calendar-safe arithmetic before walking forward — never raw millisecond
 * division for monthly/yearly, which would drift across months of unequal
 * length. The walk itself is capped at `maxOccurrences` regardless of how
 * far `rangeEnd` reaches, so a corrupted or absurd recurrence can never hang
 * a render.
 *
 * 🚨 Monthly/yearly occurrences are computed from the ORIGINAL `startAt`'s
 * day-of-month each time (`addMonths(event.startAt, i * step)`), never by
 * repeatedly stepping an already-clamped cursor. A "31st of every month"
 * event stepped cursor-to-cursor would clamp to the 28th in February and
 * then carry THAT day forward into every month after — March would land on
 * the 28th instead of the 31st. Deriving from the anchor each time keeps
 * every month's clamp independent.
 *
 * @module widgets/agenda/agendaRecurrence
 */
import { dayKey, type AgendaEvent } from './agendaShared';
import { expandRRule, parseRRule } from './agendaRRule';

export interface Occurrence {
  start: number;
  end: number | null;
  /** Stable per-occurrence key (`${eventId}:${dayKey}`) — what the alarm
   *  engine remembers as "already rang," so a recurring event never re-rings
   *  a past occurrence after the app reopens. */
  key: string;
}

export const MAX_OCCURRENCES = 400;

function addDays(at: number, days: number): number {
  const d = new Date(at);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/** `at` shifted by `months`, keeping `at`'s own day-of-month, clamped to the
 *  last day of the landing month when it is shorter. */
function addMonths(at: number, months: number): number {
  const d = new Date(at);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target.getTime();
}

function monthsBetween(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

export function occurrencesInRange(
  event: AgendaEvent,
  rangeStart: number,
  rangeEnd: number,
  maxOccurrences: number = MAX_OCCURRENCES,
): Occurrence[] {
  const duration = event.endAt != null && event.endAt > event.startAt ? event.endAt - event.startAt : null;
  const kind = event.recurrence?.kind ?? null;
  // 🚨 `recurrenceUntil` bounds a SERIES, so it says nothing about an event
  // that does not have one. Applied to a one-off it deleted the appointment
  // from the calendar outright — and that state is reachable without anyone
  // hand-editing the file: turn a "weekly until 1 June" meeting into "does
  // not repeat" on 15 June and the end date stays behind, describing a series
  // that no longer exists. The appointment simply stopped being drawn.
  const until = kind ? (event.recurrenceUntil ?? Infinity) : Infinity;
  const out: Occurrence[] = [];
  // Days the series skips (« cette fois seulement », doc 168 lot 2). An
  // excluded day is not a result and does not use up the cap.
  const excluded = event.exdates && event.exdates.length > 0 ? new Set(event.exdates) : null;

  // A full rule, when readable, IS the series. An unreadable one falls through
  // to the simple kind (or a one-off), never to a guess.
  if (event.rrule) {
    const rule = parseRRule(event.rrule);
    if (rule) {
      const starts = expandRRule(event.startAt, rule, rangeStart, rangeEnd, {
        max: maxOccurrences,
        ...(excluded ? { excluded } : {}),
        ...(event.recurrenceUntil != null ? { until: event.recurrenceUntil } : {}),
        dayKeyOf: dayKey,
      });
      return starts.map(start => ({ start, end: duration !== null ? start + duration : null, key: `${event.id}:${dayKey(start)}` }));
    }
  }

  const tryPush = (start: number): boolean => {
    // Checked FIRST, not just read after pushing: a walk's own search budget
    // (below) is deliberately looser than `maxOccurrences` so a few initial
    // misses don't make it give up early — without this, a cursor that lands
    // in range on one of those extra iterations would still get pushed, one
    // result over the cap, before the length check ever caught it.
    if (out.length >= maxOccurrences) return false;
    if (start > rangeEnd || start > until) return false;
    if (start >= event.startAt && start >= rangeStart && !excluded?.has(dayKey(start))) {
      out.push({ start, end: duration !== null ? start + duration : null, key: `${event.id}:${dayKey(start)}` });
    }
    return out.length < maxOccurrences;
  };

  if (!kind) {
    tryPush(event.startAt);
    return out;
  }

  if (kind === 'daily') {
    const daysAhead = Math.max(0, Math.floor((rangeStart - event.startAt) / 86_400_000) - 1);
    let cursor = daysAhead > 0 ? addDays(event.startAt, daysAhead) : event.startAt;
    // Same reason as weekly, just below: the `-1` margin can still land the
    // cursor a couple of days short of rangeStart whenever the anchor's own
    // time-of-day is later than rangeStart's, so the walk needs a BIT more
    // budget than the result cap gives it — bounding it on maxOccurrences
    // alone (as this used to) let `nextOccurrence` (cap 1) give up after a
    // single miss, one step before the occurrence it was looking for.
    let guard = 0;
    const guardMax = maxOccurrences + 3 + (excluded?.size ?? 0);
    while (cursor <= rangeEnd && cursor <= until && guard < guardMax) {
      if (!tryPush(cursor)) break;
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    return out;
  }

  if (kind === 'weekly') {
    const weekdays = event.recurrence?.kind === 'weekly' && event.recurrence.weekdays.length > 0
      ? event.recurrence.weekdays
      : [new Date(event.startAt).getDay()];
    // A week-sized jump toward rangeStart, then a day-by-day walk that only
    // ever spans the visible window (bounded separately from maxOccurrences
    // so a sparse weekday list still reaches the range).
    const weeksAhead = Math.max(0, Math.floor((rangeStart - event.startAt) / 604_800_000) - 1);
    let cursor = weeksAhead > 0 ? addDays(event.startAt, weeksAhead * 7) : event.startAt;
    let guard = 0;
    const guardMax = Math.max((maxOccurrences + (excluded?.size ?? 0)) * 8, 400);
    while (cursor <= rangeEnd && cursor <= until && guard < guardMax) {
      if (cursor >= event.startAt && weekdays.includes(new Date(cursor).getDay())) {
        if (!tryPush(cursor)) break;
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    return out;
  }

  // monthly / yearly — index-based, always derived from the original anchor.
  const stepMonths = kind === 'monthly' ? 1 : 12;
  const periodsAhead = Math.max(0, Math.floor(monthsBetween(event.startAt, rangeStart) / stepMonths) - 1);
  let i = periodsAhead;
  // Same guard-separate-from-cap fix as daily, above: a monthly/yearly anchor
  // whose day-of-month falls AFTER rangeStart's can need two fast-forward
  // misses before the first real hit (e.g. anchored the 31st, `rangeStart`
  // the 20th) — `nextOccurrence`'s cap of 1 gave up after the first one.
  let guard = 0;
  const guardMax = maxOccurrences + 3 + (excluded?.size ?? 0);
  while (guard < guardMax) {
    const start = addMonths(event.startAt, i * stepMonths);
    if (start > rangeEnd || start > until) break;
    if (!tryPush(start)) break;
    i += 1;
    guard += 1;
  }
  return out;
}

/** The single next occurrence at or after `from`, or null when the event has
 *  none (a one-off in the past, or a recurrence that has ended). Used by the
 *  alarm engine and the far view — both want "what's coming up," not a list. */
export function nextOccurrence(event: AgendaEvent, from: number): Occurrence | null {
  // A year-wide window is enough to find the next hit for every kind here
  // (yearly included) without scanning unbounded time.
  const found = occurrencesInRange(event, from, from + 366 * 86_400_000, 1);
  return found[0] ?? null;
}
