// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLinePulse — a level that jumps when the model writes a line and fades.
 *
 * The transcription has no sound to show, so its wave is fed by the only
 * thing that is true about its progress moment to moment: a new line. The
 * level is 1 when one arrives and decays in about a second. No line, no
 * swell: a still wave is a still model, never a level somebody made up.
 *
 * 🪤 Keyed on WHICH line is last, never on how many lines there are: the live
 * tail is capped at twelve (main/recorder/transcription `LIVE_TAIL_LINES`),
 * so its length stops moving after the twelfth line while lines keep coming.
 *
 * @module widgets/recorder/useLinePulse
 */
import { useCallback, useEffect, useRef } from 'react';

/** How fast a pulse fades, per second. */
const DECAY = 2.2;

/** The identity of the last line of a live tail, or null when there is none. */
export function lastLineKey(tail: ReadonlyArray<{ track: string; startMs: number }> | undefined): string | null {
  const last = tail && tail.length > 0 ? tail[tail.length - 1] : undefined;
  return last ? `${last.track}:${last.startMs}` : null;
}

/** Returns a getter for VoiceWave, read once per frame. */
export function useLinePulse(lastLine: string | null): () => number {
  const lastPulse = useRef<number | null>(null);
  const seen = useRef(lastLine);

  useEffect(() => {
    if (lastLine !== null && lastLine !== seen.current) lastPulse.current = performance.now();
    seen.current = lastLine;
  }, [lastLine]);

  return useCallback(() => {
    if (lastPulse.current === null) return 0;
    return Math.exp(-((performance.now() - lastPulse.current) / 1000) * DECAY);
  }, []);
}
