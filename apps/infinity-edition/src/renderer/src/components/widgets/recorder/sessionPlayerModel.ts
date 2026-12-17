// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sessionPlayerModel — the arithmetic of playing a whole recording.
 *
 * A recording is played as one-minute slices fetched through the existing
 * `recorder:excerpt` door (60 s is that door's cap), decoded and scheduled
 * back to back on one AudioContext. No new channel, no protocol, nothing in
 * main: an hour-long track is 115 MB and never crosses the bridge whole.
 *
 * Everything here is pure, so the timing rules are tested without an audio
 * engine (jsdom has none).
 *
 * @module widgets/recorder/sessionPlayerModel
 */

/** The excerpt door's own ceiling (main/recorder/excerpt `MAX_EXCERPT_MS`, pinned by a test:
 *  a shorter door would read every full slice as the end of the file). */
export const SLICE_MS = 60_000;

/** `mix` is the one file of a music take (doc 249 §6): stereo, at its own rate. */
export type PlayerTrack = 'me' | 'them' | 'solo' | 'mix';

type TrackMap = Partial<Record<PlayerTrack, { durationMs: number } | undefined>>;

/**
 * The tracks a session can play, in a fixed order.
 *
 * A broken manifest can carry no `tracks` at all: that is no track, never a crash.
 */
export function playableTracks(tracks: TrackMap | undefined): PlayerTrack[] {
  const map = tracks ?? {};
  return (['me', 'them', 'solo', 'mix'] as const).filter(t => map[t] !== undefined);
}

/**
 * How long the recording lasts: the LONGEST track, because both tracks of a
 * conversation run side by side (the transcript's planned work is their sum,
 * this is not).
 *
 * 🎭 null when no track carries a measured duration: a scrub bar over a length
 * nobody measured would be a very convincing way to show a number that does
 * not exist.
 */
export function playableDurationMs(tracks: TrackMap | undefined): number | null {
  const map = tracks ?? {};
  const measured = playableTracks(map)
    .map(t => map[t]?.durationMs ?? 0)
    .filter(d => Number.isFinite(d) && d > 0);
  return measured.length > 0 ? Math.max(...measured) : null;
}

/** The slice that holds a position. */
export function sliceIndexAt(ms: number): number {
  return Math.max(0, Math.floor(Math.max(0, ms) / SLICE_MS));
}

/** Where a slice starts on the recording's clock. */
export function sliceStartMs(index: number): number {
  return Math.max(0, index) * SLICE_MS;
}

/**
 * A position clamped to the recording. An unknown duration clamps only at 0.
 */
export function clampPosition(ms: number, durationMs: number | null): number {
  const v = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return durationMs !== null ? Math.min(v, durationMs) : v;
}

/**
 * The playhead, from where the audio was anchored and the engine's clock.
 *
 * 🚨 Capped at what is SCHEDULED: when the next slice has not arrived, the
 * audio has stopped, and a playhead that kept moving would put the karaoke
 * highlight on a line nobody can hear.
 */
export function playheadMs(
  anchor: { ctxTime: number; posMs: number },
  ctxNow: number,
  scheduledUntilMs: number,
): number {
  const moved = anchor.posMs + Math.max(0, ctxNow - anchor.ctxTime) * 1000;
  return Math.max(anchor.posMs, Math.min(moved, scheduledUntilMs));
}

/**
 * The loudness of one analyser frame, 0..1.
 *
 * Time-domain bytes are centred on 128. The RMS of a voice sits far below the
 * full scale, so it is lifted on a square-root curve: a level the eye can
 * read, which is all the wave is for.
 */
export function levelFromBytes(bytes: ArrayLike<number>): number {
  const n = bytes.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = ((bytes[i] ?? 128) - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(Math.sqrt(sum / n)) * 1.6);
}

/**
 * One line of the voice wave as an SVG path.
 *
 * A sine whose height follows the level and fades to nothing at both ends
 * (the envelope), so a quiet voice is a gentle ripple and a loud one swells in
 * the middle. `phase` moves it; `cycles` sets how many crests fit across.
 */
export function wavePath(opts: {
  width: number;
  height: number;
  level: number;
  phase: number;
  cycles: number;
  points?: number;
}): string {
  const { width, height, phase, cycles } = opts;
  const points = Math.max(2, opts.points ?? 48);
  const level = Math.min(1, Math.max(0, opts.level));
  const mid = height / 2;
  // A floor, so silence still draws a living line rather than nothing.
  const amp = (height / 2 - 1) * (0.06 + 0.94 * level);
  let d = '';
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * width;
    const u = (i / (points - 1)) * 2 - 1;          // -1..1 across the width
    const envelope = 1 - u * u;                     // 0 at the ends, 1 in the middle
    const y = mid + Math.sin(u * Math.PI * cycles + phase) * amp * envelope;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}
