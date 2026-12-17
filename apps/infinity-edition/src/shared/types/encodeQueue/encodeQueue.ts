// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/encodeQueue/encodeQueue.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { FilmEncoder, SizePlan } from '../models/ffmpegRuntime';

export type EncodeState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface EncodeJob {
  id: string;
  reviewId: string;
  title: string;
  /** The review's file, as main stored it when the job was added. */
  source: string;
  targetMB: number;
  /** The person's ceiling on the height, or null for the automatic plan. */
  maxHeight: number | null;
  createdAt: number;
  state: EncodeState;
  /** The try under way or last made (1..MAX_ATTEMPTS); 0 before the first. */
  attempt: number;
  /** Times the app found it interrupted (machine off) and started it again. */
  resumes?: number;
  plan?: SizePlan;
  encoder?: FilmEncoder;
  /** The source's length and short side (its "p"), read once. */
  seconds?: number;
  sourceHeight?: number;
  /** When the current try started (epoch ms). */
  startedAt?: number;
  finishedAt?: number;
  /** The detached ffmpeg of the current try. */
  pid?: number;
  /** 0..1 of the current try. */
  progress?: number;
  /** Seconds left, once measured. */
  etaSeconds?: number;
  /** ffmpeg's speed (2.4 = 2.4× real time). */
  speed?: number;
  /** The copy, next to its source, once done. */
  out?: string;
  bytes?: number;
  /** Done, but still above the size asked after the last try. */
  over?: true;
  error?: string;
  /** The smallest size that would work, when the size asked is too small. */
  minMB?: number;
}
