// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * recorderModel — the recorder's arithmetic, with no React and no window.
 *
 * Split out for the reason WeightSlider was (Fast Refresh refuses a module
 * that exports both a component and a value), and because these are exactly
 * the rules worth pinning in a test: a duration that must never be invented,
 * and a status that must never call an interrupted recording a finished one.
 *
 * @module widgets/recorder/recorderModel
 */

/** How a row in the session list reads. */
export type SessionStatus =
  /** Somebody pressed stop. */
  | 'complete'
  /** The app quit, crashed, or the window closed mid-recording. */
  | 'interrupted'
  /** The directory is there and its manifest is not readable. */
  | 'broken';

export function sessionStatus(s: Pick<RecordingSession, 'endedAt' | 'broken'>): SessionStatus {
  if (s.broken) return 'broken';
  return s.endedAt === null ? 'interrupted' : 'complete';
}

/**
 * How long the conversation lasted.
 *
 * The MAX of the tracks, never their sum: they were recorded at the same time,
 * and adding them would report a two-hour meeting for one hour of two-sided
 * conversation.
 *
 * 🎭 Returns null when no track carries a duration — a recording nobody
 * measured must render as "—", not as 0:00, which is a claim that it is empty.
 */
export function sessionDurationMs(s: Pick<RecordingSession, 'tracks' | 'audioRemoved'>): number | null {
  // 🪤 `solo` too: an imported file has only that track, and reading `me` and
  // `them` alone showed « — » for the length and size of every import. And
  // `mix`, the one file of a music take (doc 249 §6), for the same reason.
  const values = [s.tracks.me?.durationMs, s.tracks.them?.durationMs, s.tracks.solo?.durationMs, s.tracks.mix?.durationMs]
    .filter((v): v is number => typeof v === 'number' && v > 0);
  if (values.length) return Math.max(...values);
  // The audio was deleted and its length kept (doc 112 §14): a conversation
  // does not become shorter because its WAV is gone.
  const kept = s.audioRemoved?.durationMs;
  return typeof kept === 'number' && kept > 0 ? kept : null;
}

/** Total bytes on disk for a session, or null when nothing is measured. */
export function sessionBytes(s: Pick<RecordingSession, 'tracks'>): number | null {
  const values = [s.tracks.me?.bytes, s.tracks.them?.bytes, s.tracks.solo?.bytes, s.tracks.mix?.bytes]
    .filter((v): v is number => typeof v === 'number' && v > 0);
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}

/** The two things the Recorder records (doc 249 §6). */
export type RecorderMode = 'conversation' | 'music';

/**
 * Whether a session is a music take.
 *
 * 🚨 The one question every transcription surface asks before it offers
 * anything: a music take is never transcribed, summarised or analysed. Its
 * `kind` says so, and so does a `mix` track on its own, should a manifest ever
 * reach the window without its kind.
 */
export function isMusicTake(s: Pick<RecordingSession, 'kind' | 'tracks'>): boolean {
  return s.kind === 'music' || s.tracks?.mix !== undefined;
}

/**
 * A music take's format in two parts, for « 48 kHz · stereo ».
 *
 * 🎭 null when the take carries no measured format, or one that is not a rate
 * and a channel count: the row then says nothing, never a format it assumed.
 *
 * @returns `khz` as a number with at most one decimal (44100 → 44.1), and the
 *   channel word's key: the caller formats the number for its locale.
 */
export function musicFormatParts(
  s: { sampleRate?: number; channels?: number } | null | undefined,
): { khz: number; channels: 'mono' | 'stereo' } | null {
  const rate = s?.sampleRate;
  const channels = s?.channels;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
  if (channels !== 1 && channels !== 2) return null;
  return { khz: Math.round(rate / 100) / 10, channels: channels === 1 ? 'mono' : 'stereo' };
}

/**
 * « 48 kHz · stereo », or '' when there is no measured format to say.
 * The number is written the way the language writes it (44.1 / 44,1).
 */
export function musicFormatLabel(
  s: { sampleRate?: number; channels?: number } | null | undefined,
  t: (key: string, params?: Record<string, string | number>) => string,
  lang: string,
): string {
  const parts = musicFormatParts(s);
  if (!parts) return '';
  const rate = parts.khz.toLocaleString(lang, { maximumFractionDigits: 1 });
  return `${t('recorder.music.khz', { rate })} · ${t(`recorder.music.${parts.channels}`)}`;
}

/**
 * The key the transcription model choice is remembered under.
 *
 * Shared by the transcript panel and the batch button: one choice, so the
 * model a person picked for one file is the one their batch runs with.
 */
export const TRANSCRIBE_MODEL_KEY = 'mnemo:recorder_transcribe_model';

/**
 * The model remembered by the last transcription, or null. A storage that
 * cannot be read is said in the console and answers null: the caller then
 * falls back to the first installed model, never to a guess.
 */
export function readTranscribeModelPref(): string | null {
  try {
    return localStorage.getItem(TRANSCRIBE_MODEL_KEY);
  } catch (err) {
    console.warn('[recorder] remembered transcription model unreadable:', err);
    return null;
  }
}

/** The model to run: the one remembered when it is still installed, else the first installed. */
export function pickTranscribeModel(models: readonly string[], remembered: string | null): string {
  return remembered && models.includes(remembered) ? remembered : (models[0] ?? '');
}

/**
 * `h:mm:ss` past the hour, `m:ss` below it.
 *
 * Null in, "—" out: the one place a missing measurement could quietly become
 * a zero.
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Human file size. Null/zero in, "—" out, for the same reason. */
export function formatSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * The date a row shows.
 *
 * 🎭 An unparseable or absent `startedAt` renders as "—". A `new Date('')`
 * silently becomes Invalid Date and `toLocaleString` on it prints the literal
 * string "Invalid Date" into the interface.
 */
export function formatStartedAt(iso: string | undefined, locale: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(locale, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

/**
 * A level meter's bar height, 0..1, from an RMS reading.
 *
 * Speech RMS sits around 0.02–0.2 linear, so a bar drawn straight off the
 * value never leaves the floor. Scaled logarithmically over a 50 dB window,
 * which is what makes it read as "someone is talking" rather than as a
 * flatline.
 */
export function levelToBar(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  const norm = (db + 50) / 50;
  return norm < 0 ? 0 : norm > 1 ? 1 : norm;
}

/** Elapsed time of the running recording, from its ISO start. */
export function elapsedMs(startedAt: string | undefined, now: number): number | null {
  if (!startedAt) return null;
  const t = new Date(startedAt).getTime();
  if (Number.isNaN(t)) return null;
  // A clock that moved backwards must not render a negative counter.
  return Math.max(0, now - t);
}

/**
 * Fired on the window after a gesture changed the enrolled voice (a sample
 * added or removed, a calibration, forgetting it). The recorder's « Ma voix »
 * button asks main again: the panel lives in Settings › Voice, so without it
 * the button kept saying « 1/3 » after the third sample.
 */
export const VOICEPRINT_CHANGED_EVENT = 'mnemo:voiceprint-changed';
