// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * workCardModel.ts — the card's decisions, without the card.
 *
 * A `.tsx` that exports a component AND plain values is the pair React Fast
 * Refresh refuses, and every save above it reloads the whole shell. These are
 * also the rules worth a test rather than a reviewer's memory: when the chime
 * is allowed to ring, and what the remaining time is allowed to claim.
 */
import { taskPercent, type WorkSummary, type WorkTask } from './shellWorkModel';

/** Persisted so the human sets the bell and the pin once, not every session. */
export const WORK_PREFS_KEY = 'mnemo.workCard.prefs';

export interface WorkCardPrefs {
  /** Stay expanded instead of folding to the thin bar. */
  pinned: boolean;
  /** Ring when everything finishes. */
  notify: boolean;
  /**
   * One compact line instead of a row per job.
   *
   * Not the same thing as folded. Folded is a state the card leaves by itself
   * a few seconds after it arrives, and re-enters on the next burst; mini is a
   * CHOICE, and it survives both.
   */
  mini: boolean;
  /**
   * Docked in the window's own header instead of floating over the board.
   *
   * The point is what it costs: an anchored readout is not draggable, covers no
   * window, and cannot be dropped somewhere the eye never goes — so the drag
   * that made this card expensive during a wave stops existing.
   */
  anchored: boolean;
}

export const DEFAULT_WORK_PREFS: WorkCardPrefs = {
  pinned: false, notify: false, mini: false, anchored: false,
};

/** Read the prefs, surviving a private window, cleared storage, or a bad write. */
export function readWorkPrefs(store: Pick<Storage, 'getItem'> | null): WorkCardPrefs {
  try {
    const raw = store?.getItem(WORK_PREFS_KEY);
    if (!raw) return { ...DEFAULT_WORK_PREFS };
    const parsed = JSON.parse(raw) as Partial<WorkCardPrefs>;
    return {
      pinned: parsed.pinned === true,
      notify: parsed.notify === true,
      mini: parsed.mini === true,
      anchored: parsed.anchored === true,
    };
  } catch {
    // A corrupt value is not worth a failed render; the defaults are both off.
    return { ...DEFAULT_WORK_PREFS };
  }
}

export function writeWorkPrefs(store: Pick<Storage, 'setItem'> | null, prefs: WorkCardPrefs): void {
  try {
    store?.setItem(WORK_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can throw outright (blocked site data). A remembered preference
    // is a convenience; losing it must never break the card.
  }
}

/**
 * What the card writes where the remaining time goes.
 *
 * Three states, three different sentences, because they are three different
 * facts: a measured estimate, an estimate that can only grow, and no
 * measurement at all. The third one is the reason this exists — a card that
 * printed "0 min" while nothing had been measured would announce an imminent
 * end nobody observed.
 */
export type EtaDisplay =
  | { kind: 'none' }                                   // nothing is running
  | { kind: 'estimating' }                             // running, no rate yet
  | { kind: 'paused' }                                 // everything held by the person's pause
  | { kind: 'eta'; seconds: number; atLeast: boolean };

export function etaDisplay(summary: WorkSummary): EtaDisplay {
  if (summary.count === 0) return { kind: 'none' };
  if (summary.etaSeconds === null) return summary.paused ? { kind: 'paused' } : { kind: 'estimating' };
  return { kind: 'eta', seconds: summary.etaSeconds, atLeast: summary.partial };
}

/**
 * The single bar the mini form draws, or `null` for the indeterminate sweep.
 *
 * 🚨 A MEAN of the per-task percentages, and only when EVERY running task has a
 * census. Two refusals behind that one line:
 *
 *  - a SUM of `done` over a sum of `total` would add units that are not the
 *    same unit — 900 files, 12 pages and a download's 100 — so the biggest
 *    census would silently become the whole bar;
 *  - one unmeasured task poisons the whole reading, because the bar would be
 *    drawn over a set the human sees as "3 tâches" while it only describes 2.
 *    Rather than a bar that is right about a subset it does not name, the mini
 *    form falls back to the sweep it already draws for an unmeasured job.
 *
 * The mean is not "percent of the work left" and the card never calls it that;
 * it is how far along the running jobs are, on average, which is exactly what
 * the row of individual bars says when they are all visible.
 */
export function meanPercent(tasks: WorkTask[]): number | null {
  if (tasks.length === 0) return null;
  let sum = 0;
  for (const task of tasks) {
    const pct = taskPercent(task);
    if (pct === null) return null;
    sum += pct;
  }
  return sum / tasks.length;
}

/**
 * Whether the chime may ring now.
 *
 * It rings on the EDGE from working to idle, and only when the human asked for
 * it. Two guards that both cost nothing and both matter: an app that opens with
 * no work must not ring (`wasWorking` false), and a card that re-renders while
 * idle must not ring again (the caller clears the flag it passes back).
 */
export function shouldRing(opts: {
  notify: boolean;
  wasWorking: boolean;
  isWorking: boolean;
}): boolean {
  return opts.notify && opts.wasWorking && !opts.isWorking;
}
