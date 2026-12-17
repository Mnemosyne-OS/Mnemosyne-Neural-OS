// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * buildCloseGuard — closing the app stops a 3D build (Lab 3D's job, main/splat),
 * so the title bar's close asks first (13/11: a place built for hours dies with
 * a click on ✕).
 *
 * A build in Brush's training with a step written past where it started can be
 * paused instead: « Pause » keeps it at that step and Lab 3D resumes it later
 * (doc 163, pause and resume). Before that step, closing loses the run.
 *
 * Only the window whose close ends the app asks: a cartridge window or one of
 * several display windows closes plainly, the build goes on.
 *
 * @module components/shell/buildCloseGuard
 */

/** A build the close would stop. */
export interface RunningBuild {
  id: string;
  /** A place, else an object or a scene. */
  place: boolean;
  /** Brush's step while it trains, null before. */
  step: number | null;
  of: number;
  /** « Pause » would keep it: Brush wrote a step past the one it started from. */
  canPause: boolean;
}

const LIVE_STEPS: ReadonlyArray<SplatJobView['step']> = ['frames', 'poses', 'coverage', 'matte', 'train'];

/** The build a job view describes, null when nothing runs. Mirrors main's `SplatJob.running` and `keepNow`. */
export function runningBuildOf(job: SplatJobView | null | undefined): RunningBuild | null {
  if (!job || !LIVE_STEPS.includes(job.step)) return null;
  const training = job.step === 'train';
  const step = training ? job.trainStep : null;
  return {
    id: job.id,
    place: job.scope === 'place',
    step,
    of: job.trainSteps,
    canPause: training && step !== null && step > (job.trainFrom ?? 0),
  };
}

/** Status and ownership are asked under this: a close never waits longer on them. */
const READ_DEADLINE_MS = 3_000;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * The build closing this window would stop, or null. Null too when the host
 * cannot say (the close goes on as before, and the reason is logged).
 */
export async function readRunningBuild(): Promise<RunningBuild | null> {
  try {
    const status = await within(window.mnemo.splat.status(), READ_DEADLINE_MS);
    const build = runningBuildOf(status?.success ? status.data?.job : null);
    if (!build) return null;
    // Ownership is asked only now: it costs more, and only a running build needs it.
    const quit = await within(window.mnemo.quit.getState(), READ_DEADLINE_MS);
    return quit?.owner === false ? null : build;
  } catch (err) {
    console.warn('[QUIT] could not read whether a 3D build runs, closing as before:', err);
    return null;
  }
}

/** How long the pause may take: Brush stops, its last step is written as the object. */
export const PAUSE_DEADLINE_MS = 90_000;
const PAUSE_POLL_MS = 2_000;

/**
 * Pauses the build and resolves once it left the training (kept at its step):
 * `paused`, `refused` (the host kept nothing), or `timeout`. Every listener and
 * timer is released whatever the outcome.
 */
export function pauseBuild(id: string, deadlineMs = PAUSE_DEADLINE_MS): Promise<'paused' | 'refused' | 'timeout'> {
  return new Promise((resolve) => {
    let settled = false;
    let off: (() => void) | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null;
    const settle = (r: 'paused' | 'refused' | 'timeout') => {
      if (settled) return;
      settled = true;
      off?.();
      if (poll) clearInterval(poll);
      if (deadline) clearTimeout(deadline);
      resolve(r);
    };
    const seen = (job: SplatJobView | null | undefined) => {
      if (job && job.id === id && job.step !== 'train') settle(job.step === 'done' ? 'paused' : 'refused');
      if (job === null) settle('refused');
    };
    // Listened to before asking: the end of the pause cannot pass unseen.
    off = window.mnemo.splat.onJob((v) => seen(v));
    deadline = setTimeout(() => settle('timeout'), deadlineMs);
    window.mnemo.splat.keepNow(id).then((r) => {
      if (!r?.success) { console.warn('[QUIT] the build was not paused:', r?.error); settle('refused'); return; }
      // A push missed by a window busy closing: the status says it too.
      poll = setInterval(() => {
        window.mnemo.splat.status()
          .then((s) => { if (s?.success) seen(s.data?.job ?? null); })
          .catch((err: unknown) => console.warn('[QUIT] build status unreadable while pausing:', err));
      }, PAUSE_POLL_MS);
    }).catch((err: unknown) => {
      console.warn('[QUIT] the build was not paused:', err);
      settle('refused');
    });
  });
}
