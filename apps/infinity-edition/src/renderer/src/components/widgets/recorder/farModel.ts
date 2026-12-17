// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * farModel — what the Recorder's far view reads off the library (doc 112 §17.2).
 *
 * Two answers, both pure: the few newest recordings the far view offers to
 * open in one click, and how much conversation was transcribed this year.
 *
 * @module widgets/recorder/farModel
 */
import { sessionDurationMs } from './recorderModel';

/** How many recordings the far view offers, at most. */
export const FAR_RECENT_MAX = 5;

/** Where a press from afar opens a recording: its thread, its summary page, or its tasks. */
export type FarOpenTarget = 'thread' | 'summary' | 'tasks';

/** Epoch ms of a start date; an unreadable one sorts after every readable one. */
function startedMs(s: Pick<RecordingSession, 'startedAt'>): number {
  const ms = Date.parse(s.startedAt);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

/**
 * The newest recordings first, at most `max`.
 *
 * A broken one is left out: its manifest could not be read, so there is no
 * name, no length and nothing to open from afar. Sorted here, never trusted to
 * arrive sorted: the list main returns is ordered by its own reading of the
 * folder.
 */
export function recentSessions(sessions: readonly RecordingSession[], max: number = FAR_RECENT_MAX): RecordingSession[] {
  return sessions
    .filter(s => !s.broken)
    .slice()
    .sort((a, b) => (startedMs(b) - startedMs(a)) || 0)
    .slice(0, Math.max(0, max));
}

/** How long the transcribed conversations of one calendar year last. */
export interface YearSpan {
  year: number;
  ms: number;
  /** At least one transcribed recording of that year has no measured length: the sum is a floor. */
  partial: boolean;
}

/**
 * The length of every recording transcribed this calendar year (the year of
 * `now`, local time), summed.
 *
 * 🎭 null when no transcribed recording of the year has a measured length:
 * the far view then draws nothing, never « 0 min » for a length nobody
 * measured. A recording whose length is unknown makes the sum a floor
 * (`partial`), drawn with « ≥ » like the library's disk figure.
 */
export function transcribedInYear(sessions: readonly RecordingSession[], now: number): YearSpan | null {
  const year = new Date(now).getFullYear();
  let ms = 0;
  let measured = 0;
  let partial = false;
  for (const s of sessions) {
    if (!s.transcript || s.broken) continue;
    const at = new Date(s.startedAt);
    if (Number.isNaN(at.getTime()) || at.getFullYear() !== year) continue;
    const d = sessionDurationMs(s);
    if (d === null) { partial = true; continue; }
    ms += d;
    measured++;
  }
  return measured === 0 ? null : { year, ms, partial };
}

/** A length said in hours and minutes: which words, and the numbers they carry. */
export type SpanWords =
  | { key: 'recorder.far.spanHm'; h: number; m: number }
  | { key: 'recorder.far.spanH'; h: number }
  | { key: 'recorder.far.spanM'; m: number }
  | { key: 'recorder.far.spanUnder' };

/**
 * A length in whole minutes, rounded, then split into hours and minutes.
 * Anything above zero that rounds to no minute is « < 1 min », never « 0 min ».
 */
export function spanWords(ms: number): SpanWords {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  if (minutes === 0) return { key: 'recorder.far.spanUnder' };
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return { key: 'recorder.far.spanM', m };
  return m === 0 ? { key: 'recorder.far.spanH', h } : { key: 'recorder.far.spanHm', h, m };
}
