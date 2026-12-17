// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * fileJob — the validated plan, carried out: each subject gets its folder and
 * its sub-vault, and the files MOVE there, 8 per call, under one receipt
 * (doc 164 §5.1, lot 2).
 *
 * - A subject whose folder cannot be made (a name Windows refuses, a folder
 *   another vault reads) keeps its files where they were, with the reason;
 *   the other subjects go on.
 * - Stop is heard between two chunks: what moved stays moved and is on the
 *   receipt, the rest stays where it was, and the result says « stopped ».
 * - A file she left « not placed » never moves.
 * - 🚨 The receipt id is chosen HERE, before the first chunk, and sent with
 *   every chunk. A chunk that passes its deadline may still be moved by main,
 *   which writes each move on that receipt BEFORE making it: the undo works
 *   by that id whatever this side heard, so a late chunk is « unknown »
 *   (`reason: 'unknown'`), never « failed », and the undo stays offered.
 *
 * The bridge calls are injected, so the whole job runs in a test.
 *
 * @module lib/scenarios/fileJob
 */
import type { PlanRow } from './scenarioRun';
import { dateFolderName, joinPath } from './courseVaults';

/** Files per move call: main refuses more (FILING_CHUNK in scenarioFilingHandlers). */
export const FILE_CHUNK = 8;
/** A chunk of 8 moves may cross drives (a copy): longer than the 15 s default, still bounded (rule 9). */
export const MOVE_CHUNK_TIMEOUT_MS = 120_000;
/** An undo moves every file of the evening back: bounded, longer than the 15 s default (rule 9). */
export const UNDO_TIMEOUT_MS = 120_000;

/**
 * Why a file stayed: main's four reasons, plus `subject-failed` (its folder
 * could not be made), `stopped` (she stopped before its chunk), and `unknown`
 * (its chunk passed the deadline: main may have moved it, the undo knows).
 */
export type FileLeftReason = 'missing' | 'not-a-file' | 'cloud' | 'failed' | 'subject-failed' | 'stopped' | 'unknown';

export interface FileJobResult {
  /** The receipt the chunks were sent under; null when no chunk was sent. */
  receiptId: string | null;
  moved: Array<{ from: string; to: string; subject: string }>;
  left: Array<{ path: string; reason: FileLeftReason; error?: string }>;
  /** The subjects whose sub-vault this job created. */
  created: string[];
  /** A subject whose folder could not be made, with the bridge's words. */
  subjectErrors: Array<{ subject: string; error: string }>;
  /** Files she left « not placed »: they stay where they are. */
  unplaced: number;
  cloud: 'checked' | 'unchecked';
  stopped: boolean;
}

export interface FileJobProgress {
  done: number;
  total: number;
  /** The subject being filed, or null between two. */
  subject: string | null;
}

export interface FileJobDeps {
  ensureParent: () => Promise<{ id: string; absolutePath: string }>;
  ensureSubject: (subject: string, parent: { id: string; absolutePath: string }) => Promise<{ folder: string; created: boolean }>;
  move: (files: string[], destDir: string, receiptId: string) => Promise<ScenarioFilingResult<ScenarioFilingMoved>>;
  newReceiptId: () => string;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The plan's rows grouped by subject, in the order she sees them; « not placed » rows apart. */
export function groupBySubject(rows: readonly PlanRow[]): { bySubject: Map<string, string[]>; unplaced: number } {
  const bySubject = new Map<string, string[]>();
  let unplaced = 0;
  for (const r of rows) {
    if (!r.topic) { unplaced += 1; continue; }
    const list = bySubject.get(r.topic) ?? [];
    list.push(r.path);
    bySubject.set(r.topic, list);
  }
  return { bySubject, unplaced };
}

/** True when the receipt may hold a move: something moved, or a chunk's fate is unknown. */
export function canUndoFiling(result: FileJobResult): boolean {
  return result.receiptId !== null && (result.moved.length > 0 || result.left.some(l => l.reason === 'unknown'));
}

/**
 * Carries out the plan, subject by subject, chunk by chunk. Never throws: a
 * failure is a reason on the files it touched.
 */
export async function runFileJob(
  rows: readonly PlanRow[],
  opts: { date: Date; deps: FileJobDeps; onProgress?: (p: FileJobProgress) => void; shouldStop?: () => boolean },
): Promise<FileJobResult> {
  const { bySubject, unplaced } = groupBySubject(rows);
  const total = [...bySubject.values()].reduce((n, l) => n + l.length, 0);
  const result: FileJobResult = {
    receiptId: null, moved: [], left: [], created: [], subjectErrors: [], unplaced, cloud: 'checked', stopped: false,
  };
  const job: FileJobRun = { opts, result, total, done: 0, receiptId: '' };
  report(job, null);
  if (total === 0) return result;
  job.receiptId = opts.deps.newReceiptId();

  let parent: { id: string; absolutePath: string };
  try {
    parent = await opts.deps.ensureParent();
  } catch (err) {
    // Without COURS no subject can exist: every file stays, said once per subject.
    for (const [subject, files] of bySubject) failSubject(result, subject, files, err);
    return result;
  }

  for (const [subject, files] of bySubject) {
    if (opts.shouldStop?.()) {
      result.stopped = true;
      for (const p of files) result.left.push({ path: p, reason: 'stopped' });
      continue;
    }
    await fileSubject(job, subject, files, parent);
  }
  report(job, null);
  return result;
}

/** What the steps of {@link runFileJob} share: the options, the result being built, and the count done. */
interface FileJobRun {
  opts: { date: Date; deps: FileJobDeps; onProgress?: (p: FileJobProgress) => void; shouldStop?: () => boolean };
  result: FileJobResult;
  total: number;
  done: number;
  /** Chosen before the first chunk, sent with every chunk. */
  receiptId: string;
}

/** Tells the caller how far the job is, on the subject at hand (null: none). */
function report(job: FileJobRun, subject: string | null): void {
  job.opts.onProgress?.({ done: job.done, total: job.total, subject });
}

/** A subject whose folder could not be made: every file of it stays, with the reason. */
function failSubject(result: FileJobResult, subject: string, files: readonly string[], err: unknown): void {
  result.subjectErrors.push({ subject, error: errorText(err) });
  for (const p of files) result.left.push({ path: p, reason: 'subject-failed', error: errorText(err) });
}

/** One subject: its folder, then its files chunk by chunk, stop heard between two chunks. */
async function fileSubject(job: FileJobRun, subject: string, files: readonly string[], parent: { id: string; absolutePath: string }): Promise<void> {
  const { opts, result } = job;
  report(job, subject);
  let folder: string;
  try {
    const made = await opts.deps.ensureSubject(subject, parent);
    folder = made.folder;
    if (made.created) result.created.push(subject);
  } catch (err) {
    failSubject(result, subject, files, err);
    job.done += files.length;
    report(job, subject);
    return;
  }
  const destDir = joinPath(folder, dateFolderName(opts.date));
  for (let i = 0; i < files.length; i += FILE_CHUNK) {
    const chunk = files.slice(i, i + FILE_CHUNK);
    if (opts.shouldStop?.()) {
      result.stopped = true;
      for (const p of files.slice(i)) result.left.push({ path: p, reason: 'stopped' });
      break;
    }
    result.receiptId = job.receiptId;
    await moveChunk(job, chunk, destDir, subject);
    job.done += chunk.length;
    report(job, subject);
  }
}

/** One move call: what moved, what stayed and why; a chunk past its deadline is « unknown ». */
async function moveChunk(job: FileJobRun, chunk: string[], destDir: string, subject: string): Promise<void> {
  const { result } = job;
  try {
    const res = await job.opts.deps.move(chunk, destDir, job.receiptId);
    // A refusal may carry what DID move (on the receipt): reported as moved, never as left.
    for (const m of res.data?.moved ?? []) result.moved.push({ from: m.from, to: m.to, subject });
    for (const l of res.data?.left ?? []) result.left.push({ path: l.path, reason: l.reason, ...(l.error ? { error: l.error } : {}) });
    if (res.success && res.data.cloud !== 'checked') result.cloud = 'unchecked';
    if (!res.success) {
      const moved = new Set(res.data?.moved?.map(m => m.from) ?? []);
      const said = new Set(res.data?.left?.map(l => l.path) ?? []);
      for (const p of chunk) if (!moved.has(p) && !said.has(p)) result.left.push({ path: p, reason: 'failed', error: res.error });
    }
  } catch (err) {
    // Past the deadline main may still move them, on this receipt: unknown, and the undo stays offered.
    for (const p of chunk) result.left.push({ path: p, reason: 'unknown', error: errorText(err) });
  }
}
