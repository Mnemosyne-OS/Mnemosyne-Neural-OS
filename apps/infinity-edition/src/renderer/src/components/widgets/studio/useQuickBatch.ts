// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickBatch — runs the far view's batches (doc 92 §32).
 *
 * Lives in the WIDGET, never in the far view: stepping closer flips the window
 * to its near layout and unmounts the far one, and a batch that died with its
 * tiles would leave billed pictures with nowhere to land. Same reason the
 * chat's drawing lives outside its card (`lib/imageJobs.ts`).
 *
 * Jobs start from the PRESS, never from an effect: React's StrictMode runs
 * effects twice in development, and an effect that sends a prompt bills it twice.
 *
 * Cloud jobs all leave at once. Local jobs run one after another: load, draw,
 * then `forge.unload()` so the weights leave the card before the next model
 * loads, and after the last one too. A failure releases like a success and the
 * chain goes on: one broken model never costs the others their turn.
 *
 * @module studio/useQuickBatch
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { withCeiling } from './callCeiling';
import {
  isFinished, makeJob, nextLocal, progressed, withNewBatch,
  QUICK_JOB_PREFIX, type QuickJob, type QuickModel,
} from './quickBatch';
import type { BoardRoute } from './studioBoardStore';

/** What `theia:generateImage` answers, as far as a batch reads it. */
export interface QuickReply {
  success: boolean;
  error?: string;
  data?: { path?: string; model?: string; device?: string; costUsd?: number; ratioApplied?: boolean | null };
}

/** The bridge a batch uses, narrowed so a test can hand it fakes. */
export interface QuickDoors {
  generateImage: (req: {
    prompt: string;
    route: BoardRoute;
    model: { id: string; method: string };
    aspectRatio?: string;
    jobId: string;
    preview?: boolean;
  }) => Promise<QuickReply>;
  onProgress: (cb: (p: { kind: string; pct: number | null; stage?: string; jobId?: string; preview?: string }) => void) => () => void;
  /** Lets the local pipeline go (forge:unload). */
  unload: () => Promise<unknown>;
}

/**
 * Longest wait for one picture. A local model on a small card measured almost
 * four minutes for its first one; main's own silence clock is the finer guard
 * for a wedged engine, this only keeps a tile from waiting forever.
 */
export const QUICK_JOB_MAX_MS = 30 * 60_000;
/** Releasing a pipeline is a garbage collection, not a computation. */
export const QUICK_UNLOAD_MAX_MS = 30_000;

function defaultDoors(): QuickDoors {
  return {
    generateImage: req => window.mnemo.theia.generateImage(req) as Promise<QuickReply>,
    onProgress: cb => window.mnemo.theia.onProgress(cb),
    unload: () => window.mnemo.forge.unload(),
  };
}

export interface UseQuickBatchOptions {
  /** Puts one plane per job on the board, BEFORE any call leaves. */
  addPlanes: (jobs: readonly QuickJob[]) => void;
  /**
   * Lands an answer on its plane: the studio's own `land`. Resolves to whether
   * the plane now shows a picture (false: the file came back unreadable).
   */
  land: (boardId: string, res: QuickReply | null) => Promise<boolean | void>;
  /** Takes a plane off the board: a job removed before it ran. */
  dropPlane: (boardId: string) => void;
  /** Puts a failed plane back to pending, for a retry. */
  resetPlane: (boardId: string) => void;
  /** Mints a plane id. The studio's own, so ids never collide with its planes. */
  newId: (now: number) => string;
  doors?: QuickDoors;
  now?: () => number;
}

export interface QuickBatch {
  jobs: QuickJob[];
  /** Starts one job per model. Returns how many left (0 on an empty prompt). */
  start: (prompt: string, aspect: string, models: readonly QuickModel[]) => number;
  /** Takes a waiting local job out of the queue, and its plane off the board. */
  remove: (jobId: string) => void;
  /** Runs a failed job again, on its own plane. */
  retry: (jobId: string) => void;
  /** Clears the finished tiles. Their planes stay on the board. */
  clear: () => void;
  /**
   * Draws a finished job again, same model and words, onto a NEW plane beside
   * the first: the picture already made is kept, the new one is a variation.
   */
  again: (jobId: string) => void;
  /** Takes one finished tile off the far view. Its plane is the caller's business. */
  dismiss: (jobId: string) => void;
}

/** The refs the steps of a batch share (made once per mount). */
interface BatchKit {
  jobsRef: MutableRefObject<QuickJob[]>;
  optsRef: MutableRefObject<UseQuickBatchOptions>;
  alive: MutableRefObject<boolean>;
  chainRunning: MutableRefObject<boolean>;
}
type PatchJob = (jobId: string, change: (j: QuickJob) => QuickJob) => void;
type SetJobs = (next: (prev: QuickJob[]) => QuickJob[]) => void;
type DrawJob = (job: QuickJob, at: number) => Promise<boolean>;

/**
 * Runs the far view's batches: cloud jobs leave at once, local jobs run one after another.
 * It lives in the widget so a batch survives the far view's unmount and its pictures still land.
 */
export function useQuickBatch(opts: UseQuickBatchOptions): QuickBatch {
  const [jobs, setJobsState] = useState<QuickJob[]>([]);
  /** The truth the chain reads between awaits; state is only its picture. */
  const jobsRef = useRef<QuickJob[]>([]);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const doorsRef = useRef<QuickDoors | null>(opts.doors ?? null);
  doorsRef.current = opts.doors ?? doorsRef.current;
  const doors = useCallback((): QuickDoors => {
    if (!doorsRef.current) doorsRef.current = defaultDoors();
    return doorsRef.current;
  }, []);
  const alive = useRef(true);
  const chainRunning = useRef(false);
  const [kit] = useState<BatchKit>(() => ({ jobsRef, optsRef, alive, chainRunning }));

  const setJobs = useCallback((next: (prev: QuickJob[]) => QuickJob[]) => {
    jobsRef.current = next(jobsRef.current);
    if (alive.current) setJobsState(jobsRef.current);
  }, []);
  const patchJob = useCallback((jobId: string, change: (j: QuickJob) => QuickJob) => {
    setJobs(prev => prev.map(j => (j.jobId === jobId ? change(j) : j)));
  }, [setJobs]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // Each job's own steps, and nobody else's: the near view and the chat's card
  // draw on the same channel.
  useEffect(() => {
    const off = doors().onProgress(p => {
      if (p.kind !== 'generate' || !p.jobId?.startsWith(QUICK_JOB_PREFIX)) return;
      const jobId = p.jobId;
      patchJob(jobId, j => progressed(j, p));
    });
    return off;
  }, [doors, patchJob]);

  /** One picture: the call, then its landing on the plane. Never throws. */
  const draw = useCallback((job: QuickJob, at: number): Promise<boolean> => drawJob(kit, doors, patchJob, job, at), [doors, patchJob, kit]);

  /**
   * The local chain: one job at a time, released after each. Re-entrant
   * presses append to the queue; the chain already running picks them up.
   */
  const pumpLocal = useCallback(() => pumpLocalChain(kit, draw, doors, patchJob), [draw, doors, patchJob, kit]);

  const start = useCallback((prompt: string, aspect: string, models: readonly QuickModel[]): number => (
    startBatch(kit, draw, pumpLocal, setJobs, prompt, aspect, models)
  ), [draw, pumpLocal, setJobs, kit]);

  const remove = useCallback((jobId: string) => {
    const job = jobsRef.current.find(j => j.jobId === jobId);
    if (!job || job.stage !== 'queued') return;
    setJobs(prev => prev.filter(j => j.jobId !== jobId));
    optsRef.current.dropPlane(job.boardId);
  }, [setJobs]);

  const retry = useCallback((jobId: string) => {
    const job = jobsRef.current.find(j => j.jobId === jobId);
    if (!job || job.stage !== 'failed') return;
    optsRef.current.resetPlane(job.boardId);
    if (job.model.local) {
      patchJob(jobId, j => ({ ...j, stage: 'queued', error: null, pct: null, preview: null, startedAt: null, released: null }));
      void pumpLocal();
      return;
    }
    const clock = optsRef.current.now ?? Date.now;
    void draw(job, clock());
  }, [draw, patchJob, pumpLocal]);

  const clear = useCallback(() => {
    setJobs(prev => prev.filter(j => !isFinished(j)));
  }, [setJobs]);

  const again = useCallback((jobId: string) => {
    drawAgain(kit, draw, pumpLocal, setJobs, jobId);
  }, [draw, pumpLocal, setJobs, kit]);

  const dismiss = useCallback((jobId: string) => {
    setJobs(prev => prev.filter(j => !(j.jobId === jobId && isFinished(j))));
  }, [setJobs]);

  return { jobs, start, remove, retry, clear, again, dismiss };
}

// ── Steps of the batch ───────────────────────────────────────────────────────

/** `draw`: one picture, the call then its landing on the plane. Never throws. */
async function drawJob(kit: BatchKit, doors: () => QuickDoors, patchJob: PatchJob, job: QuickJob, at: number): Promise<boolean> {
  const { optsRef } = kit;
  patchJob(job.jobId, j => ({
    ...j, stage: j.model.local ? 'loading' : 'drawing', startedAt: at, pct: null, preview: null, error: null,
    released: j.model.local ? null : j.released,
  }));
  let res: QuickReply | null = null;
  try {
    res = await withCeiling(doors().generateImage({
      prompt: job.prompt,
      route: job.model.route,
      model: { id: job.model.id, method: job.model.method },
      ...(job.aspect ? { aspectRatio: job.aspect } : {}),
      jobId: job.jobId,
      // Only the local engine can show the picture forming; a cloud door
      // answers in one piece.
      ...(job.model.local ? { preview: true } : {}),
    }), QUICK_JOB_MAX_MS, 'IMAGE_TIMEOUT');
  } catch (err) {
    console.error('[STUDIO] quick job failed:', job.model.key, err);
    res = { success: false, error: err instanceof Error ? err.message : String(err) };
  }
  let landed: boolean | void = undefined;
  try {
    landed = await optsRef.current.land(job.boardId, res);
  } catch (err) {
    console.error('[STUDIO] quick job could not land:', job.boardId, err);
    landed = false;
  }
  // A picture drawn and then unreadable is a failed tile, as its plane is:
  // a tile saying "ready" over a plane in error is two answers to one press.
  const drawn = !!res?.success && !!res.data?.path;
  const ok = drawn && landed !== false;
  patchJob(job.jobId, j => ({
    ...j,
    stage: ok ? 'done' : 'failed',
    error: ok ? null : (drawn ? 'NO_IMAGE_RETURNED' : (res?.error ?? 'FAILED')),
    pct: ok ? 100 : j.pct,
  }));
  return ok;
}

/** `pumpLocal`: the local chain, one job at a time, released after each. */
async function pumpLocalChain(kit: BatchKit, draw: DrawJob, doors: () => QuickDoors, patchJob: PatchJob): Promise<void> {
  const { jobsRef, optsRef, alive, chainRunning } = kit;
  if (chainRunning.current) return;
  chainRunning.current = true;
  try {
    for (;;) {
      // A closed studio stops starting new pictures: a plane nobody can see
      // being drawn is a card held for nothing.
      if (!alive.current) break;
      const job = nextLocal(jobsRef.current);
      if (!job) break;
      const clock = optsRef.current.now ?? Date.now;
      await draw(job, clock());
      patchJob(job.jobId, j => ({ ...j, released: false }));
      try {
        await withCeiling(doors().unload(), QUICK_UNLOAD_MAX_MS, 'UNLOAD_TIMEOUT');
      } catch (err) {
        // A pipeline that did not let go is a few gigabytes held, not a lost
        // picture: said in the journal, and the next load replaces it anyway.
        console.warn('[STUDIO] quick batch: the local model could not be released:', err);
      }
      patchJob(job.jobId, j => ({ ...j, released: true }));
    }
  } finally {
    chainRunning.current = false;
  }
}

/** `start`: one job per model, planes first, cloud jobs at once, the local chain woken. */
function startBatch(
  kit: BatchKit, draw: DrawJob, pumpLocal: () => Promise<void>, setJobs: SetJobs,
  prompt: string, aspect: string, models: readonly QuickModel[],
): number {
  const { optsRef } = kit;
  const words = prompt.trim();
  if (!words || models.length === 0) return 0;
  const clock = optsRef.current.now ?? Date.now;
  const at = clock();
  const fresh = models.map((m, i) => makeJob(optsRef.current.newId(at + i), m, words, aspect));
  optsRef.current.addPlanes(fresh);
  setJobs(prev => withNewBatch(prev, fresh));
  for (const job of fresh) {
    if (!job.model.local) void draw(job, at);
  }
  if (fresh.some(j => j.model.local)) void pumpLocal();
  return fresh.length;
}

/** `again`: a finished job drawn again onto a new plane beside the first. */
function drawAgain(kit: BatchKit, draw: DrawJob, pumpLocal: () => Promise<void>, setJobs: SetJobs, jobId: string): void {
  const { jobsRef, optsRef } = kit;
  const source = jobsRef.current.find(j => j.jobId === jobId);
  if (!source || !isFinished(source)) return;
  const clock = optsRef.current.now ?? Date.now;
  const at = clock();
  const fresh = makeJob(optsRef.current.newId(at), source.model, source.prompt, source.aspect, source.boardId);
  optsRef.current.addPlanes([fresh]);
  // Next to the picture it was drawn again from, so the two read as a pair.
  setJobs(prev => {
    const i = prev.findIndex(j => j.jobId === jobId);
    return i < 0 ? [...prev, fresh] : [...prev.slice(0, i + 1), fresh, ...prev.slice(i + 1)];
  });
  if (fresh.model.local) void pumpLocal();
  else void draw(fresh, at);
}
