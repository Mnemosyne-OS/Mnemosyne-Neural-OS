// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { summarizeWork, taskPercent, upsertTask, removeTask, applyIngestHold, activitySubject, elapsedSeconds, type WorkTask } from './shellWorkModel';

const task = (over: Partial<WorkTask> = {}): WorkTask => ({
  id: 'a', kind: 'ingest', subject: 'Vault', done: 0, total: 100, etaSeconds: 60, ...over,
});

describe('taskPercent', () => {
  it('reports progress when there is a census to report it against', () => {
    expect(taskPercent(task({ done: 25, total: 100 }))).toBe(25);
    expect(taskPercent(task({ done: 100, total: 100 }))).toBe(100);
  });

  it('returns null, NOT zero, when there is no census', () => {
    // The Theia index pass drains until dry: it genuinely does not know its
    // total. A bar parked at 0% would state a number nobody measured.
    expect(taskPercent(task({ done: 40, total: null }))).toBeNull();
    expect(taskPercent(task({ done: null, total: 100 }))).toBeNull();
    expect(taskPercent(task({ done: 0, total: 0 }))).toBeNull();
  });

  it('never leaves the 0-100 range whatever the counters say', () => {
    expect(taskPercent(task({ done: 120, total: 100 }))).toBe(100);
    expect(taskPercent(task({ done: -5, total: 100 }))).toBe(0);
  });
});

describe('summarizeWork', () => {
  it('says nothing at all when nothing has a measured rate', () => {
    const out = summarizeWork([task({ etaSeconds: null }), task({ id: 'b', etaSeconds: null })]);

    // Never 0: that would announce an imminent end nobody measured.
    expect(out.etaSeconds).toBeNull();
    expect(out.count).toBe(2);
  });

  it('is empty and quiet with no tasks', () => {
    expect(summarizeWork([])).toEqual({ count: 0, etaSeconds: null, partial: false });
  });

  /**
   * 🚨 The rule this module exists for. A Theia index pass runs BESIDE a
   * DocWatch wave, and two vaults ingest at once. "Everything is done" is when
   * the longest one finishes; adding them announces a wait the machine will
   * not take.
   */
  it('takes the LONGEST remaining time, never the sum, because they run at once', () => {
    const out = summarizeWork([
      task({ id: 'a', etaSeconds: 120 }),
      task({ id: 'b', etaSeconds: 900 }),
      task({ id: 'c', etaSeconds: 300 }),
    ]);

    expect(out.etaSeconds).toBe(900);
    expect(out.partial).toBe(false);
  });

  it('marks the total as a FLOOR when something is running without an estimate', () => {
    const out = summarizeWork([
      task({ id: 'a', etaSeconds: 600 }),
      task({ id: 'b', etaSeconds: null }),
    ]);

    expect(out.etaSeconds).toBe(600);
    // The card prints "≥ 10 min": the unestimated task can only push it later.
    expect(out.partial).toBe(true);
  });

  it('treats a nonsense duration as no estimate at all', () => {
    const out = summarizeWork([
      task({ id: 'a', etaSeconds: Number.NaN }),
      task({ id: 'b', etaSeconds: -1 }),
      task({ id: 'c', etaSeconds: 42 }),
    ]);

    expect(out.etaSeconds).toBe(42);
    expect(out.partial).toBe(true);
  });

  it('keeps a measured zero, which means about to finish', () => {
    // 0 arrived from a real rate here, unlike the fabricated zero above.
    expect(summarizeWork([task({ etaSeconds: 0 })]).etaSeconds).toBe(0);
  });
});

describe('upsertTask / removeTask', () => {
  it('replaces by id so a burst of events never grows the list', () => {
    let list: WorkTask[] = [];
    list = upsertTask(list, task({ id: 'wave-1', done: 1 }));
    list = upsertTask(list, task({ id: 'wave-1', done: 2 }));
    list = upsertTask(list, task({ id: 'wave-1', done: 3 }));

    expect(list).toHaveLength(1);
    expect(list[0]!.done).toBe(3);
  });

  it('holds several concurrent jobs at once', () => {
    // The header indicator holds ONE state that each event overwrites, so three
    // concurrent jobs blink over each other. This is the fix.
    let list: WorkTask[] = [];
    list = upsertTask(list, task({ id: 'wave-1' }));
    list = upsertTask(list, task({ id: 'theia', kind: 'imageIndex' }));
    list = upsertTask(list, task({ id: 'ocr-x', kind: 'ocr' }));

    expect(list.map(t => t.id)).toEqual(['wave-1', 'theia', 'ocr-x']);
  });

  it('does not reorder the list when a task updates', () => {
    // A row that jumps position under the cursor is a row you cannot read.
    let list = [task({ id: 'a' }), task({ id: 'b' }), task({ id: 'c' })];
    list = upsertTask(list, task({ id: 'a', done: 99 }));

    expect(list.map(t => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('removes a finished task without touching the others', () => {
    const list = removeTask([task({ id: 'a' }), task({ id: 'b' })], 'a');

    expect(list.map(t => t.id)).toEqual(['b']);
  });

  it('is a no-op for an id that is not there', () => {
    const list = [task({ id: 'a' })];
    expect(removeTask(list, 'ghost')).toHaveLength(1);
  });
});

// [INGEST-HOLD] The person's pause holds the folder line: its rows say paused
// and lose their ETA, the rows the pause does not hold are untouched, and a
// card where everything is held says paused rather than "estimating".
describe('applyIngestHold', () => {
  it('marks only the ingest rows, drops their ETA, and leaves the others as they are', () => {
    const rows = [task({ id: 'w' }), task({ id: 'i', kind: 'imageIndex', etaSeconds: 30 })];
    const out = applyIngestHold(rows, true);
    expect(out[0]).toMatchObject({ paused: true, etaSeconds: null });
    expect(out[1]).toEqual(rows[1]);
    expect(applyIngestHold(rows, false)).toBe(rows);
  });

  it('a summary of only paused rows says paused; one running row with an ETA keeps it', () => {
    expect(summarizeWork(applyIngestHold([task()], true))).toMatchObject({ etaSeconds: null, paused: true });
    const mixed = summarizeWork(applyIngestHold([task(), task({ id: 'i', kind: 'imageIndex', etaSeconds: 30 })], true));
    expect(mixed).toMatchObject({ etaSeconds: 30, partial: true });
    expect(mixed.paused).toBeUndefined();
  });
});

describe('activitySubject', () => {
  it('takes the trailing percentage off, and nothing else', () => {
    expect(activitySubject('Installation du moteur vocal GPU — 5%')).toBe('Installation du moteur vocal GPU');
    expect(activitySubject('Installation du moteur vocal GPU — 61.5 %')).toBe('Installation du moteur vocal GPU');
    expect(activitySubject('Moteur OCR - 12%')).toBe('Moteur OCR');
    expect(activitySubject('Theia model')).toBe('Theia model');
    // A percentage that is part of the name, not its progress, stays.
    expect(activitySubject('Modèle 100% local')).toBe('Modèle 100% local');
    // A label that is ONLY a percentage keeps itself rather than become empty.
    expect(activitySubject('42%')).toBe('42%');
  });
});

describe('startedAt / elapsedSeconds', () => {
  it('keeps the first start across every update', () => {
    let list: WorkTask[] = [];
    list = upsertTask(list, task({ id: 'a', done: 1 }), 1_000);
    list = upsertTask(list, task({ id: 'a', done: 2 }), 9_000);
    expect(list[0]!.startedAt).toBe(1_000);
    expect(list[0]!.done).toBe(2);
  });

  it('measures from the OLDEST running task', () => {
    let list: WorkTask[] = [];
    list = upsertTask(list, task({ id: 'a' }), 1_000);
    list = upsertTask(list, task({ id: 'b' }), 50_000);
    expect(elapsedSeconds(list, 61_000)).toBe(60);
  });

  it('says nothing when no task says when it started', () => {
    expect(elapsedSeconds([task({ id: 'a' })], 10_000)).toBeNull();
  });
});
