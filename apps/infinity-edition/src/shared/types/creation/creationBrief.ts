// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationBrief.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One line of the conversation, as the screen holds it. */
export interface BriefTurn {
  role: 'assistant' | 'person';
  text: string;
}

export type BriefReply =
  | { type: 'question'; question: string; choices: string[] }
  | { type: 'final'; text: string };
