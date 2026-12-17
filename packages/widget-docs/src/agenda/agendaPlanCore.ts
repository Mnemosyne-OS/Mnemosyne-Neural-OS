// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaPlanCore — the pure arithmetic of "a batch of appointments lands in the
 * calendar".
 *
 * Split out of `agendaPlan` so the MAIN process can import it, for the same
 * reason as `todoPlanCore`: the plan now has two destinations, the store (app
 * open, one writer) and the file itself (app closed, nobody holds a copy).
 * Importing `agendaPlan` into main would have pulled `agendaStore`, and with it
 * React and `window`, into the main bundle.
 *
 * `agendaPlan` re-exports everything here, so no existing caller moved.
 *
 * @module widgets/agenda/agendaPlanCore
 */
import {
  defaultAlarm, newEventId, normalizeEvent, normalizeRecurrence,
  type AgendaAttendee, type AgendaData, type AgendaEvent, type EventRecurrence,
} from './agendaShared';
import { parseExternalDate } from './agendaDateInput';

/** One event of a plan, as an external caller states it — dates as ISO 8601
 *  strings (this machine's local wall clock when no offset is given) or
 *  epoch ms, never a `Date`: the value crosses an IPC/WS boundary. */
export interface PlannedEvent {
  title: string;
  start: string | number;
  end?: string | number;
  allDay?: boolean;
  location?: string;
  description?: string;
  recurrence?: EventRecurrence['kind'];
  alarmMinutesBefore?: number;
  /**
   * Set by the app itself when an appointment was ALSO created at a source
   * (doc 153: « aussi dans Google Agenda »), so the next sync recognises it
   * instead of filing it twice. Never accepted from an external caller
   * (`cleanExternalEvents` does not carry it).
   */
  sourceId?: string;
  sourceUrl?: string;
  meetUrl?: string;
  /**
   * Who is in it (doc 154 lot 1). Read raw by `normalizeEvent`, which is the
   * one judge of an attendee (`normalizeAttendees`).
   */
  attendees?: AgendaAttendee[];
}

export interface AgendaPlan {
  events: PlannedEvent[];
}

export type PlanError = 'EMPTY_PLAN' | 'WRITE_FAILED';

/**
 * What one plan did.
 *
 * `skipped` and `truncated` exist because a count of what LANDED is not a
 * report ([[truncation-must-announce-itself]]): an agent that sent sixty
 * events and reads `added: 50` has to work out on its own that ten were never
 * looked at, and one whose event was refused for a bad date cannot tell that
 * apart from one it never sent. Both numbers are measured here, next to the
 * loop that produces them.
 */
export type PlanOutcome =
  | {
      ok: true; data: AgendaData; added: number; skipped: number; truncated: number;
      /**
       * The appointments that landed, as they were WRITTEN — normalised, not as
       * the caller phrased them.
       *
       * 🚨 So the human can be told WHICH ones. `added: 3` is a number nobody
       * can check against a memory; three titles and three dates can be. The
       * shell's arrival card reads this, and `agendaOps` already reports the
       * same three fields for a change or a removal, for the same reason.
       */
      filed: { title: string; startAt: number; allDay?: boolean }[];
    }
  | { ok: false; error: Exclude<PlanError, 'WRITE_FAILED'>; skipped: number; truncated: number };

/** Longest plan accepted in one call; an agent sending more is sending a document. */
export const MAX_PLAN_EVENTS = 50;

/**
 * Turns one planned event into the shape `normalizeEvent` reads, and lets
 * THAT be the single source of truth for what counts as valid — no second
 * copy of "title required," "endAt must postdate startAt," or the length
 * caps to drift out of sync with the file loader.
 */
function toCandidate(item: PlannedEvent, now: number, index: number): unknown {
  const startAt = parseExternalDate(item.start);
  if (startAt === null) return null;
  // 🚨 A cadence nobody recognises REFUSES the event; it never becomes a
  // one-off. `normalizeEvent` would have dropped just the `recurrence` field
  // and kept the rest, so an agent asking for a weekly standup got one single
  // Monday and the answer `added: 1` — the count agrees with the request, so
  // nothing downstream can tell the cadence was lost. (This file's header
  // already claimed a garbage kind was refused; now it is.)
  if (item.recurrence != null && !normalizeRecurrence({ kind: item.recurrence })) return null;
  // 🚨 Same rule for the lead time. `normalizeAlarm` drops an alarm whose
  // `minutesBefore` it cannot read — right for a hand-edited file, wrong for
  // a request: an agent asking for a reminder and sending `"15"` (quoted, as
  // a tool call can) got the appointment WITHOUT its reminder and `added: 1`.
  // The event is refused whole, and counted in `skipped`, like a bad cadence.
  if (item.alarmMinutesBefore != null
    && !(typeof item.alarmMinutesBefore === 'number' && Number.isFinite(item.alarmMinutesBefore))) return null;
  const endAt = parseExternalDate(item.end ?? null);
  return {
    id: newEventId(),
    title: item.title,
    startAt,
    createdAt: now + index,
    updatedAt: now + index,
    ...(endAt !== null ? { endAt } : {}),
    ...(item.allDay ? { allDay: true } : {}),
    ...(item.location ? { location: item.location } : {}),
    ...(item.description ? { description: item.description } : {}),
    ...(item.recurrence ? { recurrence: { kind: item.recurrence, weekdays: [] } } : {}),
    ...(item.sourceId ? { sourceId: item.sourceId } : {}),
    ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
    ...(item.meetUrl ? { meetUrl: item.meetUrl } : {}),
    ...(Array.isArray(item.attendees) ? { attendees: item.attendees } : {}),
    // The lead time rides in RAW so `normalizeAlarm` is the one that judges
    // it. `defaultAlarm(<not a number>)` clamps to 0 instead, i.e. invents a
    // reminder that fires at the appointment out of a value nobody could
    // read — the exact thing agendaShared's header forbids.
    ...(item.alarmMinutesBefore != null
      ? { alarm: { ...defaultAlarm(0), minutesBefore: item.alarmMinutesBefore } }
      : {}),
  };
}

/**
 * The whole next file, or a refusal. Pure: the store decides whether it is
 * written, and the tests assert the shape without a disk.
 */
export function applyAgendaPlan(
  data: AgendaData,
  plan: AgendaPlan,
  now: number = Date.now(),
): PlanOutcome {
  const considered = plan.events.slice(0, MAX_PLAN_EVENTS);
  const truncated = Math.max(0, plan.events.length - considered.length);
  const fresh: AgendaEvent[] = [];
  for (const item of considered) {
    const normalized = normalizeEvent(toCandidate(item, now, fresh.length));
    if (normalized) fresh.push(normalized);
  }
  const skipped = considered.length - fresh.length;
  if (fresh.length === 0) return { ok: false, error: 'EMPTY_PLAN', skipped, truncated };
  return {
    ok: true,
    data: { ...data, events: [...data.events, ...fresh] },
    added: fresh.length,
    skipped,
    truncated,
    // Read off the NORMALISED events, never off `plan.events`: a refused one is
    // not in `fresh`, so it cannot be announced as filed, and the date is the
    // one that was written rather than the string the caller sent.
    filed: fresh.map(e => ({
      title: e.title,
      startAt: e.startAt,
      ...(e.allDay ? { allDay: true } : {}),
    })),
  };
}

