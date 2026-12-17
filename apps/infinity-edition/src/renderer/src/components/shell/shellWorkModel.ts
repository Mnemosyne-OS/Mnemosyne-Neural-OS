// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shellWorkModel.ts — what is running, and how long it has left.
 *
 * Pure on purpose, and separate from the card: a `.tsx` exporting both a
 * component and plain values is the pair React Fast Refresh refuses (every save
 * above it reloads the whole shell), and the rules that matter here are exactly
 * the ones a test should hold rather than a reviewer's memory.
 *
 * Tony asked for a total ("estimation total: 18min") and added that nobody is
 * offended by a Windows-grade estimate. The estimate here is not Windows-grade:
 * the wave's `etaSeconds` comes from a sliding average of MEASURED per-file
 * durations, persisted across sessions so the very first wave after a restart
 * already has a rate. What this module does is keep it honest when several
 * things run at once, and say nothing when nothing has been measured yet.
 */

export type WorkKind = 'ingest' | 'docImages' | 'imageIndex' | 'ocr' | 'download';

/** One thing the machine is doing, as the card renders it. */
export interface WorkTask {
  /** Stable across updates: tasks are REPLACED by id, never appended. */
  id: string;
  kind: WorkKind;
  /** What it is working on: a vault name, a file name, a model name. */
  subject: string;
  /** Units finished. `null` when the work reports no countable unit. */
  done: number | null;
  /** Units expected. `null` when there is no census (the Theia pass drains
   *  until dry, so it genuinely does not know). */
  total: number | null;
  /** Measured remaining seconds. `null` until a rate exists — never 0. */
  etaSeconds: number | null;
  /** A file name, a page count, a phase. Free text, already localised. */
  detail?: string;
  /** Deliberately slowed down (a wave the human sent to the slow lane). */
  throttled?: boolean;
  /** The vault of an ingest wave: what « Rapide » names to lift the pacing. */
  vaultId?: string;
  /**
   * Produced by the dev simulator, not by anything doing work.
   *
   * 🚨 Carried all the way to the screen on purpose. This card's whole claim is
   * that its numbers were measured by the thing reporting them; a simulated row
   * that looked identical would put an invented census and an invented
   * remaining time in the one place built to be trusted about exactly that.
   */
  simulated?: boolean;
  /**
   * [INGEST-HOLD] Held by the person's pause (title bar ⏸). Its own word, not
   * `throttled`: a slowed wave still moves, a paused one does not, and its ETA
   * is dropped because a countdown on work that is not moving is invented.
   */
  paused?: boolean;
  /**
   * When this row first appeared (epoch ms), kept across every update. A job
   * with no measured rate cannot say how long it has LEFT, but it can always
   * say how long it has been running — "estimating" frozen for eight minutes
   * reads as a stuck job (field, 2026-10-21).
   */
  startedAt?: number;
}

/**
 * [INGEST-HOLD] Marks the ingest rows as paused while the person's pause is on
 * (DocWatch holds the folder line then, see core `holdIngest`). Only `ingest`:
 * the image index, OCR and downloads are not held by this pause, and saying
 * they are would be the card lying about what stopped.
 */
export function applyIngestHold(tasks: WorkTask[], held: boolean): WorkTask[] {
  if (!held || !tasks.some(t => t.kind === 'ingest')) return tasks;
  return tasks.map(t => (t.kind === 'ingest' ? { ...t, paused: true, etaSeconds: null } : t));
}

export interface WorkSummary {
  count: number;
  /**
   * Seconds until everything is done, or `null` when NOTHING has a measured
   * rate yet. Never 0: a zero here would announce an imminent end that nobody
   * measured, which is the failure this codebase keeps paying for.
   */
  etaSeconds: number | null;
  /**
   * At least one task is running with no estimate of its own, so the number
   * above is a FLOOR. The card prints it with the `≥` the wallet already uses
   * for a partial total.
   */
  partial: boolean;
  /** Every running task is held by the person's pause: nothing is estimating. */
  paused?: boolean;
}

/**
 * How far along one task is, in percent, or `null` when it cannot be known.
 *
 * `null` is not 0. A task with no census draws an indeterminate sweep; a bar
 * parked at 0% is a very convincing way to display a number nobody measured
 * (doc 91 §7, the same rule the update card follows).
 */
export function taskPercent(task: WorkTask): number | null {
  if (task.total === null || task.done === null) return null;
  if (!Number.isFinite(task.total) || !Number.isFinite(task.done)) return null;
  if (task.total <= 0) return null;
  return Math.max(0, Math.min(100, (task.done / task.total) * 100));
}

/**
 * Roll several running tasks into the one line the human reads.
 *
 * 🚨 The remaining time is the MAXIMUM of the known estimates, not their sum.
 * These tasks run CONCURRENTLY — a Theia index pass runs beside a DocWatch
 * wave, and two vaults ingest at once — so "everything is done" is when the
 * longest one finishes. Adding them would announce a wait the machine is not
 * going to take. It errs the other way (they share one CPU, so the real end is
 * somewhere between the max and the sum), which is why the card says estimate
 * and not deadline.
 */
export function summarizeWork(tasks: WorkTask[]): WorkSummary {
  const known: number[] = [];
  let unknown = 0;
  for (const task of tasks) {
    if (typeof task.etaSeconds === 'number' && Number.isFinite(task.etaSeconds) && task.etaSeconds >= 0) {
      known.push(task.etaSeconds);
    } else {
      unknown++;
    }
  }
  if (known.length === 0) {
    // Nothing measured. The card says "estimating", and shows no number at all
    // — or "paused" when every task is held, because nothing is estimating then.
    const allPaused = tasks.length > 0 && tasks.every(t => t.paused === true);
    return { count: tasks.length, etaSeconds: null, partial: tasks.length > 0, ...(allPaused ? { paused: true } : {}) };
  }
  return {
    count: tasks.length,
    etaSeconds: Math.max(...known),
    partial: unknown > 0,
  };
}

/**
 * Replace-by-id, so a burst of events never grows the list.
 *
 * The header indicator's whole limitation is that it holds ONE state that each
 * event overwrites, so three concurrent jobs blink over each other and none of
 * them can show progress. Keying by id is what lets the card hold them all at
 * once.
 */
export function upsertTask(tasks: WorkTask[], next: WorkTask, now: number = Date.now()): WorkTask[] {
  const at = tasks.findIndex(t => t.id === next.id);
  if (at === -1) return [...tasks, { ...next, startedAt: next.startedAt ?? now }];
  const copy = tasks.slice();
  // The start belongs to the row, not to the event: an update never resets it.
  copy[at] = { ...next, startedAt: copy[at]?.startedAt ?? next.startedAt ?? now };
  return copy;
}

/**
 * Seconds since the OLDEST running task started, or `null` when no task says
 * when it started. The oldest, because that is how long the machine has been
 * busy; a clock that restarted with each new row would hide a stuck one.
 */
export function elapsedSeconds(tasks: WorkTask[], now: number): number | null {
  let oldest: number | null = null;
  for (const t of tasks) {
    if (typeof t.startedAt === 'number' && Number.isFinite(t.startedAt)) {
      oldest = oldest === null ? t.startedAt : Math.min(oldest, t.startedAt);
    }
  }
  return oldest === null ? null : Math.max(0, (now - oldest) / 1000);
}

export function removeTask(tasks: WorkTask[], id: string): WorkTask[] {
  return tasks.filter(t => t.id !== id);
}

/**
 * The job an activity-bus label names, without the percentage some emitters
 * write into it (« Installation du moteur vocal GPU — 5% »). The bus has no
 * job id, so the card keyed rows on the whole label: every new percentage
 * opened a new row, and the final `done`, sent with the bare name, closed
 * none of them (field, 2026-10-20: 134 rows for one install). The progress
 * travels in its own field; the label names the job.
 */
export function activitySubject(label: string): string {
  return label.replace(/\s*[—–-]\s*\d+(?:[.,]\d+)?\s*%\s*$/, '').trim() || label;
}
