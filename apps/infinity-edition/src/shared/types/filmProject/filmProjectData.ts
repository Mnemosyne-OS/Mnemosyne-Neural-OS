// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/filmProject/filmProjectData.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { Review } from '../review/reviewStore';

/** A review that names no film yet, offered for the person to attach (never guessed). */
export interface UnlinkedReview {
  id: string;
  title: string;
  version: number;
  state: Review['state'];
  createdAt: number;
}
