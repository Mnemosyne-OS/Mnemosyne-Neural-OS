// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pure half of Settings > Video > « 3D object from a video » (doc 163
 * lot 1): what a job's view says on screen. No React here, so Fast Refresh
 * keeps the component file a component-only module.
 */

/** Steps in the order they run, for « step 2 of 5 ». `matte` runs for « the object alone » only (doc 163 lot 4). */
export const SPLAT_STEPS = ['frames', 'poses', 'coverage', 'matte', 'train'] as const;

/** The steps a job runs: the matte only when it makes the object alone. */
export function stepsFor(scope: string | null | undefined): Array<(typeof SPLAT_STEPS)[number]> {
  return SPLAT_STEPS.filter((s) => s !== 'matte' || scope === 'object');
}

/** 1-based place of a running step among the job's steps, null for a step that is not one of them. */
export function stepNumber(step: string, scope?: string | null): number | null {
  const i = (stepsFor(scope) as string[]).indexOf(step);
  return i < 0 ? null : i + 1;
}

/**
 * The train bar: the step Brush last WROTE, over the steps asked. Null before
 * Brush wrote anything: no bar is drawn on a number nobody measured.
 */
export function trainPct(v: { trainStep: number | null; trainSteps: number }): number | null {
  if (v.trainStep === null || v.trainSteps <= 0) return null;
  return Math.min(100, Math.round((v.trainStep / v.trainSteps) * 100));
}

/**
 * How long ago Brush's last file was seen, and the time left at the pace
 * MEASURED since the step began (doc 163 §7). Brush writes a file every few
 * thousand steps, minutes apart on a full build: between two files the bar
 * does not move, and « last measured N ago » is what tells it from a stall.
 * No left time before the first file (no pace measured yet), nor once the
 * pace says it should be done (an estimate past zero is not a time).
 */
export function trainTiming(
  v: { trainStep: number | null; trainStepAt?: number | null; trainSteps: number; stepStartedAt: number },
  now: number,
): { sinceMs: number; leftMs: number | null } | null {
  if (v.trainStepAt == null || v.trainStep === null) return null;
  const sinceMs = Math.max(0, now - v.trainStepAt);
  const spent = v.trainStepAt - v.stepStartedAt;
  if (v.trainStep <= 0 || spent <= 0) return { sinceMs, leftMs: null };
  const left = ((v.trainSteps - v.trainStep) * spent) / v.trainStep - sinceMs;
  return { sinceMs, leftMs: left > 0 ? left : null };
}

/** « 4:07 », « 1:02:30 »: a clock, so a long step visibly moves. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * The sentence key for a job's error: main's codes carry their step and what
 * was counted (`POSES_FAILED: 12/85`). An unknown code is shown as it came,
 * never swallowed into « something went wrong ».
 */
export function errorKey(error: string): { key: string; detail: string } | null {
  const [code = '', ...rest] = error.split(':');
  const detail = rest.join(':').trim();
  const known: Record<string, string> = {
    FRAMES_FAILED: 'video.splat.err.frames',
    TOO_FEW_FRAMES: 'video.splat.err.fewFrames',
    'POSES_FAILED': 'video.splat.err.poses',
    COVERAGE_FAILED: 'video.splat.err.coverage',
    UNDISTORT_FAILED: 'video.splat.err.train',
    TRAIN_FAILED: 'video.splat.err.train',
    MATTE_FAILED: 'video.splat.err.matte',
    THEIA_ENGINE_REQUIRED: 'video.splat.err.theiaEngine',
    MATTE_NOT_INSTALLED: 'video.splat.err.matteMissing',
    FFMPEG_NOT_INSTALLED: 'video.splat.err.ffmpeg',
    SPLAT_NOT_INSTALLED: 'video.splat.err.notInstalled',
    NOT_A_VIDEO: 'video.splat.err.notVideo',
    PATH_OUTSIDE_HOME: 'video.splat.err.outsideHome',
    NOT_A_FILE: 'video.splat.err.notFile',
    ALREADY_RUNNING: 'video.splat.err.busy',
    WAITING_FOR_CONFIRM: 'video.splat.err.busy',
  };
  // « POSES_FAILED (matching): … » names its sub-step in parentheses.
  const key = known[code.replace(/\s*\(.*\)$/, '').trim()];
  return key ? { key, detail } : null;
}
