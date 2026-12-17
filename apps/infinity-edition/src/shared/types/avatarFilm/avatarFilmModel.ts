// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/avatarFilm/avatarFilmModel.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { PortraitShape } from '@mnemosyne_os/avatar/portraitIds';

export const ASPECTS = { '9:16': { width: 1080, height: 1920 }, '16:9': { width: 1920, height: 1080 } } as const;

export type Aspect = keyof typeof ASPECTS;

export type AvatarFilmState = 'voice' | 'frames' | 'encoding' | 'done' | 'failed';

/** What the agent reads about a job. */
export interface AvatarFilmJobView {
  id: string;
  state: AvatarFilmState;
  face: PortraitShape;
  aspect: Aspect;
  lines: number;
  /** Lines whose take is spoken, while `state` is `voice`. */
  linesSpoken: number;
  /** Frames drawn, while `state` is `frames`. */
  framesDone: number;
  frames: number | null;
  /** The voice that spoke, once the first take is done. */
  voice: { engine: string; clone: string | null } | null;
  /** The film's length, once the takes are timed. */
  seconds: number | null;
  /** Seconds the pictures are expected to take, once the film is known. */
  estimateSeconds: number | null;
  path: string | null;
  error: string | null;
  startedAt: number;
  endedAt: number | null;
}
