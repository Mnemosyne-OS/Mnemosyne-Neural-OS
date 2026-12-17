// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * filmLink — what a film of the explorer tells its window (doc 174 §21).
 *
 * One sound at a time: a film that starts pauses the music and any other
 * film, music that starts pauses the film. And a film playing up close goes on
 * playing from afar, where it was, so the window must know which film plays
 * and where. The window holds the element that plays and pauses it itself.
 *
 * @module components/widgets/explorer/filmLink
 */

export interface FilmLink {
  /** The film started: the music and any other film wait. */
  onPlay: (path: string, el: HTMLMediaElement) => void;
  /** Where the film is and whether it plays, so the far view picks it up there. */
  onState: (path: string, at: number, playing: boolean) => void;
}

/** Where a film was when the camera pulled back: the far view starts it there. */
export interface FilmAt {
  path: string;
  at: number;
}

type MediaEvent = { currentTarget: HTMLMediaElement };

/** The `<video>` handlers that report a film to its window. */
export function filmHandlers(link: FilmLink | undefined, path: string) {
  if (!link) return {};
  return {
    onPlay: (e: MediaEvent) => link.onPlay(path, e.currentTarget),
    onPause: (e: MediaEvent) => link.onState(path, e.currentTarget.currentTime, false),
    onTimeUpdate: (e: MediaEvent) => link.onState(path, e.currentTarget.currentTime, !e.currentTarget.paused),
  };
}
