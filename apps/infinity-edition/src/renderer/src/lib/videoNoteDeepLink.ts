// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * videoNoteDeepLink — "make a video of this note" from outside the VideoNote
 * window (doc 245 §11.1): the explorer's right-click on a `.md` file.
 *
 * The window is lazy: on a first open it is not mounted when the event fires,
 * so an event alone would lose its payload. The source is stashed here, the
 * event asks the canvas to open (or front) the window, and the window takes
 * the stash on mount, or on the event when it is already open. Same shape as
 * settingsDeepLink.
 *
 * useCanvasOpenEvents writes the event name itself (it is on the boot graph,
 * bootImportsDrift); useCanvasOpenEvents.videoNote.test fires this sender, so
 * the two names cannot drift apart.
 *
 * @module lib/videoNoteDeepLink
 */

import type { NoteFilmSourceRequest as VideoNoteSource } from '../../../shared/types/noteFilm/noteFilmSource';

/**
 * The window event that asks the canvas to open or front VideoNote.
 * An open VideoNote window listens to it too, to take the source from the stash.
 */
export const OPEN_VIDEONOTE_EVENT = 'mnemo:open-videonote';

let pending: VideoNoteSource | null = null;

/** Ask the canvas to open (or front) VideoNote, with `source` as what the video tells. */
export function openVideoNote(source?: VideoNoteSource): void {
  pending = source ?? null;
  window.dispatchEvent(new CustomEvent(OPEN_VIDEONOTE_EVENT));
}

/** The source the last open asked for, once: a second call answers null. */
export function takeVideoNoteSource(): VideoNoteSource | null {
  const s = pending;
  pending = null;
  return s;
}
