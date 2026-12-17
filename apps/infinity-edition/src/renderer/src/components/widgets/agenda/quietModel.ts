// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * quietModel — when the app keeps quiet (doc 154 lot 4): an appointment is
 * under way.
 *
 * Pure: the canvas engine (`useQuietMode`) feeds it the agenda and the clock.
 *
 * Which appointments count is the person's choice (dailyPrefs `quietMode`):
 *  - `people` (default): the ones the meeting card would prepare — somebody
 *    besides the owner, or a video link (`preparable`, doc 154 lot 1);
 *  - `all`: every appointment with a time;
 *  - `off`: none.
 * ⚖️ Never a whole-day one: « Salon » all day is not a reason to mute a day.
 *    An appointment LONGER than a day (a three-day fair with a guest) is one
 *    too: `spanMayQuiet`, the rule main applies to the same window.
 * ⚖️ Not one the owner declined: the meeting happens without them.
 * ⚖️ Not one EVERY other participant declined, in either mode: there is
 *    nobody to meet.
 * The window never runs more than a day ahead (`MAX_QUIET_MS`), even through
 * a chain of back-to-back appointments.
 * An appointment with no end is taken to last an hour (as the meeting card).
 *
 * The quiet runs until the END of what is under way, and on through
 * appointments that start before that end (back-to-back meetings are one
 * quiet stretch, not a chime in the gap).
 *
 * @module widgets/agenda/quietModel
 */
import { occurrencesInRange } from './agendaRecurrence';
import { otherAttendees, type AgendaEvent } from './agendaShared';
import { preparable, PREP_DEFAULT_SPAN_MS } from './meetingPrep';
import { MAX_QUIET_MS, spanMayQuiet } from '../../../../../shared/notify/quietHours';
import type { QuietMode } from './dailyPrefs';

const DAY_MS = 24 * 60 * 60_000;
/** Back-to-back appointments followed this many times at most. */
const MAX_CHAIN = 24;

/** Whether this appointment makes the app keep quiet under `mode`. */
export function quietCounts(event: AgendaEvent, mode: QuietMode): boolean {
  if (mode === 'off' || event.allDay) return false;
  if ((event.attendees ?? []).some((a) => a.self && a.response === 'declined')) return false;
  const others = otherAttendees(event);
  if (others.length > 0 && others.every((a) => a.response === 'declined')) return false;
  return mode === 'all' || preparable(event);
}

/** What keeps the app quiet now: until when, and the appointment under way. */
export interface QuietWindow {
  until: number;
  title: string;
}

/**
 * The quiet window at `now`, or null when nothing counting is under way.
 * Pure: the same agenda and clock give the same answer.
 */
export function quietWindow(events: readonly AgendaEvent[], now: number, mode: QuietMode): QuietWindow | null {
  if (mode === 'off') return null;
  const spans: Array<{ start: number; end: number; title: string }> = [];
  for (const event of events) {
    if (!quietCounts(event, mode)) continue;
    for (const occ of occurrencesInRange(event, now - DAY_MS, now + DAY_MS, 8)) {
      const end = occ.end ?? occ.start + PREP_DEFAULT_SPAN_MS;
      if (spanMayQuiet(occ.start, end)) spans.push({ start: occ.start, end, title: event.title });
    }
  }
  const current = spans.filter((s) => s.start <= now && now < s.end).sort((a, b) => a.start - b.start);
  if (current.length === 0) return null;
  let until = Math.max(...current.map((s) => s.end));
  for (let i = 0; i < MAX_CHAIN; i++) {
    const next = spans.filter((s) => s.start <= until && s.end > until);
    if (next.length === 0) break;
    until = Math.max(...next.map((s) => s.end));
  }
  until = Math.min(until, now + MAX_QUIET_MS);
  const first = current[0];
  return first ? { until, title: first.title } : null;
}
