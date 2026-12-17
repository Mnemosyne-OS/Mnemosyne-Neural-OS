// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/voiceprintHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/**
 * The install in flight.
 *
 * 🎭 Every event carries the whole state and the renderer replaces it, so a
 * window that opened halfway through shows the same thing as the one that
 * started it.
 */
export interface VoiceModelJob {
  have: number;
  /** 0 when the size could not be learned — the screen then shows bytes, not a bar. */
  total: number;
  /** Set once it stops for any reason other than success. */
  stoppedAt?: number;
}
