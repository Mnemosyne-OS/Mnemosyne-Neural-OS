// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/filmProject/filmProjectStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export interface FilmProject {
  id: string;
  dir: string;
  title: string;
  addedAt: number;
  /** `YYYY-MM-DD`: the day the person plans to publish it (doc 282 §12.2); absent = not planned. */
  publishAt?: string;
}
