// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaSeries — the pure half of editing a repeating appointment (doc 168
 * lot 2): which spelling a rule is saved in, and what « this time only » and
 * « the whole series » write.
 *
 * @module widgets/agenda/agendaSeries
 */
import { parseRRule, formatRRule, type RRule } from './agendaRRule';
import { dayKey, newEventId, type AgendaEvent, type EventRecurrence } from './agendaShared';

/**
 * The simple kind that says EXACTLY what a rule says, or null.
 *
 * Exactly, because an older reader acts on the simple kind alone: a rule saved
 * as « weekly » when it means « every other week » would make that reader draw
 * (and ring) a week the series skips. Monthly is simple only up to the 28th:
 * the simple kind clamps « the 31st » to short months, a rule skips them.
 */
export function simpleRecurrenceOf(rule: RRule, startAt: number): EventRecurrence | null {
  if (rule.interval !== 1 || rule.count !== undefined || rule.until !== undefined
    || rule.byMonthDay || rule.byMonth || rule.bySetPos) return null;
  switch (rule.freq) {
    case 'DAILY': return rule.byDay ? null : { kind: 'daily' };
    case 'WEEKLY':
      if (rule.byDay?.some(d => d.nth !== undefined)) return null;
      return { kind: 'weekly', weekdays: rule.byDay ? rule.byDay.map(d => d.weekday).sort((a, b) => a - b) : [] };
    case 'MONTHLY': return !rule.byDay && new Date(startAt).getDate() <= 28 ? { kind: 'monthly' } : null;
    case 'YEARLY': {
      const d = new Date(startAt);
      return !rule.byDay && !(d.getMonth() === 1 && d.getDate() === 29) ? { kind: 'yearly' } : null;
    }
  }
}

/**
 * The fields a series is saved in: the simple kind when it says the same
 * thing (its end in `recurrenceUntil`, which older readers know), else the rule.
 */
export function seriesFields(rule: RRule | null, startAt: number): {
  recurrence: EventRecurrence | null; rrule: string | null; recurrenceUntil: number | null;
} {
  if (!rule) return { recurrence: null, rrule: null, recurrenceUntil: null };
  const { until, ...rest } = rule;
  const simple = simpleRecurrenceOf(rest, startAt);
  return simple
    ? { recurrence: simple, rrule: null, recurrenceUntil: until ?? null }
    : { recurrence: null, rrule: formatRRule(rule), recurrenceUntil: null };
}

/** The rule an appointment follows, whichever spelling it is stored in; null for a one-off. */
export function ruleOf(event: Pick<AgendaEvent, 'recurrence' | 'rrule' | 'startAt'>): RRule | null {
  if (event.rrule) {
    const parsed = parseRRule(event.rrule);
    if (parsed) return parsed;
  }
  const r = event.recurrence;
  if (!r) return null;
  switch (r.kind) {
    case 'daily': return { freq: 'DAILY', interval: 1, wkst: 1 };
    case 'weekly': return {
      freq: 'WEEKLY', interval: 1, wkst: 1,
      byDay: (r.weekdays.length > 0 ? r.weekdays : [new Date(event.startAt).getDay()]).map(weekday => ({ weekday })),
    };
    case 'monthly': return { freq: 'MONTHLY', interval: 1, wkst: 1 };
    case 'yearly': return { freq: 'YEARLY', interval: 1, wkst: 1 };
  }
}

/** The series with one more day it skips. */
export function withExdate(event: AgendaEvent, occStart: number): AgendaEvent {
  const key = dayKey(occStart);
  const exdates = Array.from(new Set([...(event.exdates ?? []), key]));
  return { ...event, exdates, updatedAt: Date.now() };
}

/**
 * « This time only »: the occurrence leaves the series (an exception) and
 * comes back as a one-off at its new times, carrying what the person sees on
 * it: title, place, note, colour, people and the reminder (rung for nobody yet).
 */
export function detachOccurrence(
  series: AgendaEvent,
  occStart: number,
  times: { startAt: number; endAt: number | null },
  now: number = Date.now(),
): { series: AgendaEvent; single: AgendaEvent } {
  // `doneDays` stays with the series: its marks are about other days.
  const { recurrence: _r, rrule: _rr, exdates: _ex, recurrenceUntil: _u, linkedTaskIds: _l, endAt: _e, doneDays: _d, alarm, id: _id, ...rest } = series;
  const single: AgendaEvent = {
    ...rest,
    id: newEventId(),
    startAt: times.startAt,
    ...(times.endAt !== null && times.endAt > times.startAt ? { endAt: times.endAt } : {}),
    ...(alarm ? { alarm: { ...alarm, lastFiredKey: null, snoozedUntil: null, snoozedKey: null } } : {}),
    seriesId: series.id,
    createdAt: now,
    updatedAt: now,
  };
  return { series: withExdate(series, occStart), single };
}

/**
 * « The whole series »: every occurrence moves by the gesture made on one.
 *
 * The anchor moves by the same wall-clock shift; the duration is kept. A move
 * to another WEEKDAY turns the series' weekdays with it. Null when the series
 * is pinned to dates that cannot turn (« the 2nd Tuesday », « the 15th »):
 * that move only makes sense for one occurrence.
 */
export function shiftSeries(
  series: AgendaEvent,
  occStart: number,
  times: { startAt: number; endAt: number | null },
): AgendaEvent | null {
  const from = new Date(occStart);
  const to = new Date(times.startAt);
  const dayShift = Math.round((
    new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
    - new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / 86_400_000);
  const minuteShift = (to.getHours() * 60 + to.getMinutes()) - (from.getHours() * 60 + from.getMinutes());
  const anchor = new Date(series.startAt);
  const startAt = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dayShift,
    anchor.getHours(), anchor.getMinutes() + minuteShift, 0, 0).getTime();
  const duration = times.endAt !== null && times.endAt > times.startAt ? times.endAt - times.startAt : null;
  const next: AgendaEvent = { ...series, startAt, updatedAt: Date.now() };
  if (duration !== null) next.endAt = startAt + duration; else delete next.endAt;
  // Exceptions name days of the old schedule; after a day move they would name the wrong ones.
  if (dayShift !== 0) delete next.exdates;
  if (dayShift === 0) return next;

  const turn = (weekday: number) => (((weekday + dayShift) % 7) + 7) % 7;
  if (series.rrule) {
    const rule = parseRRule(series.rrule);
    if (!rule) return null;
    if (rule.byMonthDay || rule.bySetPos || rule.byDay?.some(d => d.nth !== undefined)) return null;
    const turned: RRule = rule.byDay ? { ...rule, byDay: rule.byDay.map(d => ({ weekday: turn(d.weekday) })) } : rule;
    next.rrule = formatRRule(turned);
    return next;
  }
  if (series.recurrence?.kind === 'weekly' && series.recurrence.weekdays.length > 0) {
    next.recurrence = { kind: 'weekly', weekdays: series.recurrence.weekdays.map(turn).sort((a, b) => a - b) };
  }
  return next;
}
