// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaActions — every change a human (or, through the agent door, a
 * reviewed plan) can make to an appointment, written once.
 *
 * Everything here goes through {@link mutateAgenda}, which refuses to write
 * before the file has been read (agendaStore's own guard).
 *
 * @module widgets/agenda/agendaActions
 */
import { mutateAgenda, readAgenda } from './agendaStore';
import {
  changesSourceFields,
  clampMinutesBefore,
  dayKey,
  defaultAlarm,
  isWritableSource,
  newEventId,
  withDismissedSource,
  withOccurrenceDone,
  type AgendaAlarm,
  type AgendaData,
  type AgendaEvent,
  type EventRecurrence,
} from './agendaShared';
import { nextOccurrence } from './agendaRecurrence';
import { detachOccurrence, shiftSeries, withExdate } from './agendaSeries';
import { firedAgendaAlarm, snoozeAgendaAlarm } from './agendaAlarm';
import { acknowledgeAgendaRing } from './agendaRingAck';

export function findEvent(data: AgendaData, eventId: string): AgendaEvent | null {
  return data.events.find(e => e.id === eventId) ?? null;
}

export interface NewEventFields {
  title: string;
  description?: string;
  location?: string;
  color?: string;
  startAt: number;
  endAt?: number;
  allDay?: boolean;
  recurrence?: EventRecurrence;
  recurrenceUntil?: number;
  /** A full RFC 5545 rule, for what the simple kinds cannot say (doc 168 lot 2). */
  rrule?: string;
  linkedTaskIds?: string[];
  alarm?: AgendaAlarm;
}

export function addEvent(fields: NewEventFields): Promise<boolean> {
  const title = fields.title.trim();
  if (!title || !Number.isFinite(fields.startAt)) return Promise.resolve(false);
  const now = Date.now();
  const event: AgendaEvent = {
    id: newEventId(),
    title,
    startAt: fields.startAt,
    createdAt: now,
    updatedAt: now,
    ...(fields.description?.trim() ? { description: fields.description.trim() } : {}),
    ...(fields.location?.trim() ? { location: fields.location.trim() } : {}),
    ...(fields.color ? { color: fields.color } : {}),
    ...(fields.endAt != null && fields.endAt > fields.startAt ? { endAt: fields.endAt } : {}),
    ...(fields.allDay ? { allDay: true } : {}),
    ...(fields.recurrence ? { recurrence: fields.recurrence } : {}),
    ...(fields.recurrenceUntil != null ? { recurrenceUntil: fields.recurrenceUntil } : {}),
    ...(fields.rrule ? { rrule: fields.rrule } : {}),
    ...(fields.linkedTaskIds && fields.linkedTaskIds.length > 0 ? { linkedTaskIds: fields.linkedTaskIds } : {}),
    ...(fields.alarm ? { alarm: fields.alarm } : {}),
  };
  return mutateAgenda(data => ({ ...data, events: [...data.events, event] }));
}

function patchEvent(
  data: AgendaData,
  eventId: string,
  patch: (event: AgendaEvent) => AgendaEvent,
): AgendaData {
  const idx = data.events.findIndex(e => e.id === eventId);
  if (idx < 0) return data;
  const current = data.events[idx];
  if (!current) return data;
  const updated = patch(current);
  if (updated === current) return data;
  const events = data.events.slice();
  events[idx] = updated;
  return { ...data, events };
}

/**
 * What one edit states.
 *
 * 🚨 NOT `Partial<NewEventFields>`, and the difference is the whole point:
 * creating an appointment and editing one do not mean the same thing by "this
 * key is missing." On the create side an absent `location` means "there
 * isn't one"; here it means "leave whatever is there alone" — so every field
 * a person can EMPTY needs a value that says *emptied*, distinct from absent.
 * A form that omitted the key instead (the shape `AgendaAddForm` builds for a
 * new appointment) could not un-set a single one of them, and the widget lit
 * its "SAVED" badge over a file that had not changed.
 *
 * `''` empties a text field; `null` empties the rest.
 */
export type EditEventFields =
  Partial<Omit<NewEventFields, 'endAt' | 'recurrence' | 'recurrenceUntil' | 'rrule' | 'alarm'>> & {
    /** `null` = no end time (a point, not a block). */
    endAt?: number | null;
    /** `null` = stop repeating. */
    recurrence?: EventRecurrence | null;
    /** `null` = the series never ends. */
    recurrenceUntil?: number | null;
    /**
     * `null` = no full rule. Stated together with `recurrence` by the editor:
     * a series is ONE of the two spellings, never both meaning different things.
     */
    rrule?: string | null;
    /**
     * The reminder's lead time in minutes — `null` removes the reminder.
     *
     * The lead time, not a whole {@link AgendaAlarm}: it is the only part of
     * a reminder the edit form owns, so an existing alarm's ring, volume and
     * `lastFiredKey` are carried over rather than reset to the defaults on
     * every save. Use {@link setAlarm} to replace a reminder wholesale.
     */
    alarmMinutesBefore?: number | null;
  };

export function editEvent(eventId: string, fields: EditEventFields): Promise<boolean> {
  // An edit that touches the reminder answers the ring in flight, like setAlarm.
  if (fields.alarmMinutesBefore !== undefined) acknowledgeAgendaRing(eventId);
  return mutateAgenda(data => patchEvent(data, eventId, event => editedEvent(event, fields)));
}

/** `event` with `fields` applied, each field in turn. */
function editedEvent(event: AgendaEvent, fields: EditEventFields): AgendaEvent {
  const startAt = fields.startAt ?? event.startAt;
  const endAt = fields.endAt !== undefined ? fields.endAt : event.endAt;
  const next: AgendaEvent = {
    ...event,
    startAt,
    updatedAt: Date.now(),
    ...(fields.title !== undefined ? { title: fields.title.trim() || event.title } : {}),
  };
  editTexts(next, fields);
  if (endAt != null && endAt > startAt) next.endAt = endAt; else delete next.endAt;
  if (fields.allDay !== undefined) {
    if (fields.allDay) next.allDay = true; else delete next.allDay;
  }
  editSeries(next, fields);
  editLinksAndAlarm(next, event, fields);
  // An edit of what Google or CalDAV owns waits to be sent back (doc 168
  // lot 3): the Agenda pushes it, and a sync does not overwrite it meanwhile.
  if (isWritableSource(next.sourceId) && changesSourceFields(event, next)) next.syncPending = next.updatedAt ?? Date.now();
  return next;
}

/** The note, the place and the colour: set, or cleared by an empty value. */
function editTexts(next: AgendaEvent, fields: EditEventFields): void {
  if (fields.description !== undefined) {
    if (fields.description.trim()) next.description = fields.description.trim();
    else delete next.description;
  }
  if (fields.location !== undefined) {
    if (fields.location.trim()) next.location = fields.location.trim();
    else delete next.location;
  }
  if (fields.color !== undefined) {
    if (fields.color) next.color = fields.color; else delete next.color;
  }
}

/** The series by either spelling, then its end date. */
function editSeries(next: AgendaEvent, fields: EditEventFields): void {
  if (fields.recurrence !== undefined) {
    if (fields.recurrence) next.recurrence = fields.recurrence;
    else {
      delete next.recurrence;
      // The series end date goes with the series. Leaving it behind is how
      // an event ends up carrying "no occurrence after 1 June" with no
      // series to bound (see occurrencesInRange's note on the same field).
      delete next.recurrenceUntil;
    }
  }
  if (fields.rrule !== undefined) {
    if (fields.rrule) next.rrule = fields.rrule; else delete next.rrule;
  }
  // No series left by either spelling: its end and its exceptions go with it.
  if ((fields.recurrence !== undefined || fields.rrule !== undefined) && !next.recurrence && !next.rrule) {
    delete next.recurrenceUntil;
    delete next.exdates;
  }
  if (fields.recurrenceUntil !== undefined) {
    if (fields.recurrenceUntil != null) next.recurrenceUntil = fields.recurrenceUntil;
    else delete next.recurrenceUntil;
  }
}

/** The prep tasks and the reminder. */
function editLinksAndAlarm(next: AgendaEvent, event: AgendaEvent, fields: EditEventFields): void {
  if (fields.linkedTaskIds !== undefined) {
    if (fields.linkedTaskIds.length > 0) next.linkedTaskIds = fields.linkedTaskIds;
    else delete next.linkedTaskIds;
  }
  if (fields.alarmMinutesBefore !== undefined) {
    if (fields.alarmMinutesBefore === null) delete next.alarm;
    else if (event.alarm) {
      next.alarm = { ...event.alarm, minutesBefore: clampMinutesBefore(fields.alarmMinutesBefore) };
    } else {
      next.alarm = defaultAlarm(fields.alarmMinutesBefore);
    }
  }
}

// ── One occurrence of a series (doc 168 lot 2) ────────────────────────────────

/** The series no longer occurs on the day of `occStart` (« supprimer cette fois »). */
export function excludeOccurrence(eventId: string, occStart: number): Promise<boolean> {
  return mutateAgenda(data => patchEvent(data, eventId, event => withExdate(event, occStart)));
}

/**
 * « This time only »: the occurrence leaves the series and comes back as a
 * one-off at `times`. ONE write for both halves, so a failure never leaves the
 * occurrence gone from the series without its copy (or the reverse).
 * Resolves to the new one-off's id, or null when nothing was written.
 */
export async function detachAndMove(
  eventId: string,
  occStart: number,
  times: { startAt: number; endAt: number | null },
): Promise<string | null> {
  let singleId: string | null = null;
  const ok = await mutateAgenda(data => {
    const idx = data.events.findIndex(e => e.id === eventId);
    const series = idx >= 0 ? data.events[idx] : undefined;
    if (!series) return data;
    const out = detachOccurrence(series, occStart, times);
    singleId = out.single.id;
    const events = data.events.slice();
    events[idx] = out.series;
    events.push(out.single);
    return { ...data, events };
  });
  return ok ? (singleId as string | null) : null;
}

/**
 * Undoes {@link detachAndMove}: the one-off goes, the series occurs on that
 * day again. One write.
 */
export function reattachOccurrence(eventId: string, occStart: number, singleId: string): Promise<boolean> {
  const key = dayKey(occStart);
  return mutateAgenda(data => {
    const events = data.events
      .filter(e => e.id !== singleId)
      .map(e => {
        if (e.id !== eventId || !e.exdates) return e;
        const exdates = e.exdates.filter(d => d !== key);
        const next: AgendaEvent = { ...e, updatedAt: Date.now() };
        if (exdates.length > 0) next.exdates = exdates; else delete next.exdates;
        return next;
      });
    return { ...data, events };
  });
}

/**
 * « The whole series » moved by the gesture made on one occurrence. Resolves
 * to the series as it was (for an undo), or null when nothing was written —
 * including a series pinned to dates that cannot turn (agendaSeries.shiftSeries).
 */
export async function moveWholeSeries(
  eventId: string,
  occStart: number,
  times: { startAt: number; endAt: number | null },
): Promise<AgendaEvent | null> {
  let before: AgendaEvent | null = null;
  let refused = false;
  const ok = await mutateAgenda(data => {
    const idx = data.events.findIndex(e => e.id === eventId);
    const series = idx >= 0 ? data.events[idx] : undefined;
    if (!series) return data;
    const shifted = shiftSeries(series, occStart, times);
    if (!shifted) { refused = true; return data; }
    before = series;
    const events = data.events.slice();
    events[idx] = shifted;
    return { ...data, events };
  });
  return ok && !refused ? (before as AgendaEvent | null) : null;
}

/** Puts an appointment back exactly as it was (the undo of a whole-series move). */
export function restoreEvent(previous: AgendaEvent): Promise<boolean> {
  return mutateAgenda(data => {
    const idx = data.events.findIndex(e => e.id === previous.id);
    if (idx < 0) return data;
    const events = data.events.slice();
    events[idx] = previous;
    return { ...data, events };
  });
}


export function deleteEvent(eventId: string): Promise<boolean> {
  return mutateAgenda(data => {
    const gone = data.events.find(e => e.id === eventId);
    if (!gone) return data;
    // An imported appointment deleted HERE only stays deleted here: a re-sync
    // must not bring it back (doc 168 lot 3). Its source is not touched.
    return withDismissedSource({ ...data, events: data.events.filter(e => e.id !== eventId) }, gone.sourceId);
  });
}

export function setAlarm(eventId: string, alarm: AgendaAlarm | null): Promise<boolean> {
  // Retuning, switching off or removing a reminder all mean the same thing
  // about the ring happening right now: the person has seen it (same rule as
  // todoActions.setAlarm). Without this the engine would keep the alert up
  // against a schedule that no longer exists.
  acknowledgeAgendaRing(eventId);
  return mutateAgenda(data => patchEvent(data, eventId, event => {
    if (!alarm) {
      if (!event.alarm) return event;
      const { alarm: _dropped, ...rest } = event;
      return rest;
    }
    return { ...event, alarm };
  }));
}

/** Records that one occurrence's alarm rang, so the next fire is computed
 *  from here rather than replaying every occurrence since the last open.
 *  Written the moment the ring STARTS (useAgendaAlarms), never when it is
 *  answered; clears a pending snooze, which this ring fulfils. */
export function markAlarmFired(eventId: string, occurrenceKey: string): Promise<boolean> {
  return mutateAgenda(data => patchEvent(data, eventId, event =>
    event.alarm ? { ...event, alarm: firedAgendaAlarm(event.alarm, occurrenceKey) } : event));
}

/** "Later" — the same occurrence rings again in `minutes`. Acknowledges the
 *  ring first, so the rail clears now rather than on the next tick. */
export function snoozeEventAlarm(eventId: string, occurrenceKey: string, minutes: number): Promise<boolean> {
  const now = Date.now();
  acknowledgeAgendaRing(eventId);
  return mutateAgenda(data => patchEvent(data, eventId, event =>
    event.alarm ? { ...event, alarm: snoozeAgendaAlarm(event.alarm, occurrenceKey, minutes, now) } : event));
}

/** "Got it" — silences this occurrence; the next one is armed on its own. */
export function dismissEventRing(eventId: string, occurrenceKey: string): Promise<boolean> {
  acknowledgeAgendaRing(eventId);
  return mutateAgenda(data => patchEvent(data, eventId, event =>
    event.alarm ? { ...event, alarm: firedAgendaAlarm(event.alarm, occurrenceKey) } : event));
}

/**
 * "Done" — silences this occurrence like "Got it", and marks it as done: the
 * appointment stays in the agenda, shown checked. `occurrenceKey` is the
 * alarm's own key (`${eventId}:${dayKey}`).
 */
export function completeEventRing(eventId: string, occurrenceKey: string): Promise<boolean> {
  acknowledgeAgendaRing(eventId);
  const day = occurrenceKey.startsWith(`${eventId}:`) ? occurrenceKey.slice(eventId.length + 1) : '';
  return mutateAgenda(data => patchEvent(data, eventId, event => {
    const silenced = event.alarm ? { ...event, alarm: firedAgendaAlarm(event.alarm, occurrenceKey) } : event;
    return withOccurrenceDone(silenced, day, true);
  }));
}

export type RescheduleOutcome = 'moved' | 'locked' | 'failed';

/**
 * Puts one occurrence off to `startAt` (an alert dragged onto a day of the
 * Agenda). The length is kept, the ring in flight is answered, and the
 * reminder is armed again for the new time.
 *
 * A one-off moves. An occurrence of a series leaves it (« this time only »),
 * the series itself is untouched. An appointment imported from a calendar the
 * app cannot write to is refused (`locked`): moved here only, the next sync
 * would put it back.
 */
export async function rescheduleEventOccurrence(
  eventId: string,
  occStart: number,
  startAt: number,
): Promise<RescheduleOutcome> {
  const event = findEvent(readAgenda(), eventId);
  if (!event || !Number.isFinite(startAt)) return 'failed';
  if (event.sourceId && !isWritableSource(event.sourceId)) return 'locked';
  const length = event.endAt != null && event.endAt > event.startAt ? event.endAt - event.startAt : null;
  const times = { startAt, endAt: length !== null ? startAt + length : null };

  if (event.recurrence || event.rrule) {
    // The detached one-off carries a reminder that has not rung yet (agendaSeries).
    const singleId = await detachAndMove(eventId, occStart, times);
    if (!singleId) return 'failed';
    acknowledgeAgendaRing(eventId);
    return 'moved';
  }
  const ok = await editEvent(eventId, { startAt: times.startAt, endAt: times.endAt });
  if (!ok) return 'failed';
  acknowledgeAgendaRing(eventId);
  // 🚨 Armed again, or a move to later the SAME day would never ring: the
  // occurrence key is per day and `lastFiredKey` still names it.
  await mutateAgenda(data => patchEvent(data, eventId, e =>
    e.alarm ? { ...e, alarm: { ...e.alarm, lastFiredKey: null, snoozedUntil: null, snoozedKey: null } } : e));
  return 'moved';
}

/** Marks one occurrence (by its day, `YYYY-MM-DD`) as done, or takes the mark back. */
export function setOccurrenceDone(eventId: string, day: string, done: boolean): Promise<boolean> {
  return mutateAgenda(data => patchEvent(data, eventId, event => withOccurrenceDone(event, day, done)));
}

/** Adds or removes one task from an event's prep-task list. */
export function toggleLinkedTask(eventId: string, taskId: string): Promise<boolean> {
  return mutateAgenda(data => patchEvent(data, eventId, event => {
    const current = event.linkedTaskIds ?? [];
    const next = current.includes(taskId)
      ? current.filter(id => id !== taskId)
      : [...current, taskId];
    return next.length > 0 ? { ...event, linkedTaskIds: next } : (() => {
      const { linkedTaskIds: _dropped, ...rest } = event;
      return rest;
    })();
  }));
}

/**
 * Every event that still has an occurrence at or after `now`, soonest first.
 *
 * 🚨 By its NEXT occurrence, never by `startAt`. Sorting on the anchor (what
 * this used to do under this very docstring) puts a daily standup created two
 * years ago in front of a one-off happening in ten minutes, and keeps a
 * recurrence that ended last month in the list forever.
 */
export function upcomingEvents(data: AgendaData = readAgenda(), now: number = Date.now()): AgendaEvent[] {
  const dated: Array<{ event: AgendaEvent; at: number }> = [];
  for (const event of data.events) {
    const occ = nextOccurrence(event, now);
    if (occ) dated.push({ event, at: occ.start });
  }
  return dated.sort((a, b) => a.at - b.at).map(x => x.event);
}
