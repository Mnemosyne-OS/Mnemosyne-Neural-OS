// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/recorderHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { Batch } from '../recorder/batches';
import type { LiveState } from '../recorder/liveTranscript';
import type { ActiveSessionView, SessionSummary } from '../recorder/recorderSession';
import type { Transcript } from '../recorder/transcript';
import type { TranscribeJob, TranscribeReadiness } from '../recorder/transcription';
import type { QueueState } from '../recorder/transcriptionQueue';

export interface RecorderCapabilities {
  /** Whether the other side of a call can be captured on this machine. */
  systemAudio: boolean;
  /**
   * Why not, when not. The UI turns this into its own sentence — refusals
   * with different next steps must not read as one.
   *  - `unsupported-platform`: this OS cannot do it at all.
   *  - `needs-macos-13`: the Mac is older than ScreenCaptureKit.
   */
  systemAudioReason?: 'unsupported-platform' | 'needs-macos-13';
  platform: NodeJS.Platform;
  /** Where sessions are written, shown so the human can find their files. */
  dir: string;
}

/** A row in the list: a session, plus whether it already has a transcript. */
export interface RecorderSessionRow extends SessionSummary {
  /** A `transcript.json` exists next to the audio. Its readability is a
   *  separate question, answered by `recorder:transcript` (3 outcomes). */
  transcript: boolean;
}

export interface RecorderListData {
  sessions: RecorderSessionRow[];
  active: ActiveSessionView | null;
  /** The transcription in flight, or null — so a window that mounted midway
   *  shows the same progress as the one that started it. */
  transcribing: TranscribeJob | null;
  readiness: TranscribeReadiness;
  /** The live view of the recording in flight (doc 154 lot 9), or null. */
  live: LiveState | null;
  /** Every batch of imported files (doc 112 §13). */
  batches: Batch[];
  /**
   * The batch file exists and does not parse. 🎭 Said, never shown as « no
   * batch »: the sessions still name their batch, and the screen must not
   * pretend those batches never existed.
   */
  batchesUnreadable: boolean;
  /** The transcription line, running or just ended, or null. */
  queue: QueueState | null;
}

/** Import progress, pushed WHOLE on `recorder:importEvent`; null when it ends. */
export interface ImportProgress {
  /** Files handled so far, imported or refused. */
  done: number;
  total: number;
  /** The file being decoded now. */
  name: string;
  /**
   * Every refusal so far. 🚨 The ones that need no decoding (not audio, not
   * there) are in the FIRST event: somebody who dropped thirty interviews and
   * a PDF hears about the PDF now, not when the thirtieth file is done.
   */
  failed: { name: string; error: string }[];
}

/** One session's answer to `recorder:deleteAudio`. */
export interface AudioRemovalResult {
  id: string;
  ok: boolean;
  /** Why not: NOT_FOUND, BROKEN_MANIFEST, MUSIC_TAKE, IS_RECORDING, TRANSCRIBING, NO_AUDIO,
   *  NO_TRANSCRIPT, TRANSCRIPT_UNREADABLE, PARTIAL, or the file system's own. */
  error?: string;
  /** Measured before deleting. Present on success and on a partial removal. */
  freedBytes?: number;
}

/** One session's answer to a folder move (doc 112 §18). */
export interface FolderMoveResult {
  id: string;
  ok: boolean;
  /** Why not: NOT_FOUND, BROKEN_MANIFEST, IS_RECORDING, or the file system's own. */
  error?: string;
}

/** What `recorder:folders` is asked. One channel, three gestures. */
export type FolderRequest =
  | { op: 'create'; name?: string }
  | { op: 'move'; ids: string[]; folderId: string | null }
  | { op: 'delete'; id: string };

/** What `recorder:import` answers: per file, never one verdict. */
export interface ImportResult {
  imported: string[];
  failed: { name: string; error: string }[];
  /** Folders that held more than the cap: the files past it were not imported. */
  truncated: { name: string; kept: number; found: number }[];
  /** Files were imported but the batch could not be written: why. */
  batchError: string | null;
}

/** What `recorder:transcript` answers. Three states, never a boolean. */
export type TranscriptResult =
  | { state: 'none' }
  | { state: 'unreadable' }
  | { state: 'ok'; transcript: Transcript };
