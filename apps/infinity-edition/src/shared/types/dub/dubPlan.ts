// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/dub/dubPlan.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One timed piece of text, in seconds from the start of the media. */
export interface TimedText {
  start: number;
  end: number;
  text: string;
  /**
   * Who says it, when the live dub tells people apart (doc 217 §14): 0 for
   * the first person heard, 1 for the next. Absent everywhere else. Two
   * segments of different people are never joined into one line.
   */
  speaker?: number;
}

/** A line to dub: one or more transcript segments spoken as one unit. */
export interface DubLine extends TimedText {
  /** Position in the line list, 0-based. Placements and clip lengths are keyed on it. */
  index: number;
  /**
   * The latest the dubbed clip may end: the next line's start minus the guard
   * (never before this line's own end), or the media's end for the last line
   * when that end is known, else the line's own end.
   */
  slotEnd: number;
}

/** Where one clip goes and at what tempo, or why it has no place. */
export type Fit =
  | { kind: 'fits'; at: number; tempo: 1; endsAt: number }
  | { kind: 'faster'; at: number; tempo: number; endsAt: number }
  | {
      kind: 'too-long';
      at: number;
      /** The capped tempo it would play at. */
      tempo: number;
      endsAt: number;
      /** Seconds past `slotEnd` at the capped tempo. */
      overflowS: number;
      /** The tempo it would need to fit; null when the slot has no length at all. */
      neededTempo: number | null;
    }
  | { kind: 'unmeasured' };
