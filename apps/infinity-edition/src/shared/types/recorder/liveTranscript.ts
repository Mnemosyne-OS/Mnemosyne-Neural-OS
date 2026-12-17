// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/liveTranscript.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { LiveTopic } from './liveTopics';
import type { LiveLine } from './liveWindow';
import type { TrackName } from './recorderSession';

export type LivePhase = 'starting' | 'live' | 'paused' | 'unavailable' | 'failed';

/** One live line, with the track it was heard on. */
export interface LiveTrackLine extends LiveLine {
  track: TrackName;
}

/** Everything the card needs. Every event carries ALL of it; a renderer replaces, never reconciles. */
export interface LiveState {
  sessionId: string;
  phase: LivePhase;
  /** Why it is paused: the orb listens, or another job holds the engine. */
  pause: 'voice' | 'busy' | null;
  /** Why it cannot run at all. */
  reason: 'NO_ENGINE' | 'NO_MODEL' | null;
  /** The last failure, as the sidecar named it. */
  error: string | null;
  modelId: string | null;
  /** 'cuda' | 'cpu', or '' until the sidecar said. */
  device: string;
  /** ISO — when the live view was started. */
  startedAt: string;
  /** The newest settled lines, oldest first. */
  lines: LiveTrackLine[];
  /** What each track is still saying, not settled. */
  pending: LiveTrackLine[];
  /**
   * Audio received and not yet settled, in ms, the worst track. Null until a
   * track has audio to measure.
   */
  lagMs: number | null;
  /** The lag is past `BEHIND_MS`: the card says « en retard de N s » instead of « en direct ». */
  behind: boolean;
  /** Audio the live view jumped over because it fell too far behind. */
  skippedMs: number;
  topics: LiveTopic[];
}
