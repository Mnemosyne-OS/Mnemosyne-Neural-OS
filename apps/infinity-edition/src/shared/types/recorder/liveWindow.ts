// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/liveWindow.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One live line. Milliseconds from the start of its track. */
export interface LiveLine {
  startMs: number;
  endMs: number;
  text: string;
  /**
   * A window boundary went through this line: the start of the live view
   * (the person clicked mid-sentence) or a window forced closed on a
   * monologue. Shown as cut, never as a whole utterance.
   */
  cut?: true;
}
