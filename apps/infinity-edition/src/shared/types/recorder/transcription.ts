// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/transcription.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { TrackName } from './recorderSession';
import type { TranscriptLine } from './transcript';

export interface TranscribeReadiness {
  /** The python sidecar (venv + server) is installed. */
  engineReady: boolean;
  /** Ids from TRANSCRIBE_MODEL_IDS whose weights are on disk. */
  models: string[];
}

export type TranscribePhase = 'loading' | 'transcribing' | 'identifying' | 'saving';

/** A running transcription, as the interface needs to draw it. */
export interface TranscribeJob {
  sessionId: string;
  phase: TranscribePhase;
  /** The track being transcribed, or null before the first one starts. */
  track: TrackName | null;
  /** Audio already transcribed, in ms, across every track of this session. */
  doneMs: number;
  /** Audio to transcribe in total, in ms, or null when it could not be measured. */
  totalMs: number | null;
  /** ISO 8601 — the interface runs its own clock off this, so it never freezes. */
  startedAt: string;
  /**
   * The last few lines heard, so the screen shows words instead of a bar.
   *
   * 🚨 A TAIL, never the transcript. It is bounded (`LIVE_TAIL_LINES`) and it
   * is in the order the WORK produced it: tracks are transcribed one after the
   * other, so a two-track conversation arrives here as one person's side and
   * then the other's. The conversation is assembled — interleaved by time —
   * only when every track is done, and only then does anything reach the disk.
   *
   * 🎭 Every event carries the whole tail; the renderer replaces it and never
   * reconciles, which is also why it must stay bounded.
   */
  tail: TranscriptLine[];
  /** 'cuda' | 'cpu', or '' until the sidecar has said. */
  device: string;
}

/** Every event carries the WHOLE state; a renderer replaces, never reconciles. */
export interface TranscribeEvent {
  job: TranscribeJob | null;
  /** Present only on the tick a job ends. */
  finished?: {
    sessionId: string;
    ok: boolean;
    /** 'CANCELLED' or the failure's message. Absent on success. */
    error?: string;
  };
}
