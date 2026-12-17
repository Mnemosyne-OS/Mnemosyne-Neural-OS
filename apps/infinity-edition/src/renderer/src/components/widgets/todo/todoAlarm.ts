// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoAlarm — when a task's reminder rings, and how long until it does.
 *
 * Pure arithmetic over {@link TaskAlarm}, deliberately with no clock of its own:
 * every function takes `now`. That is what makes the engine testable, and it is
 * also what keeps the countdown on a card and the decision to ring from ever
 * disagreeing — both read the same tick.
 *
 * 🚨 THE CATCH-UP RULE. The next ring counts from the LAST RING, not from the
 * anchor. An app closed overnight with a five-minute reminder therefore rings
 * once when it comes back, not the two hundred and eighty-eight times the
 * schedule "owes". A reminder is a nudge, not a debt collector.
 *
 * 🚨 A DISABLED ALARM HAS NO NEXT RING — `nextRingAt` returns null, and the UI
 * renders a dash. It does not return "now + interval": a number on screen under
 * a switch that is off is the interface contradicting itself.
 */
import {
  UNIT_MS, clampEvery, defaultTone,
  type TaskAlarm, type AlarmUnit, type RingTone,
} from './todoShared';

/** The intervals the editor offers in one press. Anything else is typed in. */
export const ALARM_PRESETS: Array<{ every: number; unit: AlarmUnit }> = [
  { every: 5, unit: 'minute' },
  { every: 10, unit: 'minute' },
  { every: 15, unit: 'minute' },
  { every: 30, unit: 'minute' },
  { every: 1, unit: 'hour' },
  { every: 2, unit: 'hour' },
  { every: 4, unit: 'hour' },
  { every: 8, unit: 'hour' },
  { every: 1, unit: 'day' },
  { every: 1, unit: 'week' },
];

/** Snooze lengths offered on a ringing card in one press, in minutes. The
 *  wheel chip next to them reaches anything up to {@link SNOOZE_MAX_MINUTES}. */
export const SNOOZE_MINUTES = [5, 15];

/** Where the snooze wheel starts, and its two ends. */
export const SNOOZE_WHEEL_DEFAULT = 60;
export const SNOOZE_MIN_MINUTES = 5;
export const SNOOZE_MAX_MINUTES = 24 * 60;

/**
 * One notch of the snooze wheel, up (`dir` > 0) or down. The step grows with
 * the value — 5 min under an hour, 15 under three, 30 under six, an hour above —
 * so 24 h is about forty notches away and not three hundred.
 *
 * Steps are taken from the value BELOW the move when going down, so a notch up
 * then a notch down always lands where it started (1h → 1h15 → 1h, never 55m).
 */
export function stepSnooze(minutes: number, dir: number): number {
  const stepAt = (m: number) => (m < 60 ? 5 : m < 180 ? 15 : m < 360 ? 30 : 60);
  const cur = Math.min(SNOOZE_MAX_MINUTES, Math.max(SNOOZE_MIN_MINUTES, Math.round(minutes)));
  const next = dir > 0 ? cur + stepAt(cur) : cur - stepAt(cur - 1);
  return Math.min(SNOOZE_MAX_MINUTES, Math.max(SNOOZE_MIN_MINUTES, next));
}

/** A snooze length as the chip shows it: `45m`, `1h`, `2h30`, `24h`. */
export function formatSnooze(minutes: number, u: { h: string; m: string }): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}${u.m}`;
  return m === 0 ? `${h}${u.h}` : `${h}${u.h}${String(m).padStart(2, '0')}`;
}

/**
 * One column of the snooze picker turned by `dir`: hours wrap 0–23, minutes
 * wrap 0–55 by five. Wrapping, not clamping, so one notch below 0 is the top
 * of the column, the way a clock face turns.
 */
export function stepPickerColumn(value: number, column: 'h' | 'm', dir: number): number {
  const [size, step] = column === 'h' ? [24, 1] : [60, 5];
  const next = Math.round(value) + (dir > 0 ? step : -step);
  return ((next % size) + size) % size;
}

/**
 * Minutes from `now` to `target`, rounded UP so a snooze set for 18:00 never
 * rings at 17:59. Null when the target is not in the future: a date already
 * passed has no snooze length, and the picker refuses it rather than ringing now.
 */
export function minutesUntil(target: number, now: number): number | null {
  if (!Number.isFinite(target) || target <= now) return null;
  return Math.ceil((target - now) / UNIT_MS.minute);
}

/** An epoch ms as the value an `<input type="datetime-local">` holds, in local time. */
export function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Milliseconds between two rings. Always > 0 — see clampEvery. */
export function intervalMs(alarm: TaskAlarm): number {
  return clampEvery(alarm.every) * UNIT_MS[alarm.unit];
}

/**
 * Epoch ms of the next ring, or null when there will not be one.
 *
 * 🚨 A SNOOZE REPLACES THE NEXT RING — it does not merely nudge it. "Remind me
 * in 15 minutes" on a half-hourly reminder has to mean fifteen minutes; taking
 * whichever is LATER made every snooze shorter than the interval a no-op, which
 * is most of them (field: the test below caught it before the widget did).
 *
 * It is cleared the moment the ring is delivered (see {@link markFired}), so
 * the only way to hold a snooze whose time has passed is to have been away —
 * and then ringing once, now, is exactly right: the fifteen minutes are up.
 */
export function nextRingAt(alarm: TaskAlarm | undefined): number | null {
  if (!alarm || !alarm.enabled) return null;
  if (alarm.snoozedUntil !== null) return alarm.snoozedUntil;
  return (alarm.lastFiredAt ?? alarm.anchor) + intervalMs(alarm);
}

/** Milliseconds until the next ring; negative when it is overdue, null when
 *  there is no next ring at all. */
export function msUntilRing(alarm: TaskAlarm | undefined, now: number): number | null {
  const at = nextRingAt(alarm);
  return at === null ? null : at - now;
}

/**
 * Should this alarm ring right now?
 *
 * `completed` is a parameter and not a lookup: a task that is done is silent,
 * and that decision belongs next to the schedule so no caller can forget it.
 */
export function shouldRing(alarm: TaskAlarm | undefined, completed: boolean, now: number): boolean {
  if (completed) return false;
  const at = nextRingAt(alarm);
  return at !== null && now >= at;
}

/** Marks a ring as delivered: the schedule restarts from here, and any snooze
 *  that led to it is spent. */
export function markFired(alarm: TaskAlarm, now: number): TaskAlarm {
  return { ...alarm, lastFiredAt: now, snoozedUntil: null };
}

/**
 * Sets the next ring `minutes` from now, leaving the cadence alone.
 *
 * `lastFiredAt` moves too: it records that THIS ring was answered, so once the
 * snooze is spent the interval counts from the moment the person dealt with it
 * rather than from a ring they already handled.
 */
export function snooze(alarm: TaskAlarm, minutes: number, now: number): TaskAlarm {
  const safe = Number.isFinite(minutes) && minutes > 0 ? minutes : 5;
  return { ...alarm, snoozedUntil: now + safe * UNIT_MS.minute, lastFiredAt: now };
}

/**
 * A fresh alarm on the given cadence, counting from now.
 *
 * `tone` is what this reminder will SOUND like. It is passed in rather than
 * hardcoded so the editor can hand over the last sound the person picked — a
 * volume chosen once should not have to be chosen again on every new task.
 */
export function makeAlarm(every: number, unit: AlarmUnit, now: number, tone?: RingTone): TaskAlarm {
  return {
    every: clampEvery(every),
    unit,
    anchor: now,
    lastFiredAt: null,
    snoozedUntil: null,
    enabled: true,
    sound: true,
    ...(tone ?? defaultTone()),
  };
}

/**
 * Restarts the countdown without changing the cadence — what "I have seen it,
 * ring me again in an interval" means, and what the editor does after a change
 * so a switched cadence does not fire the instant it is saved.
 */
export function rearm(alarm: TaskAlarm, now: number): TaskAlarm {
  return { ...alarm, anchor: now, lastFiredAt: null, snoozedUntil: null };
}

/**
 * A duration as a two-part, unit-tagged string: `2d 4h`, `1h 05m`, `45m 12s`,
 * `9s`. The units are passed in by the caller so the string is localised.
 *
 * Rounds DOWN — a countdown that says "1m" with 3 seconds left has already lied
 * once by the time it reaches zero.
 */
export function formatDelay(
  ms: number,
  u: { d: string; h: string; m: string; s: string },
): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}${u.d} ${hours}${u.h}`;
  if (hours > 0) return `${hours}${u.h} ${String(minutes).padStart(2, '0')}${u.m}`;
  if (minutes > 0) return `${minutes}${u.m} ${String(seconds).padStart(2, '0')}${u.s}`;
  return `${seconds}${u.s}`;
}

/**
 * How often the chime repeats while a ring is still unacknowledged, and how many
 * times it does so before going quiet.
 *
 * ⚖️ The visual alert never stops — a ringing task stays on screen until the
 * human acts on it. The SOUND stops, because a chime that cannot be silenced
 * without giving in is not an alert, it is a hostage situation.
 */
export const RING_REPEAT_MS = 20_000;
export const RING_REPEAT_MAX = 5;
