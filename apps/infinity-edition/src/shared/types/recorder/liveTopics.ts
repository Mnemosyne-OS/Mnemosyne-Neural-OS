// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/liveTopics.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type TopicKind = 'name' | 'acronym' | 'product' | 'number';

export interface LiveTopic {
  /** As it was heard (the first spelling), for the pill and the search. */
  text: string;
  /** How many times it came back in the settled lines. */
  count: number;
  kind: TopicKind;
}
