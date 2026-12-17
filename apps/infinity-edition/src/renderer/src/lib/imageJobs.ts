// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/imageJobs.ts — one picture asked for in words, followed from the click to the file.
 *
 * Kept OUTSIDE the card on purpose: the orb draws its card in three layouts
 * and a layout change remounts it (AssistantConfirmCard paid for that with
 * one « Valider » starting the same task three times). A drawing belongs to
 * its request id; a card mounted later reads where it is, never starts it again.
 *
 * The END of a drawing is told from here too, not from a mounted card: in the
 * chat a second request replaces the card while the first picture is still
 * drawing, and a picture (perhaps billed) that lands with no card on screen
 * must still reach the conversation. The last card shown for a request leaves
 * its sink here; the sink outlives the card.
 *
 * @module lib/imageJobs
 */
import type { ImageRouteId } from './imageDefault';
import { IPC_TIMEOUT_MS, withDeadlineCode } from './ipcTimeout';

export type ImageJob =
  | { at: 'drawing'; route: ImageRouteId; modelLabel: string; startedAt: number; pct: number | null; preview?: string }
  | { at: 'done'; route: ImageRouteId; model: string; path: string }
  | { at: 'failed'; error: string }
  | { at: 'refused' };

/** A job that has ended, as its sink receives it. */
export type EndedImageJob = Exclude<ImageJob, { at: 'drawing' }>;

export interface ImageJobRequest {
  prompt: string;
  route: ImageRouteId;
  model?: { id: string; method: 'generateContent' | 'predict' };
  /** What the card shows while drawing (the model's label, or the door's name). */
  modelLabel: string;
}

/** The doors a drawing uses — `window.mnemo.theia`, narrowed so a test can fake them. */
export type ImageJobDoors = Pick<Window['mnemo']['theia'], 'generateImage' | 'onProgress'>;

/**
 * Longest wait before the card says the drawing failed. A local model on a
 * small card measured 3 min 52 s for its first picture (doc 92, NitroFusion2
 * offloaded); main's own silence clock is the finer guard, this one only
 * keeps a card from waiting forever on an answer that never comes.
 */
export const IMAGE_JOB_MAX_MS = 30 * 60_000;
/** Bounded: a day of pictures, not the window's life. */
const JOBS_MAX = 100;

const jobs = new Map<number, ImageJob>();
const listeners = new Set<() => void>();
/** Where each request's end is told: the newest card's handler, kept after it unmounts. */
const sinks = new Map<number, (job: EndedImageJob) => void>();
/** Requests whose end was already told: told once, whichever card asks. */
const told = new Set<number>();

function trim<T>(m: Map<number, T> | Set<number>): void {
  while (m.size > JOBS_MAX) {
    const oldest = m.keys().next().value;
    if (oldest === undefined) break;
    m.delete(oldest);
  }
}

function set(id: number, job: ImageJob): void {
  jobs.set(id, job);
  trim(jobs);
  for (const l of listeners) l();
  if (job.at !== 'drawing') deliver(id, job);
}

/** Tells the end of a job to its sink, once. Without a sink yet, the first card to register gets it. */
function deliver(id: number, job: EndedImageJob): void {
  const sink = sinks.get(id);
  if (!sink || told.has(id)) return;
  told.add(id);
  trim(told);
  sink(job);
}

/** Where this request's drawing is, if it started or ended. */
export function getImageJob(id: number): ImageJob | undefined {
  return jobs.get(id);
}

/** Called on every change of any job (useSyncExternalStore). Returns the unsubscribe. */
export function subscribeImageJobs(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/**
 * The card shown for this request says where its end goes. Called on every
 * render (the newest handler wins) and never removed on unmount: the end of a
 * drawing must reach the conversation even when no card is on screen anymore.
 * A job that already ended and was never told is told now.
 */
export function setImageJobSink(id: number, sink: (job: EndedImageJob) => void): void {
  sinks.set(id, sink);
  trim(sinks);
  const job = jobs.get(id);
  if (job && job.at !== 'drawing') deliver(id, job);
}

/** The card ended before any drawing (no door ready, doors unreadable). Told like a failed drawing. */
export function failImageJob(id: number, error: string): void {
  if (jobs.has(id)) return;
  set(id, { at: 'failed', error });
}

/** The person said no on the card. Kept, so a remounted card shows it instead of the question. */
export function refuseImageJob(id: number): void {
  if (jobs.has(id)) return;
  set(id, { at: 'refused' });
}

/** The picture at `path` as a data URL, bounded in time (rule 9: every async call has a deadline). */
export async function readPictureData(path: string): Promise<{ success: boolean; data?: string; error?: string }> {
  try {
    return await withDeadlineCode(window.mnemo.stickers.imageData(path), 'TIMEOUT', IPC_TIMEOUT_MS);
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Test hook. */
export function resetImageJobsForTests(): void { jobs.clear(); told.clear(); sinks.clear(); }

/**
 * Starts the drawing for this request id, once. A second call for the same id
 * returns without drawing: the id is the person's one click.
 */
export async function startImageJob(id: number, req: ImageJobRequest, doors: ImageJobDoors = window.mnemo.theia): Promise<void> {
  if (jobs.has(id)) return;
  const jobId = `chat-${id}`;
  set(id, { at: 'drawing', route: req.route, modelLabel: req.modelLabel, startedAt: Date.now(), pct: null });
  const off = doors.onProgress(p => {
    // Only this drawing's steps: the studio may be drawing in the same window.
    if (p.kind !== 'generate' || p.jobId !== jobId) return;
    const cur = jobs.get(id);
    if (cur?.at !== 'drawing') return;
    set(id, { ...cur, pct: Number.isFinite(p.pct) ? p.pct : cur.pct, ...(p.preview ? { preview: p.preview } : {}) });
  });
  try {
    const r = await withDeadlineCode(
      doors.generateImage({
        prompt: req.prompt,
        route: req.route,
        ...(req.model ? { model: req.model } : {}),
        jobId,
        // Only the local engine can show the picture forming; a cloud route answers in one piece.
        ...(req.route === 'local' ? { preview: true } : {}),
      }),
      'IMAGE_TIMEOUT',
      IMAGE_JOB_MAX_MS,
    );
    if (r.success && r.data) set(id, { at: 'done', route: req.route, model: r.data.model, path: r.data.path });
    else set(id, { at: 'failed', error: r.error ?? 'unknown' });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[image-job] drawing failed:', err);
    set(id, { at: 'failed', error });
  } finally {
    off();
  }
}
