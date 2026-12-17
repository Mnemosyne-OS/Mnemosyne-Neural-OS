// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/noteFilm/noteFilmService.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { NoteFilmDesign } from '../../noteFilm/noteFilmFormat';
import type { AvatarFilmJobView } from '../avatarFilm/avatarFilmModel';
import type { NoteFilmJobView } from './noteFilmRunner';
import type { ScriptRoute } from './noteFilmWriter';

export interface NoteFilmEnv {
  platform: string;
  /** The film tools are installed (Settings › Video). */
  ffmpeg: boolean;
  local: { model: string | null; ready: boolean; contextTokens: number | null };
  cloud: { provider: string | null; model: string | null };
  /** The app's model may write the script (`feature.videoNoteScript`); filled by the window's channel. */
  scriptLicensed?: boolean;
}

export interface SourceView {
  label: string;
  vaultRoot: string;
  notes: Array<{ path: string; title: string; chars: number }>;
  chars: number;
  links: number;
  images: number;
  /** The names a script may use: the review offers them instead of free text. */
  linkNames: string[];
  imageNames: string[];
  /** The characters each route may read: over it, the source is refused before any model call. */
  budget: { local: number; cloud: number };
}

/**
 * An agent's film whose script the app's model is still writing (`compose`
 * without a script). Once the film starts, `status` answers the film's own
 * job, with `composeId` naming this record.
 */
export interface ComposeView {
  id: string;
  design: NoteFilmDesign;
  state: 'script' | 'failed';
  route: ScriptRoute;
  error: string | null;
  startedAt: number;
  endedAt: number | null;
}

export type NoteFilmJob =
  | ({ design: 'velvet'; composeId?: string } & NoteFilmJobView)
  | ({ design: 'avatar'; composeId?: string } & AvatarFilmJobView)
  | ComposeView;
