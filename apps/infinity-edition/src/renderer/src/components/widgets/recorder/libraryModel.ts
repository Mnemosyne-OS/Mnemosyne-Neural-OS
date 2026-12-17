// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * libraryModel — what the list of recordings says about each one, and how it
 * is sorted, with no React (doc 112 §14).
 *
 * One status per row, decided in one place: the row's pill, the filter chips
 * and the bulk bar all read it, so they cannot disagree about whether a file
 * still has to be transcribed.
 *
 * @module widgets/recorder/libraryModel
 */
import { fold } from './transcriptModel';
import { sessionStatus } from './recorderModel';

/** The one fact a row's pill shows, most urgent first. */
export type RowStatus =
  | 'recording'      // the recording in flight
  | 'transcribing'   // a job is reading it now
  | 'queued'         // waiting on the line
  | 'failed'         // the line tried and failed, with a reason
  | 'transcribed'    // a transcript is on disk
  | 'pending'        // audio, no transcript yet
  | 'interrupted'    // nobody pressed stop
  | 'broken';        // the manifest does not parse

export interface RowContext {
  activeId: string | null;
  transcribingId: string | null;
  /** The line's last entry for this session, if any. */
  queueItem: RecorderQueueItem | null;
  /** The line is still running (an ended line's « waiting » means nothing). */
  queueLive: boolean;
}

export function rowStatus(s: RecordingSession, ctx: RowContext): RowStatus {
  if (s.broken) return 'broken';
  if (ctx.activeId === s.id) return 'recording';
  if (ctx.transcribingId === s.id) return 'transcribing';
  if (ctx.queueLive && ctx.queueItem?.state === 'waiting') return 'queued';
  if (s.transcript) return 'transcribed';
  if (ctx.queueItem?.state === 'failed') return 'failed';
  if (sessionStatus(s) === 'interrupted') return 'interrupted';
  return 'pending';
}

/** The audio is still on disk. Deleting it empties `tracks` (doc 112 §14). */
export function hasAudio(s: Pick<RecordingSession, 'tracks'>): boolean {
  return Object.values(s.tracks ?? {}).some(Boolean);
}

/** What the person can still DO with a row, decided once for the menu and the bulk bar. */
export function canTranscribe(s: RecordingSession, status: RowStatus): boolean {
  return hasAudio(s) && (status === 'pending' || status === 'failed' || status === 'transcribed'
    || status === 'interrupted');
}

/** The audio may go only when the words are safe: a transcript on disk, nothing reading it. */
export function canDeleteAudio(s: RecordingSession, status: RowStatus): boolean {
  return hasAudio(s) && !!s.transcript && status === 'transcribed';
}

export type LibraryFilter = 'all' | 'transcribed' | 'pending' | 'noAudio';
export const LIBRARY_FILTERS: readonly LibraryFilter[] = ['all', 'transcribed', 'pending', 'noAudio'];

export function matchesFilter(s: RecordingSession, status: RowStatus, filter: LibraryFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'transcribed': return status === 'transcribed';
    case 'pending': return status === 'pending' || status === 'failed' || status === 'queued'
      || status === 'transcribing' || status === 'interrupted';
    case 'noAudio': return !hasAudio(s) && !s.broken;
  }
}

/**
 * A row matches a search when every word typed is in its name, its original
 * file name or its batch's name. Folded (accents, case), so « reunion »
 * finds « Réunion ».
 */
export function matchesQuery(s: RecordingSession, query: string, batchName?: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold([s.label, s.imported?.name, batchName].filter(Boolean).join(' '));
  return words.every(w => hay.includes(w));
}

/** How many rows each chip would show, so a chip never promises an empty list. */
export function filterCounts(
  rows: readonly { s: RecordingSession; status: RowStatus }[],
): Record<LibraryFilter, number> {
  const out: Record<LibraryFilter, number> = { all: 0, transcribed: 0, pending: 0, noAudio: 0 };
  for (const { s, status } of rows) {
    for (const f of LIBRARY_FILTERS) if (matchesFilter(s, status, f)) out[f]++;
  }
  return out;
}

/**
 * Audio on disk across the list, in bytes, or null when NONE could be summed.
 *
 * 🎭 A partial sum is still said (most rows know their size), but a row whose
 * size is unknown does not count as zero — the caller shows « ≥ » then.
 */
export function audioOnDisk(sessions: readonly RecordingSession[]): { bytes: number; partial: boolean } | null {
  let bytes = 0; let known = 0; let unknown = 0;
  for (const s of sessions) {
    if (!hasAudio(s)) continue;
    const sizes = Object.values(s.tracks ?? {}).map(t => t?.bytes);
    if (sizes.every(b => typeof b === 'number' && b >= 0)) {
      bytes += sizes.reduce<number>((a, b) => a + (b ?? 0), 0);
      known++;
    } else unknown++;
  }
  if (known === 0) return unknown > 0 ? null : { bytes: 0, partial: false };
  return { bytes, partial: unknown > 0 };
}
