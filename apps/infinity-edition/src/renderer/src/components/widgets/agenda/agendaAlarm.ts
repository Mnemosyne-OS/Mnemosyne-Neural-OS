// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaAlarm — when an appointment's reminder is due, as one pure question.
 *
 * A reminder on an appointment is a ONE-SHOT per occurrence: it rings once,
 * `minutesBefore` before the occurrence starts. That is a different shape
 * from the Todo's repeating interval (todoAlarm.ts), and the two rules doc 96
 * drew from the field travel here in their agenda form (sweep A1):
 *
 *   🚨 NO CATCH-UP. `lastFiredKey` names the OCCURRENCE that rang. A daily
 *      stand-up whose app was closed for three days rings once, for the
 *      occurrence coming up next — never three times for the ones it missed.
 *      The engine remembers the occurrence, never the instant, and asks
 *      "what is the next occurrence from here" rather than replaying time.
 *
 *   🚨 A SNOOZE REPLACES THE NEXT RING. "Later, 5 minutes" means the same
 *      occurrence rings again in five minutes — even when five minutes is
 *      shorter than whatever else the schedule would have said. Taking the
 *      later of the two made most snoozes silent no-ops on the Todo side, and
 *      it was the test that caught it, not the screen.
 *
 * One number is CHOSEN here, and named as such: {@link LATE_GRACE_MS}. An
 * appointment whose reminder moment passed while the app was closed (or the
 * laptop asleep) still rings if it STARTED less than that long ago — "your
 * 14:00 is starting" at 14:03 is a reminder; at 16:00 it is history, and the
 * next occurrence is armed instead. Without a grace, "at the time" (a lead of
 * zero) could never ring at all: the engine ticks once a second and the
 * occurrence has to be at or after the instant asked for.
 *
 * @module widgets/agenda/agendaAlarm
 */
import { dayKeyEnd, dayKeyStart, type AgendaAlarm, type AgendaEvent } from './agendaShared';
import { nextOccurrence, occurrencesInRange } from './agendaRecurrence';

/** How long after an occurrence STARTS its reminder may still ring. ⚖️ Chosen, not measured. */
export const LATE_GRACE_MS = 10 * 60_000;

/** Snooze choices offered on the rail — the Todo's, so the two rails read alike. */
export { SNOOZE_MINUTES } from '../todo/todoAlarm';

export interface AgendaRing {
  /** Epoch ms the ring is due. */
  at: number;
  /** The occurrence it is for (`${eventId}:${dayKey}`), what `lastFiredKey` will hold. */
  key: string;
  /** Epoch ms the occurrence starts — what the card counts down to. */
  start: number;
}

/**
 * The occurrence a snooze was taken on, found again from its key — or null
 * when the event no longer has an occurrence on that day (it was moved, or
 * its series edited), in which case the snooze is stale and the schedule
 * speaks instead.
 */
function snoozedOccurrence(event: AgendaEvent, key: string): { key: string; start: number } | null {
  const prefix = `${event.id}:`;
  if (!key.startsWith(prefix)) return null;
  const day = key.slice(prefix.length);
  const from = dayKeyStart(day);
  const to = dayKeyEnd(day);
  if (from === null || to === null) return null;
  const occ = occurrencesInRange(event, from, to, 1)[0];
  return occ ? { key: occ.key, start: occ.start } : null;
}

/**
 * The next ring an event's reminder owes, or null when there is none.
 *
 *   null                      when there is no reminder or it is off;
 *   snoozedUntil              when a snooze is pending, for the occurrence it was taken on;
 *   null                      when the next occurrence already rang (lastFiredKey);
 *   start − minutesBefore     otherwise.
 *
 * "Next occurrence" is read from `now − LATE_GRACE_MS`, so an occurrence that
 * started within the grace still counts as the next one (see the header).
 *
 * 🚨 THE SNOOZE IS ASKED BEFORE THE SCHEDULE, never through it. This used to
 * look the snooze up on whatever occurrence the schedule called "next" — and
 * the schedule forgets an occurrence LATE_GRACE_MS after it starts. So "later,
 * 15 minutes" on a reminder set at the time (lead 0) was honoured only while
 * those fifteen minutes fitted inside the ten-minute grace, i.e. never: a
 * one-off had no next occurrence any more and returned null, a daily event
 * returned tomorrow's key, and either way the snooze neither rang nor was
 * cleared. Every snooze longer than lead + grace was a silent no-op — the
 * Todo's twin (`todoAlarm.nextRingAt`) returns `snoozedUntil` first, and now
 * so does this. The occurrence's start is recovered from the snoozed key.
 */
export function nextAgendaRing(event: AgendaEvent, now: number): AgendaRing | null {
  const alarm = event.alarm;
  if (!alarm || !alarm.enabled) return null;
  if (alarm.snoozedUntil !== null && alarm.snoozedKey !== null) {
    const snoozed = snoozedOccurrence(event, alarm.snoozedKey);
    if (snoozed) return { at: alarm.snoozedUntil, key: snoozed.key, start: snoozed.start };
  }
  const occ = nextOccurrence(event, now - LATE_GRACE_MS);
  if (!occ) return null;
  if (alarm.lastFiredKey === occ.key) return null;
  return { at: occ.start - alarm.minutesBefore * 60_000, key: occ.key, start: occ.start };
}

/** Milliseconds until the next ring, or null when none is armed (a readout shows a dash). */
export function msUntilAgendaRing(event: AgendaEvent, now: number): number | null {
  const ring = nextAgendaRing(event, now);
  return ring ? Math.max(0, ring.at - now) : null;
}

/**
 * The record that a ring STARTED for `key` — written the moment it starts,
 * never when it is answered (doc 96 §3). Clears any snooze: the snooze was
 * the promise to ring again, and this is that ring.
 */
export function firedAgendaAlarm(alarm: AgendaAlarm, key: string): AgendaAlarm {
  return { ...alarm, lastFiredKey: key, snoozedUntil: null, snoozedKey: null };
}

/**
 * "Later" — the same occurrence rings again in `minutes`, and that REPLACES
 * whatever the schedule said. Recorded against the occurrence so a snooze
 * taken on Tuesday's stand-up cannot ring for Wednesday's.
 */
export function snoozeAgendaAlarm(alarm: AgendaAlarm, key: string, minutes: number, now: number): AgendaAlarm {
  const m = Number.isFinite(minutes) && minutes > 0 ? minutes : 5;
  return { ...alarm, lastFiredKey: key, snoozedUntil: now + m * 60_000, snoozedKey: key };
}
