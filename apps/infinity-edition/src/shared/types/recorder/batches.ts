// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/batches.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** The vault a batch files into. Both parts or none: a name alone points nowhere. */
export interface BatchVault {
  workspaceId: string;
  /** As the picker showed it when it was chosen, for the row. */
  name: string;
}

/**
 * The words a filed transcript is written with.
 *
 * Main has no `t()`, so they come from the renderer with the gesture that
 * chose the vault, in the language the person was using then. A table of
 * strings in main would be a second set of translations that drifts.
 */
export interface DocumentLabels {
  me: string;
  them: string;
  solo: string;
  /** A line measured as the enrolled voice. */
  owner: string;
  /** A line measured as somebody else's voice. */
  other: string;
}

export interface Batch {
  id: string;
  /** ISO 8601. */
  createdAt: string;
  /**
   * A name, when there is one: typed by a human, or the folder the files came
   * from. 🎭 Absent otherwise, never invented: the screen shows the date.
   */
  name?: string;
  vault?: BatchVault;
  labels?: DocumentLabels;
}
