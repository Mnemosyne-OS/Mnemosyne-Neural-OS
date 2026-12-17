// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoShared.test.ts — the readers that stand between a hand-edited file and
 * the app.
 *
 * The thesis under every case: a value we cannot trust becomes ABSENT, never a
 * plausible number. `every: 0` would be an alarm on every frame, `x: NaN` a card
 * painted nowhere, and a streak read straight out of the file would still claim
 * six a month after the last task was finished.
 */
import { describe, it, expect } from 'vitest';
import {
  normalizeAlarm, normalizePin, normalizeTask, normalizeTodoData, normalizeStats,
  recordCompletion, currentStreak, dayKey, daysBetween, emptyStats,
  clampEvery, clampScale, normalizeRotation, allTasks, UNIT_MS,
} from './todoShared';

const NOW = Date.parse('2026-08-30T12:00:00');

describe('normalizeAlarm', () => {
  it('reads a well-formed record', () => {
    const a = normalizeAlarm(
      { every: 15, unit: 'minute', anchor: 10, lastFiredAt: 20, snoozedUntil: null, enabled: true, sound: false },
      NOW,
    );
    expect(a).toEqual({
      every: 15, unit: 'minute', anchor: 10, lastFiredAt: 20,
      snoozedUntil: null, enabled: true, sound: false,
      // Written before the sound had settings: repaired to the default one.
      ring: 'chime', volume: 0.7, ringSeconds: 4,
    });
  });

  it('🚨 an alarm from an older build keeps ringing — the sound fields FALL BACK', () => {
    // ⚖️ The opposite of `every`/`unit`, which refuse. A record with no readable
    // cadence describes no alarm; a record with no readable volume still
    // describes a real reminder, and reading the missing field as 0 would
    // silence something the person set without ever telling them.
    const a = normalizeAlarm({ every: 5, unit: 'minute' }, NOW);
    expect(a?.ring).toBe('chime');
    expect(a?.volume).toBe(0.7);
    expect(a?.ringSeconds).toBe(4);
  });

  it('repairs a sound nobody can play, and clamps the rest', () => {
    const a = normalizeAlarm(
      { every: 5, unit: 'minute', ring: 'foghorn', volume: 12, ringSeconds: 9999 },
      NOW,
    );
    expect(a?.ring).toBe('chime');
    expect(a?.volume).toBe(1);
    expect(a?.ringSeconds).toBe(60);
  });

  it('keeps a volume of 0 — chosen silence is not a corrupted field', () => {
    expect(normalizeAlarm({ every: 5, unit: 'minute', volume: 0 }, NOW)?.volume).toBe(0);
  });

  it('is NO ALARM when the unit is unknown', () => {
    expect(normalizeAlarm({ every: 5, unit: 'fortnight' }, NOW)).toBeNull();
  });

  it('is NO ALARM when the interval is not a number', () => {
    // The alternative — defaulting to 1 — hands the user a ringing timer they
    // never set.
    expect(normalizeAlarm({ every: 'soon', unit: 'hour' }, NOW)).toBeNull();
    expect(normalizeAlarm({ unit: 'hour' }, NOW)).toBeNull();
  });

  it('clamps an out-of-range interval instead of dropping the alarm', () => {
    expect(normalizeAlarm({ every: 0, unit: 'minute' }, NOW)?.every).toBe(1);
    expect(normalizeAlarm({ every: 1e9, unit: 'minute' }, NOW)?.every).toBe(999);
  });

  it('defaults a missing anchor to now, so the first ring is one interval away', () => {
    expect(normalizeAlarm({ every: 5, unit: 'minute' }, NOW)?.anchor).toBe(NOW);
  });

  it('treats a missing enabled/sound as ON — an alarm written by an older build', () => {
    const a = normalizeAlarm({ every: 5, unit: 'minute' }, NOW);
    expect(a?.enabled).toBe(true);
    expect(a?.sound).toBe(true);
  });
});

describe('normalizePin', () => {
  it('reads a well-formed pin', () => {
    expect(normalizePin({ x: 10, y: 20, scale: 2, rot: 45, locked: true }))
      .toEqual({ x: 10, y: 20, scale: 2, rot: 45, locked: true });
  });

  it('is NO PIN without a usable position', () => {
    // A card at NaN is painted nowhere and cannot be dragged back.
    expect(normalizePin({ x: Number.NaN, y: 3 })).toBeNull();
    expect(normalizePin({ y: 3 })).toBeNull();
    expect(normalizePin(null)).toBeNull();
  });

  it('repairs the drawing fields rather than dropping the pin', () => {
    const p = normalizePin({ x: 0, y: 0, scale: 'big', rot: Number.NaN });
    expect(p?.scale).toBe(1);
    expect(p?.rot).toBe(0);
    expect(p?.locked).toBe(false);
  });
});

describe('clamps', () => {
  it('clampEvery keeps the interval inside what it can keep', () => {
    expect(clampEvery(0)).toBe(1);
    expect(clampEvery(1e6)).toBe(999);
    expect(clampEvery(7.6)).toBe(8);
    expect(clampEvery('x')).toBe(1);
  });

  it('clampScale bounds the card size', () => {
    expect(clampScale(0.01)).toBe(0.5);
    expect(clampScale(99)).toBe(4);
    expect(clampScale(undefined)).toBe(1);
  });

  it('normalizeRotation folds any angle into [0, 360)', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(Number.NaN)).toBe(0);
  });
});

describe('normalizeTask', () => {
  it('drops a task with no id or no text', () => {
    expect(normalizeTask({ text: 'hi' }, NOW)).toBeNull();
    expect(normalizeTask({ id: 'a' }, NOW)).toBeNull();
  });

  it('keeps a plain task written before pins and alarms existed', () => {
    const task = normalizeTask({ id: 'a', text: 'ship it', completed: false }, NOW);
    expect(task).toEqual({ id: 'a', text: 'ship it', completed: false });
    expect(task).not.toHaveProperty('pin');
    expect(task).not.toHaveProperty('alarm');
  });

  it('drops a broken alarm from an otherwise fine task', () => {
    const task = normalizeTask({ id: 'a', text: 'x', alarm: { every: 5 } }, NOW);
    expect(task).not.toBeNull();
    expect(task).not.toHaveProperty('alarm');
  });
});

describe('normalizeTodoData', () => {
  it('is null for something that is not a todo file — the caller then leaves it alone', () => {
    expect(normalizeTodoData({ hello: 'world' }, NOW)).toBeNull();
    expect(normalizeTodoData([1, 2, 3], NOW)).toBeNull();
    expect(normalizeTodoData('x', NOW)).toBeNull();
  });

  it('reads the three lists and drops the unreadable rows', () => {
    const data = normalizeTodoData(
      { wip: [{ id: 'a', text: 'A' }, { nope: true }], perso: [], other: [] },
      NOW,
    );
    expect(data?.wip).toHaveLength(1);
    expect(data?.stats).toEqual(emptyStats());
  });
});

describe('stats', () => {
  it('normalizeStats floors a corrupted tally at zero rather than showing NaN', () => {
    expect(normalizeStats({ completed: 'many', streak: -4, best: null }))
      .toEqual({ completed: 0, streak: 0, best: 0, lastDoneDay: null });
  });

  it('recordCompletion starts a streak at one', () => {
    const s = recordCompletion(emptyStats(), NOW);
    expect(s).toEqual({ completed: 1, streak: 1, best: 1, lastDoneDay: dayKey(NOW) });
  });

  it('counts a second task the same day without growing the streak', () => {
    const s = recordCompletion(recordCompletion(emptyStats(), NOW), NOW + 3600_000);
    expect(s.completed).toBe(2);
    expect(s.streak).toBe(1);
  });

  it('continues the streak across exactly one day', () => {
    const s = recordCompletion(recordCompletion(emptyStats(), NOW), NOW + UNIT_MS.day);
    expect(s.streak).toBe(2);
    expect(s.best).toBe(2);
  });

  it('restarts after a gap, and remembers the best', () => {
    const two = recordCompletion(recordCompletion(emptyStats(), NOW), NOW + UNIT_MS.day);
    const after = recordCompletion(two, NOW + 5 * UNIT_MS.day);
    expect(after.streak).toBe(1);
    expect(after.best).toBe(2);
  });

  it('currentStreak reads the streak against TODAY, not against the file', () => {
    // The stored number was true the day it was written. Read straight, a
    // streak of six from last month would still show six.
    const s = { completed: 9, streak: 6, best: 6, lastDoneDay: dayKey(NOW) };
    expect(currentStreak(s, NOW)).toBe(6);
    expect(currentStreak(s, NOW + UNIT_MS.day)).toBe(6); // yesterday still counts
    expect(currentStreak(s, NOW + 3 * UNIT_MS.day)).toBe(0);
  });

  it('currentStreak is zero when nothing was ever finished', () => {
    expect(currentStreak(emptyStats(), NOW)).toBe(0);
  });

  it('daysBetween is null on an unreadable day key, never a number', () => {
    expect(daysBetween('not-a-day', '2026-08-30')).toBeNull();
  });
});

describe('allTasks', () => {
  it('walks the three lists and tags each task with its own', () => {
    const rows = allTasks({
      wip: [{ id: 'a', text: 'A', completed: false }],
      perso: [{ id: 'b', text: 'B', completed: false }],
      other: [],
    });
    expect(rows.map(r => [r.tab, r.task.id])).toEqual([['wip', 'a'], ['perso', 'b']]);
  });
});
