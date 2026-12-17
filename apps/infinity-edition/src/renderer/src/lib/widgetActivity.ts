// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetActivity — what a window is DOING, as a state its own frame can wear.
 *
 * A widget already says everything inside its body, which is exactly where you
 * cannot read it: collapsed to its header, or seen from across a canvas at 22%,
 * a panel that is churning through a local inference looks identical to one that
 * has been idle for an hour, and one whose poll has been failing for five
 * minutes looks calmest of all. The frame is the only part of a window that
 * survives distance, so the state goes there.
 *
 * Four states, in the order they take precedence:
 *   - `error`   something is wrong and nobody is watching the body;
 *   - `load`    the machine is saturated, whoever is causing it;
 *   - `working` an engine is genuinely busy right now;
 *   - `idle`    nothing to say, and the frame stays quiet.
 *
 * `load` outranks `working` on purpose: knowing the machine is at 94% matters
 * more than knowing why, and the "why" is one zoom away.
 *
 * @module lib/widgetActivity
 */

export type WidgetActivity = 'idle' | 'working' | 'load' | 'error';

/**
 * Where a percentage stops being "busy" and becomes "saturated". Same 80 as
 * diagnosticsFormat's `hot`, so the frame turns amber exactly when the gauge
 * inside it does.
 */
export const ACTIVITY_HOT_PCT = 80;

/** The frame colour per state. `idle` has none: an idle window wears nothing. */
export const ACTIVITY_COLOR: Record<Exclude<WidgetActivity, 'idle'>, string> = {
  working: 'var(--accent-info-text)',
  load: 'var(--accent-warning-text)',
  error: 'var(--accent-error-text)',
};

export interface MachineActivityInput {
  /** A reading that failed — not a reading that came back bad. */
  error: boolean;
  /** Percentages, null when this machine does not report them. */
  cpuPct: number | null;
  memPct: number | null;
  gpuPct: number | null;
  /** Local engines mid-work right now. */
  busyRuntimes: number;
}

/**
 * The machine's state, as a frame colour.
 *
 * A null percentage is skipped rather than treated as 0: a counter this
 * platform cannot read must not be able to certify the machine as calm.
 */
export function machineActivity({
  error, cpuPct, memPct, gpuPct, busyRuntimes,
}: MachineActivityInput): WidgetActivity {
  if (error) return 'error';
  const measured = [cpuPct, memPct, gpuPct].filter(
    (p): p is number => typeof p === 'number' && Number.isFinite(p),
  );
  if (measured.some((p) => p > ACTIVITY_HOT_PCT)) return 'load';
  if (busyRuntimes > 0) return 'working';
  return 'idle';
}

/**
 * The ring's thickness in WORLD pixels, so it reads the same from every
 * distance: the canvas paints the widget at `zoom`, so a ring that should look
 * like ~2.5 screen px has to be drawn 2.5/zoom wide. Without this the whole
 * signal disappears exactly where it was most useful — at 22% a 2px ring paints
 * at less than half a pixel.
 *
 * Capped at both ends: never a hairline you cannot see up close, never a band
 * so thick it eats the panel when the board is at 10%.
 */
export function activityRingPx(zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.max(2, Math.min(16, 2.5 / z));
}
