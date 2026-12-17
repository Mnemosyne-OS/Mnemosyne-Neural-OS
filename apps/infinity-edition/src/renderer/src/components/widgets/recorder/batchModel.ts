// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * batchModel — how the list of recordings reads once some of them are batches.
 *
 * Pure, no React (doc 112 §13). The rules worth pinning in a test live here:
 * a batch shows where its files are in time, a session whose batch is unknown
 * stays visible, and the line never reports a total it did not measure.
 *
 * @module widgets/recorder/batchModel
 */
import { formatStartedAt, sessionBytes, sessionDurationMs } from './recorderModel';

/** One row of the list: a session on its own, or a batch with its files. */
export type ListRow =
  | { kind: 'session'; session: RecordingSession }
  | { kind: 'batch'; batch: RecorderBatch; sessions: RecordingSession[] };

/** Natural order on the original file name, so « 2 » comes before « 10 ». */
const byFileName = (a: RecordingSession, b: RecordingSession): number =>
  (a.imported?.name ?? a.label ?? a.id)
    .localeCompare(b.imported?.name ?? b.label ?? b.id, undefined, { numeric: true, sensitivity: 'base' });

/**
 * The list, with each batch folded into one row.
 *
 * A batch takes the place of its NEWEST file (sessions arrive newest first),
 * so it sits in the list where it happened. A batch with no file at all (a
 * folder made by hand, or emptied by moves) leads the list, newest first. Inside it, files read in the order
 * they had on disk, not in the order they happened to finish decoding.
 *
 * 🎭 A session whose batch id matches no batch (a batch file that went bad, a
 * hand edit) is listed on its own rather than hidden: an hour of audio must
 * never disappear because a 300-byte file did.
 */
export function groupSessions(
  sessions: readonly RecordingSession[],
  batches: readonly RecorderBatch[],
): ListRow[] {
  const byId = new Map(batches.map(b => [b.id, b]));
  const members = new Map<string, RecordingSession[]>();
  for (const s of sessions) {
    if (!s.batch || !byId.has(s.batch)) continue;
    const list = members.get(s.batch) ?? [];
    list.push(s);
    members.set(s.batch, list);
  }
  const rows: ListRow[] = [];
  const placed = new Set<string>();
  for (const s of sessions) {
    const batch = s.batch ? byId.get(s.batch) : undefined;
    if (!batch) { rows.push({ kind: 'session', session: s }); continue; }
    if (placed.has(batch.id)) continue;
    placed.add(batch.id);
    rows.push({ kind: 'batch', batch, sessions: [...(members.get(batch.id) ?? [])].sort(byFileName) });
  }
  // 🚨 An EMPTY folder has no newest file to stand in for, and without this it
  // would exist on disk and nowhere on screen: a folder made by hand would
  // vanish the moment it was made (doc 112 §18). They lead the list, newest
  // first: an empty folder is something about to be filled.
  const empty: ListRow[] = batches
    .filter(b => !members.has(b.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(batch => ({ kind: 'batch', batch, sessions: [] }));
  return [...empty, ...rows];
}

// ── Folders: what a drag carries and where it lands (doc 112 §18) ──────────

/**
 * The drop target that means « outside every folder ». Never a batch id:
 * those are 4 to 32 hex characters, and this is not hex.
 */
export const ROOT_FOLDER = '__root__';

/** The attribute every drop target carries, read under the pointer by the drag. */
export const FOLDER_ATTR = 'data-rec-folder';

/**
 * Props that make an element a drop target. An EMPTY id is a target that takes
 * nothing: a drop there changes no folder (a search result, the sidebar's gaps).
 * One spelling of the attribute: a renamed literal in one place would kill
 * every drop without a single failing test in the file that holds it.
 */
export function folderTarget(id: string): Record<string, string> {
  return { [FOLDER_ATTR]: id };
}

/** A folder's name, or its date when nobody named it (🎭 never an invented name). */
export function folderTitle(
  batch: RecorderBatch,
  t: (key: string, params?: Record<string, string>) => string,
  lang: string,
): string {
  return batch.name || t('recorder.batch.untitled', { date: formatStartedAt(batch.createdAt, lang) });
}

/** Folders in the natural order of what the sidebar prints: « Épisode 2 » before « Épisode 10 ». */
export function sortFoldersByTitle(
  batches: readonly RecorderBatch[],
  titleOf: (batch: RecorderBatch) => string,
): RecorderBatch[] {
  return [...batches].sort((a, b) =>
    titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * The type a dragged recording carries. 🚨 Not `text/plain`: a recording let go
 * over the board outside this window must not reach the canvas capture flow,
 * which reads plain text as something to keep.
 */
export const RECORDING_MIME = 'application/x-mnemo-recording';

/** The folder a session belongs to, or null — 🎭 a dead batch id counts as none, as in `groupSessions`. */
export function folderOf(session: RecordingSession, known: ReadonlySet<string>): string | null {
  return session.batch && known.has(session.batch) ? session.batch : null;
}

/** The sessions of one folder (`null` = outside every folder), in list order. */
export function sessionsIn(
  sessions: readonly RecordingSession[],
  folderId: string | null,
  known: ReadonlySet<string>,
): RecordingSession[] {
  const out = sessions.filter(s => folderOf(s, known) === folderId);
  return folderId === null ? out : out.sort(byFileName);
}

/**
 * What one drag carries. Dragging a SELECTED recording carries the whole
 * selection: thirty interviews are not moved one by one. A recording that is
 * not selected travels alone, whatever else is selected.
 */
export function dragIdsFor(sessionId: string, selected: ReadonlySet<string>): string[] {
  return selected.has(sessionId) && selected.size > 1 ? [...selected] : [sessionId];
}

/**
 * The ids a move would actually change. A drop on the folder a recording is
 * already in is no gesture at all, and asking main to rewrite it anyway would
 * report a « moved » nobody saw happen.
 */
export function idsThatMove(
  ids: readonly string[],
  sessions: readonly RecordingSession[],
  folderId: string | null,
  known: ReadonlySet<string>,
): string[] {
  const byId = new Map(sessions.map(s => [s.id, s]));
  return ids.filter((id) => {
    const s = byId.get(id);
    return !!s && !s.broken && folderOf(s, known) !== folderId;
  });
}

export interface BatchStats {
  files: number;
  /** Files with a transcript on disk. */
  transcribed: number;
  /** Sessions still to transcribe, in list order. Broken ones are never offered. */
  remaining: string[];
  /** Summed length, or null when ANY file's length is unknown (never a partial sum). */
  durationMs: number | null;
  /** Summed size on disk, or null when any is unknown. */
  bytes: number | null;
}

/** What a batch's header says about it. */
export function batchStats(sessions: readonly RecordingSession[]): BatchStats {
  let durationMs: number | null = 0;
  let bytes: number | null = 0;
  const remaining: string[] = [];
  let transcribed = 0;
  for (const s of sessions) {
    if (s.transcript) transcribed++;
    else if (!s.broken) remaining.push(s.id);
    const d = sessionDurationMs(s);
    durationMs = durationMs === null || d === null ? null : durationMs + d;
    const b = sessionBytes(s);
    bytes = bytes === null || b === null ? null : bytes + b;
  }
  return {
    files: sessions.length, transcribed, remaining,
    durationMs: sessions.length ? durationMs : null,
    bytes: sessions.length ? bytes : null,
  };
}

export interface QueueProgress {
  /** 1-based position of the file running now, or null between two files. */
  position: number | null;
  total: number;
  done: number;
  failed: number;
  /** Files that were not reached because the line stopped. */
  stopped: number;
  /** Transcribed but not filed into the vault. */
  unfiled: number;
  /**
   * Audio left to transcribe, in ms: the waiting files plus what is left of
   * the running one. 🎭 Null as soon as one of them has an unmeasured length:
   * a remainder that leaves a file out says the line is nearer the end than it
   * is.
   */
  remainingMs: number | null;
}

/** The line, read for one sentence. `job` is the transcription in flight, if any. */
export function queueProgress(
  queue: RecorderQueueState,
  job: Pick<TranscribeJob, 'sessionId' | 'doneMs'> | null,
): QueueProgress {
  let remainingMs: number | null = 0;
  let position: number | null = null;
  let done = 0; let failed = 0; let stopped = 0; let unfiled = 0;
  for (const [i, item] of queue.items.entries()) {
    if (item.state === 'done') { done++; if (item.fileError) unfiled++; }
    if (item.state === 'failed') failed++;
    if (item.state === 'stopped') stopped++;
    if (item.state === 'running') position = i + 1;
    if (item.state !== 'waiting' && item.state !== 'running') continue;
    if (remainingMs === null || item.plannedMs === null) { remainingMs = null; continue; }
    const spent = item.state === 'running' && job?.sessionId === item.sessionId ? job.doneMs : 0;
    remainingMs += Math.max(0, item.plannedMs - spent);
  }
  return { position, total: queue.items.length, done, failed, stopped, unfiled, remainingMs };
}

/** The line's item for one session, so a row can say « waiting » or why it failed. */
export function queueItemFor(queue: RecorderQueueState | null, sessionId: string): RecorderQueueItem | null {
  if (!queue) return null;
  // The LAST entry: a session put on the line twice across runs shows its latest fate.
  return queue.items.findLast(i => i.sessionId === sessionId) ?? null;
}
