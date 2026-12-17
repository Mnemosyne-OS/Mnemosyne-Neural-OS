// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * todoAlarm.test.ts — the arithmetic a reminder is made of.
 *
 * The two rules worth a test each: an app that was closed rings ONCE and not
 * once per missed interval, and a switched-off alarm has no next ring at all
 * (a countdown under an off switch is the panel contradicting itself).
 */
import { describe, it, expect } from 'vitest';
import {
  intervalMs, nextRingAt, msUntilRing, shouldRing, markFired, snooze,
  makeAlarm, rearm, formatDelay, stepSnooze, formatSnooze, SNOOZE_MAX_MINUTES,
  stepPickerColumn, minutesUntil, toDateTimeLocal,
} from './todoAlarm';
import { UNIT_MS, type TaskAlarm } from './todoShared';

const U = { d: 'd', h: 'h', m: 'm', s: 's' };
const T0 = 1_700_000_000_000;

function alarm(patch: Partial<TaskAlarm> = {}): TaskAlarm {
  return { ...makeAlarm(30, 'minute', T0), ...patch };
}

describe('intervalMs', () => {
  it('multiplies the count by its unit', () => {
    expect(intervalMs(alarm({ every: 5, unit: 'minute' }))).toBe(5 * UNIT_MS.minute);
    expect(intervalMs(alarm({ every: 2, unit: 'hour' }))).toBe(2 * UNIT_MS.hour);
    expect(intervalMs(alarm({ every: 1, unit: 'week' }))).toBe(UNIT_MS.week);
  });

  it('never returns zero, whatever the stored count says', () => {
    // A zero interval is a ring on every tick of the engine, forever.
    expect(intervalMs(alarm({ every: 0 }))).toBeGreaterThan(0);
    expect(intervalMs(alarm({ every: -12 }))).toBeGreaterThan(0);
  });
});

describe('nextRingAt', () => {
  it('counts an interval from the anchor when it has never rung', () => {
    expect(nextRingAt(alarm({ anchor: T0, lastFiredAt: null })))
      .toBe(T0 + 30 * UNIT_MS.minute);
  });

  it('counts from the LAST RING once there has been one', () => {
    const later = T0 + 5 * UNIT_MS.hour;
    expect(nextRingAt(alarm({ anchor: T0, lastFiredAt: later })))
      .toBe(later + 30 * UNIT_MS.minute);
  });

  it('is null while the alarm is off — never a time it will not keep', () => {
    expect(nextRingAt(alarm({ enabled: false }))).toBeNull();
    expect(msUntilRing(alarm({ enabled: false }), T0)).toBeNull();
  });

  it('is null when there is no alarm at all', () => {
    expect(nextRingAt(undefined)).toBeNull();
  });

  it('lets a snooze REPLACE the next ring, longer or shorter than the interval', () => {
    // Both directions matter. Taking whichever was later made every snooze
    // shorter than the cadence a silent no-op — which is most of them.
    const later = T0 + 3 * UNIT_MS.hour;
    expect(nextRingAt(alarm({ anchor: T0, snoozedUntil: later }))).toBe(later);
    const sooner = T0 + 5 * UNIT_MS.minute;
    expect(nextRingAt(alarm({ anchor: T0, snoozedUntil: sooner }))).toBe(sooner);
  });

  it('rings once for a snooze whose time passed while the app was away', () => {
    // "Remind me in 15 minutes", then the machine slept for a week. The fifteen
    // minutes ARE up, so one ring is the honest answer — and markFired clears
    // the snooze, so it cannot repeat.
    const a = alarm({ anchor: T0, snoozedUntil: T0 - UNIT_MS.week });
    expect(shouldRing(a, false, T0)).toBe(true);
    expect(shouldRing(markFired(a, T0), false, T0)).toBe(false);
  });
});

describe('shouldRing', () => {
  it('is quiet before the interval is up', () => {
    expect(shouldRing(alarm(), false, T0 + UNIT_MS.minute)).toBe(false);
  });

  it('rings once the interval is up', () => {
    expect(shouldRing(alarm(), false, T0 + 31 * UNIT_MS.minute)).toBe(true);
  });

  it('stays quiet for a completed task', () => {
    expect(shouldRing(alarm(), true, T0 + 10 * UNIT_MS.hour)).toBe(false);
  });

  it('catches up ONCE after a long absence, not once per missed interval', () => {
    // Three days closed on a five-minute reminder: 864 missed intervals. The
    // engine asks "should I ring?" and marks the ring, which resets the base —
    // so exactly one ring comes out of it.
    const a = alarm({ every: 5, unit: 'minute', anchor: T0, lastFiredAt: null });
    const now = T0 + 3 * UNIT_MS.day;
    expect(shouldRing(a, false, now)).toBe(true);
    const after = markFired(a, now);
    expect(shouldRing(after, false, now)).toBe(false);
    expect(nextRingAt(after)).toBe(now + 5 * UNIT_MS.minute);
  });
});

describe('snooze', () => {
  it('pushes the next ring out by the requested minutes', () => {
    const a = snooze(alarm(), 15, T0);
    expect(nextRingAt(a)).toBe(T0 + 15 * UNIT_MS.minute);
  });

  it('falls back to five minutes rather than snoozing by NaN', () => {
    const a = snooze(alarm(), Number.NaN, T0);
    expect(nextRingAt(a)).toBe(T0 + 5 * UNIT_MS.minute);
  });
});

describe('rearm', () => {
  it('restarts the countdown without touching the cadence', () => {
    const a = rearm(alarm({ every: 2, unit: 'hour', lastFiredAt: T0 }), T0 + UNIT_MS.day);
    expect(a.every).toBe(2);
    expect(a.unit).toBe('hour');
    expect(nextRingAt(a)).toBe(T0 + UNIT_MS.day + 2 * UNIT_MS.hour);
  });
});

describe('formatDelay', () => {
  it('rounds DOWN — a countdown must never claim more time than is left', () => {
    expect(formatDelay(59_999, U)).toBe('59s');
  });

  it('shows two units, largest first', () => {
    expect(formatDelay(2 * UNIT_MS.day + 4 * UNIT_MS.hour, U)).toBe('2d 4h');
    expect(formatDelay(UNIT_MS.hour + 5 * UNIT_MS.minute, U)).toBe('1h 05m');
    expect(formatDelay(45 * UNIT_MS.minute + 12_000, U)).toBe('45m 12s');
    expect(formatDelay(9_000, U)).toBe('9s');
  });

  it('floors a negative (overdue) delay at zero instead of printing "-3s"', () => {
    expect(formatDelay(-3000, U)).toBe('0s');
  });
});

describe('stepSnooze', () => {
  it('grows its step with the value: 5 min, then 15, 30, an hour', () => {
    expect(stepSnooze(55, 1)).toBe(60);
    expect(stepSnooze(60, 1)).toBe(75);
    expect(stepSnooze(180, 1)).toBe(210);
    expect(stepSnooze(360, 1)).toBe(420);
  });

  // A notch up then a notch down lands where it started, across every boundary.
  it('is undone by the opposite notch', () => {
    for (const m of [5, 55, 60, 165, 180, 330, 360, 1380]) {
      expect(stepSnooze(stepSnooze(m, 1), -1)).toBe(m);
    }
  });

  it('stops at 5 minutes and at 24 hours', () => {
    expect(stepSnooze(5, -1)).toBe(5);
    expect(stepSnooze(SNOOZE_MAX_MINUTES, 1)).toBe(SNOOZE_MAX_MINUTES);
    expect(SNOOZE_MAX_MINUTES).toBe(1440);
  });

  it('reaches 24 h from the default in a few dozen notches, not hundreds', () => {
    let m = 60;
    let notches = 0;
    while (m < SNOOZE_MAX_MINUTES) { m = stepSnooze(m, 1); notches++; }
    expect(notches).toBeLessThan(40);
  });
});

describe('formatSnooze', () => {
  it('writes minutes, whole hours and hours with minutes', () => {
    expect(formatSnooze(45, U)).toBe('45m');
    expect(formatSnooze(60, U)).toBe('1h');
    expect(formatSnooze(150, U)).toBe('2h30');
    expect(formatSnooze(1440, U)).toBe('24h');
  });
});

describe('snooze picker arithmetic', () => {
  it('hours wrap 0-23 and minutes wrap 0-55 by five', () => {
    expect(stepPickerColumn(23, 'h', 1)).toBe(0);
    expect(stepPickerColumn(0, 'h', -1)).toBe(23);
    expect(stepPickerColumn(55, 'm', 1)).toBe(0);
    expect(stepPickerColumn(0, 'm', -1)).toBe(55);
    expect(stepPickerColumn(10, 'm', 1)).toBe(15);
  });

  it('minutesUntil rounds up and refuses the past', () => {
    expect(minutesUntil(1_000 + 61_000, 1_000)).toBe(2);
    expect(minutesUntil(1_000 + 60_000, 1_000)).toBe(1);
    expect(minutesUntil(1_000, 1_000)).toBeNull();
    expect(minutesUntil(500, 1_000)).toBeNull();
    expect(minutesUntil(Number.NaN, 1_000)).toBeNull();
  });

  it('toDateTimeLocal writes local time, and a datetime-local value parses back to it', () => {
    const at = new Date(2026, 0, 5, 7, 3, 0, 0).getTime();
    expect(toDateTimeLocal(at)).toBe('2026-01-05T07:03');
    expect(new Date(toDateTimeLocal(at)).getTime()).toBe(at);
  });
});
