// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * musicListening — the music playing on the board, for whoever listens to it
 * (doc 180 §39): the face on the backdrop reads it every frame.
 *
 * The explorer's player (useMusicTap) declares its sound here: whether it
 * plays, which window plays it (she looks at it now and then), and the
 * analyser of its sound when the sound could be tapped. `analyser: null`
 * means the rhythm is not known: she still listens, she does not pretend to
 * follow a beat she cannot hear (ABSENT ≠ ZÉRO).
 *
 * A getter and no event, like userVoice: the face asks 60 times a second.
 *
 * @module lib/musicListening
 */

export interface MusicSource {
  /** Whether it plays now (paused, ended or closed: false). */
  playing: () => boolean;
  /** The board window that plays it, for the face's gaze; null when unknown. */
  widgetId: string | null;
  /** Its sound, after the player's own volume; null when it could not be tapped. */
  analyser: AnalyserNode | null;
}

let source: MusicSource | null = null;

/** The player declares (or replaces) the music it plays. */
export function setMusicSource(next: MusicSource): void {
  source = next;
}

/** The player lets go: only its own declaration is cleared, never a newer one. */
export function clearMusicSource(owner: MusicSource): void {
  if (source === owner) source = null;
}

/** The music playing now, or null when none plays. */
export function musicPlaying(): MusicSource | null {
  return source && source.playing() ? source : null;
}

/** Tests only: no music. */
export function __resetMusicForTests(): void {
  source = null;
}
