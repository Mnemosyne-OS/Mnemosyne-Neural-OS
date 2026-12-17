// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/review/reviewTranscriptJob.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { KeptTranscript } from './reviewTranscript';

export type TranscribeError = 'NO_MODEL' | 'VOICE_ACTIVE' | 'BUSY' | 'NOT_A_FILE' | 'EMPTY' | 'FAILED' | 'CANCELLED';

/** What the panel is told about a version's transcript. */
export type TranscriptState =
  | { state: 'none' }
  | { state: 'running'; atS: number | null; totalS: number | null }
  | { state: 'ready' | 'stale'; transcript: KeptTranscript }
  | { state: 'failed'; error: TranscribeError };
