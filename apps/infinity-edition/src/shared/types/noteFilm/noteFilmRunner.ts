// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/noteFilm/noteFilmRunner.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { Aspect } from '../avatarFilm/avatarFilmModel';

export type NoteFilmState = 'voice' | 'frames' | 'encoding' | 'done' | 'failed';

export interface NoteFilmJobView {
  id: string;
  design: 'velvet';
  state: NoteFilmState;
  title: string;
  label: string;
  aspect: Aspect;
  scenes: number;
  scenesSpoken: number;
  framesDone: number;
  frames: number | null;
  voice: { engine: string; clone: string | null } | null;
  seconds: number | null;
  estimateSeconds: number | null;
  path: string | null;
  scriptPath: string | null;
  error: string | null;
  startedAt: number;
  endedAt: number | null;
}
