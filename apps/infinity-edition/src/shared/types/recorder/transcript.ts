// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/transcript.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { TrackName } from './recorderSession';

/** One timed line, attributed to the track it was recorded on. */
export interface TranscriptLine {
  track: TrackName;
  /** Milliseconds from the start of the recording. */
  startMs: number;
  endMs: number;
  text: string;
  /**
   * Whether the enrolled voice said this.
   *
   * 🎭 Absent is the normal case and means NOT MEASURED: nobody is enrolled,
   * the enrolment is not calibrated yet, the fingerprint model is not
   * installed, or the line was too short to see a voice in. It is never a
   * quiet "no" — a line that really was measured and really was somebody else
   * says so, with 'other'.
   */
  speaker?: 'owner' | 'near' | 'other';
}

export interface TranscriptTrackInfo {
  lines: number;
  /** Audio length the transcriber measured, in ms, or null if it reported none. */
  durationMs: number | null;
}

/** What `transcript.json` holds. */
export interface Transcript {
  version: 1;
  /** ISO 8601, when the transcription finished. */
  createdAt: string;
  /** The catalogue id of the model used, so a re-run can be compared. */
  model: string;
  /** 'cuda' | 'cpu' — what actually ran it, which is also why it took as long as it did. */
  device: string;
  /**
   * Detected language, or null.
   *
   * 🎭 Null is "nobody reported one", not "unknown language". The UI says the
   * difference; it must never print a language the transcriber did not name.
   */
  language: string | null;
  tracks: Partial<Record<TrackName, TranscriptTrackInfo>>;
  lines: TranscriptLine[];
}
