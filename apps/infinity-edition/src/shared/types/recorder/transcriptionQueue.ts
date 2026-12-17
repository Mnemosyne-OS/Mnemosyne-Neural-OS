// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/transcriptionQueue.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type QueueItemState = 'waiting' | 'running' | 'done' | 'failed' | 'stopped';

export interface QueueItem {
  sessionId: string;
  modelId: string;
  state: QueueItemState;
  /** Audio to transcribe, in ms, or null when it could not be measured. */
  plannedMs: number | null;
  /** Why it failed. Present on `failed` only. */
  error?: string;
  /** The transcript was written into the batch's vault. */
  filed?: boolean;
  /** Transcribed, but could not be filed: the reason. The transcript is safe. */
  fileError?: string;
}

export interface QueueState {
  items: QueueItem[];
  /** ISO 8601 — identifies this run, and lets a screen dismiss it. */
  startedAt: string;
  /** From the stop gesture until the file in flight has ended. */
  stopping: boolean;
  /** Set once nothing is left to run. */
  ended?: {
    at: string;
    reason: 'done' | 'stopped' | 'fatal';
    /** The failure that ended it, for `fatal`. */
    error?: string;
  };
}

export interface QueueEvent { queue: QueueState | null }
