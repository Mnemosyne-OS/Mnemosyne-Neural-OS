// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaOps — CHANGING and REMOVING appointments an agent did not create.
 *
 * `agendaPlan` files new events. This is the other half, and it is the one the
 * calendar needed most: an agent that could only ever add was an agent that
 * turned every correction into work for the human.
 *
 * Pure, for the same two reasons as `todoOps`: the renderer's bridge and main's
 * headless path (app closed, nobody holds a copy) run the SAME arithmetic, and a
 * batch is one write.
 *
 * ## 🚨 There is no archive here
 *
 * The backlog can tidy a task away and put it back. The calendar cannot: a
 * removed appointment is gone, and nothing in this file pretends otherwise. Two
 * consequences, both deliberate:
 *
 *  - every op names an `id` the caller read back from {@link agendaSnapshot} —
 *    never a title, never a date range. "Remove my meetings on Thursday" is how
 *    an agent removes the wrong Thursday, in a sentence that reads perfectly.
 *  - a successful removal reports the event's TITLE and START back, so the
 *    sentence the human eventually reads names what disappeared rather than a
 *    count. A number cannot be checked against a memory; a title can.
 *
 * A recurring event is removed as a SERIES — there is no "just this Tuesday" in
 * the file's model (agendaShared knows four cadences and no exceptions), so
 * inventing one here would mean writing a state the loader cannot read back.
 *
 * @module widgets/agenda/agendaOps
 */
import {
  changesSourceFields, defaultAlarm, isWritableSource, normalizeEvent, normalizeRecurrence, withDismissedSource,
  type AgendaData, type EventRecurrence,
} from './agendaShared';
import { parseExternalDate } from './agendaDateInput';

/** Longest batch accepted in one call. */
export const MAX_AGENDA_OPS = 50;

/**
 * One change.
 *
 * `null` CLEARS an optional field; leaving it out leaves it alone — the
 * distinction `EditEventFields` exists for (an edit that sent `undefined`
 * everywhere could never un-set anything).
 *
 * Dates are ISO 8601 strings or epoch ms, never a `Date`: the value crosses an
 * IPC/WS boundary. No offset = this machine's own local wall clock.
 */
export type AgendaOp =
  | {
      op: 'edit';
      event: string;
      title?: string;
      start?: string | number;
      end?: string | number | null;
      allDay?: boolean;
      location?: string | null;
      description?: string | null;
      recurrence?: EventRecurrence['kind'] | null;
      alarmMinutesBefore?: number | null;
    }
  | { op: 'remove'; event: string };

export type AgendaOpError =
  | 'EVENT_NOT_FOUND'
  | 'BAD_START'
  | 'BAD_RECURRENCE'
  | 'BAD_ALARM'
  | 'TITLE_EMPTY'
  | 'NO_CHANGE'
  | 'BAD_OP';

export interface AgendaOpResult {
  op: string;
  ok: boolean;
  error?: AgendaOpError;
  /** The event's title. Present whenever the id resolved — including on a
   *  refusal, so the agent knows WHICH one it failed on. */
  title?: string;
  /** Epoch ms of the event's start, as it stands after the op (or as it was,
   *  for a removal). Absent when the id resolved to nothing. */
  startAt?: number;
  /**
   * True when that start is a DAY rather than a moment.
   *
   * 🎭 Carried because {@link startAt} alone cannot be rendered honestly: an
   * all-day event starts at local midnight, so a reader that prints a time
   * writes "Sat 13 Sep, 00:00" for something that has no time at all. Absent
   * means "not all-day" only when the id resolved; when it did not, there is
   * no event and none of these three fields are present.
   */
  allDay?: boolean;
}

export interface AgendaOpsOutcome {
  data: AgendaData;
  results: AgendaOpResult[];
  /** Ops past {@link MAX_AGENDA_OPS}, never looked at. */
  truncated: number;
}

function applyOne(
  data: AgendaData,
  raw: AgendaOp,
  now: number,
): { data: AgendaData; result: AgendaOpResult } {
  const kind = raw?.op;
  const at = data.events.findIndex(e => e.id === (raw as { event?: string })?.event);
  const current = at < 0 ? undefined : data.events[at];

  const no = (error: AgendaOpError): { data: AgendaData; result: AgendaOpResult } => ({
    data,
    result: {
      op: String(kind ?? 'unknown'), ok: false, error,
      ...(current
        ? { title: current.title, startAt: current.startAt, ...(current.allDay ? { allDay: true } : {}) }
        : {}),
    },
  });

  if (kind !== 'edit' && kind !== 'remove') return no('BAD_OP');
  if (!current) return no('EVENT_NOT_FOUND');

  if (kind === 'remove') {
    return {
      // An imported appointment deleted here stays deleted here (doc 168 lot 3).
      data: withDismissedSource({ ...data, events: data.events.filter(e => e.id !== current.id) }, current.sourceId),
      result: {
        op: 'remove', ok: true, title: current.title, startAt: current.startAt,
        ...(current.allDay ? { allDay: true } : {}),
      },
    };
  }

  // ── edit ──────────────────────────────────────────────────────────────────
  // Built as a CANDIDATE and handed to `normalizeEvent`, exactly as agendaPlan
  // does for a new one: one judge for "is this an event", so an edited event
  // can never end up in a shape the loader would drop on the next boot.
  let startAt = current.startAt;
  if (raw.start !== undefined) {
    const parsed = parseExternalDate(raw.start);
    if (parsed === null) return no('BAD_START');
    startAt = parsed;
  }

  const title = raw.title === undefined ? current.title : String(raw.title).trim();
  if (!title) return no('TITLE_EMPTY');

  let endAt: number | undefined = current.endAt;
  if (raw.end !== undefined) {
    if (raw.end === null) endAt = undefined;
    else {
      const parsed = parseExternalDate(raw.end);
      // An end nobody can read is not "no end": it is a value the caller meant
      // and we could not honour, and silently dropping it moves the block.
      if (parsed === null) return no('BAD_START');
      endAt = parsed;
    }
  }

  let recurrence: EventRecurrence | undefined = current.recurrence;
  let recurrenceUntil: number | undefined = current.recurrenceUntil;
  // A full rule (doc 168 lot 2) goes when the caller names a simple kind or
  // none: the two spellings must never describe two different series.
  let rrule: string | undefined = current.rrule;
  let exdates: string[] | undefined = current.exdates;
  if (raw.recurrence !== undefined) {
    rrule = undefined;
    if (raw.recurrence === null) exdates = undefined;
  }
  if (raw.recurrence !== undefined) {
    if (raw.recurrence === null) {
      recurrence = undefined;
      // The series end goes with the series (editEvent's rule): an event
      // carrying "no occurrence after 1 June" with no series to bound is a
      // field the reader has to guess about.
      recurrenceUntil = undefined;
    } else {
      const parsed = normalizeRecurrence({ kind: raw.recurrence });
      if (!parsed) return no('BAD_RECURRENCE');
      recurrence = parsed;
    }
  }

  let alarm = current.alarm;
  if (raw.alarmMinutesBefore !== undefined) {
    if (raw.alarmMinutesBefore === null) alarm = undefined;
    else {
      // 🚨 A lead nobody can read is REFUSED, never handed to the normaliser.
      // `normalizeAlarm` answers an unreadable `minutesBefore` by dropping the
      // whole alarm — right for a hand-edited file, wrong here: an edit that
      // sent `"15"` (a model's tool call, quoted) came back `ok: true` with
      // the existing reminder silently deleted.
      const lead = typeof raw.alarmMinutesBefore === 'number' && Number.isFinite(raw.alarmMinutesBefore)
        ? raw.alarmMinutesBefore
        : null;
      if (lead === null) return no('BAD_ALARM');
      // The lead time is the only part of a reminder an edit owns; the ring,
      // the volume and the last-fired key are carried over rather than reset.
      alarm = current.alarm
        ? { ...current.alarm, minutesBefore: lead }
        : { ...defaultAlarm(0), minutesBefore: lead };
    }
  }

  const allDay = raw.allDay === undefined ? current.allDay === true : raw.allDay === true;
  const location = raw.location === undefined
    ? current.location
    : (raw.location === null ? undefined : String(raw.location).trim() || undefined);
  const description = raw.description === undefined
    ? current.description
    : (raw.description === null ? undefined : String(raw.description).trim() || undefined);

  const candidate = {
    id: current.id,
    title,
    startAt,
    createdAt: current.createdAt,
    updatedAt: now,
    ...(endAt !== undefined ? { endAt } : {}),
    ...(allDay ? { allDay: true } : {}),
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(recurrenceUntil !== undefined ? { recurrenceUntil } : {}),
    ...(rrule ? { rrule } : {}),
    ...(exdates ? { exdates } : {}),
    ...(current.seriesId ? { seriesId: current.seriesId } : {}),
    ...(current.syncPending !== undefined ? { syncPending: current.syncPending } : {}),
    ...(current.linkedTaskIds ? { linkedTaskIds: current.linkedTaskIds } : {}),
    ...(alarm ? { alarm } : {}),
    // Carried, not owned by an edit: the colour the person chose, and where an
    // imported appointment came from (a re-sync finds it by `sourceId`).
    ...(current.color ? { color: current.color } : {}),
    ...(current.sourceId ? { sourceId: current.sourceId } : {}),
    ...(current.sourceUrl ? { sourceUrl: current.sourceUrl } : {}),
    ...(current.meetUrl ? { meetUrl: current.meetUrl } : {}),
    ...(current.upstreamMissingAt !== undefined ? { upstreamMissingAt: current.upstreamMissingAt } : {}),
    // Who is in it (doc 154): an edit of the time or the title is not an edit of the people.
    ...(current.attendees ? { attendees: current.attendees } : {}),
  };

  const next = normalizeEvent(candidate);
  // Unreachable in practice — title and startAt are checked above — but a
  // `null` here must never be written as an event, and must never read as a
  // success either.
  if (!next) return no('BAD_START');
  // An edit of what a writable source owns waits to be sent back (doc 168 lot 3).
  if (isWritableSource(next.sourceId) && changesSourceFields(current, next)) next.syncPending = now;

  const events = data.events.slice();
  events[at] = next;
  return {
    data: { ...data, events },
    result: {
      op: 'edit', ok: true, title: next.title, startAt: next.startAt,
      ...(next.allDay ? { allDay: true } : {}),
    },
  };
}

/**
 * Applies a batch and returns the whole next file.
 *
 * Ops are applied in order, each against the state the previous one left; a
 * failing op is reported and the rest still apply, so a caller learns which of
 * six ids was stale instead of a single "failed" it can only re-send whole.
 */
export function applyAgendaOps(
  data: AgendaData,
  ops: readonly AgendaOp[],
  now: number = Date.now(),
): AgendaOpsOutcome {
  const list = Array.isArray(ops) ? ops : [];
  const taken = list.slice(0, MAX_AGENDA_OPS);
  const truncated = Math.max(0, list.length - taken.length);

  let next = data;
  const results: AgendaOpResult[] = [];
  for (const op of taken) {
    const step = applyOne(next, op, now);
    next = step.data;
    results.push(step.result);
  }
  return { data: next, results, truncated };
}

/** How many ops of a batch actually changed something. */
export function appliedCount(results: readonly AgendaOpResult[]): number {
  return results.filter(r => r.ok).length;
}
