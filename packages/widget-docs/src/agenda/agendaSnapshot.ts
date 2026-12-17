// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaSnapshot — the calendar as an AGENT is allowed to read it back.
 *
 * `agendaOps` refuses to match an appointment by title or by date, so it only
 * works if the caller has somewhere to get the ids. This is that place.
 *
 * ## It lists EVENTS, not occurrences
 *
 * A weekly standup is ONE event in the file and one row here, with the date of
 * its next occurrence beside it. Listing it fifty-two times would be honest
 * about the calendar and useless for the door it feeds: removing "the standup"
 * removes the series, because the file's model has four cadences and no
 * exceptions (agendaShared) — there is no "just this Tuesday" to name.
 *
 * So `repeats` says the cadence out loud, and `nextAt` says when it next
 * happens. An agent about to remove one can then say "the weekly standup, next
 * on Monday" instead of a bare id, which is the sentence a human can check.
 *
 * 🎭 `nextAt` is ABSENT when there is none — a one-off in the past, a series
 * that has ended. Never today's date, never the original start dressed up as a
 * future: both would read as an appointment that is still coming.
 *
 * Pure, so main can serve it with the app closed.
 *
 * @module widgets/agenda/agendaSnapshot
 */
import { nextOccurrence } from './agendaRecurrence';
import type { AgendaData, AgendaEvent, RecurrenceKind } from './agendaShared';

/** How many events one read hands back. */
export const MAX_SNAPSHOT_EVENTS = 200;

export interface AgendaEventView {
  id: string;
  title: string;
  /** Epoch ms of the first (or only) occurrence — the event's own start. */
  startAt: number;
  endAt?: number;
  allDay?: true;
  location?: string;
  description?: string;
  /** The cadence, when it repeats with one of the four simple ones. */
  repeats?: RecurrenceKind;
  /**
   * The RFC 5545 rule, when the series is one the simple cadences cannot say
   * (every 2 weeks, the 4th Thursday…, doc 168 lot 2). A series has `repeats`
   * OR `repeatsRule`; neither = one-off.
   */
  repeatsRule?: string;
  /** Epoch ms after which the series stops. Absent = no end. */
  repeatsUntil?: number;
  /** Epoch ms of the next occurrence at or after `now`. Absent = none left. */
  nextAt?: number;
  /** Minutes before the start a reminder fires. Absent = no reminder. */
  alarmMinutesBefore?: number;
}

export interface AgendaSnapshotView {
  events: AgendaEventView[];
  /** Events that MATCHED the window, before the cap. */
  total: number;
  /** Matching events past the cap, not returned. 0 is measured. */
  truncated: number;
  /** Events in the file that fell OUTSIDE the window. Told, not hidden: a
   *  caller reading 3 events from a calendar of 40 must be able to see that
   *  the window, and not the calendar, is what is small. */
  outsideWindow: number;
}

export interface AgendaSnapshotOptions {
  /** Epoch ms. Only events with an occurrence at or after this. Default: now. */
  from?: number;
  /** Epoch ms. Only events with an occurrence at or before this. Absent = no
   *  upper bound, which for a repeating event means "it counts". */
  to?: number;
  /**
   * Include events whose every occurrence is in the PAST. Default false.
   *
   * It does not widen `to`: an event that still happens, later than the bound
   * asked for, stays outside the window and is counted there.
   */
  includePast?: boolean;
  limit?: number;
}

/**
 * Where an event stands against the window. THREE answers, not two.
 *
 * 🚨 "It has no occurrence left" and "its next occurrence is past the date you
 * asked about" are different facts, and folding them into one `null` produced a
 * lie: with `includePast`, an event happening next month came back with NO
 * `nextAt`, which the reader renders as "no occurrence left". A fabricated
 * absence about an appointment that is still coming - the worst shape this file
 * can take, because a caller acts on it by removing something.
 */
type Standing =
  | { kind: 'in'; at: number }
  /** It happens, but after the window the caller asked about. */
  | { kind: 'beyond' }
  /** Nothing left at all: a one-off in the past, a series that has ended. */
  | { kind: 'none' };

function standingOf(event: AgendaEvent, from: number, to: number | null): Standing {
  const next = nextOccurrence(event, from);
  if (!next) return { kind: 'none' };
  if (to !== null && next.start > to) return { kind: 'beyond' };
  return { kind: 'in', at: next.start };
}

function view(event: AgendaEvent, nextAt: number | null): AgendaEventView {
  return {
    id: event.id,
    title: event.title,
    startAt: event.startAt,
    ...(event.endAt !== undefined ? { endAt: event.endAt } : {}),
    ...(event.allDay ? { allDay: true as const } : {}),
    ...(event.location ? { location: event.location } : {}),
    ...(event.description ? { description: event.description } : {}),
    ...(event.recurrence ? { repeats: event.recurrence.kind } : {}),
    ...(event.rrule ? { repeatsRule: event.rrule } : {}),
    ...(event.recurrenceUntil !== undefined ? { repeatsUntil: event.recurrenceUntil } : {}),
    ...(nextAt !== null ? { nextAt } : {}),
    ...(event.alarm ? { alarmMinutesBefore: event.alarm.minutesBefore } : {}),
  };
}

/**
 * Reads the file into the view, soonest first.
 *
 * Events with no occurrence left sort by their own start, after the ones that
 * still happen — they are only there at all when `includePast` asked for them.
 */
export function agendaSnapshot(
  data: AgendaData,
  now: number = Date.now(),
  opts: AgendaSnapshotOptions = {},
): AgendaSnapshotView {
  const from = Number.isFinite(opts.from) ? (opts.from as number) : now;
  const to = Number.isFinite(opts.to) ? (opts.to as number) : null;
  const cap = Math.max(1, Math.min(MAX_SNAPSHOT_EVENTS, opts.limit ?? MAX_SNAPSHOT_EVENTS));

  const matched: Array<{ v: AgendaEventView; sort: number }> = [];
  let outsideWindow = 0;

  for (const event of data.events) {
    const standing = standingOf(event, from, to);
    if (standing.kind === 'in') {
      matched.push({ v: view(event, standing.at), sort: standing.at });
      continue;
    }
    // 🚨 `includePast` is about the PAST, and only that. An event beyond the
    // upper bound stays outside the window whatever it says: the caller drew
    // that bound, and quietly widening it answers a question nobody asked.
    if (standing.kind === 'beyond' || opts.includePast !== true) {
      outsideWindow += 1;
      continue;
    }
    matched.push({ v: view(event, null), sort: Number.MAX_SAFE_INTEGER });
  }

  matched.sort((a, b) => (a.sort - b.sort) || (a.v.startAt - b.v.startAt));
  const events = matched.slice(0, cap).map(m => m.v);

  return {
    events,
    total: matched.length,
    truncated: Math.max(0, matched.length - events.length),
    outsideWindow,
  };
}
