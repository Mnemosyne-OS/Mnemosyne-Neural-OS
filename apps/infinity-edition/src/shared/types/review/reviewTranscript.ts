// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/review/reviewTranscript.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export type TranscriptSource = 'agent' | 'srt' | 'whisper';

export interface KeptTranscript {
  source: TranscriptSource;
  /** Two letters, or null when nothing said it. */
  lang: string | null;
  text: string;
  /** The subtitle file it was read from (agent or beside the video). */
  from?: string;
  /** The video file it was read for, its size and date: stale when they no longer match. */
  file: string;
  size: number;
  mtimeMs: number;
  at: number;
}

/** The house templates and accents a thumbnail idea may name (the panel's thumbTemplates.ts draws them). */
export const IDEA_TEMPLATES = ['studio', 'band', 'center'] as const;

export const IDEA_ACCENTS = ['amber', 'teal', 'red', 'purple', 'green'] as const;

/**
 * One thumbnail idea of the thumbnail call (doc 244 §18): the picture to
 * draw, the words the picture model writes on it (§18.7), where they sit (a
 * template) and the accent of the key word.
 */
export interface KeptIdea {
  picture: string;
  words: string;
  template: typeof IDEA_TEMPLATES[number];
  accent: typeof IDEA_ACCENTS[number];
}

export interface KeptAssist {
  titles: string[];
  description: string;
  /** Ideas as one sentence each, from the single call of before doc 244 §18; empty since. */
  thumbs: string[];
  /** The ideas of the thumbnail call (doc 244 §18); empty when that call failed or was never made. */
  ideas: KeptIdea[];
  /** Who wrote them, as the model door named it. */
  model: string;
  /** The `at` of the transcript they were made from. */
  transcriptAt: number;
  at: number;
}
