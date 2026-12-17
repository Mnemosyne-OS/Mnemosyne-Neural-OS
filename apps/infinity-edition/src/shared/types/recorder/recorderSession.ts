// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/recorder/recorderSession.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/**
  * The tracks a session can hold.
  *
  * `me` is the microphone and `them` the system mix — the pair a recording
  * captures. `solo` is the single track of an IMPORTED file, and it exists
  * because that file has no side: calling somebody's voice memo "you", or a
  * meeting recording "them", would be exactly the false attribution this
  * feature spent two passes removing. Nothing the recorder captures is ever
  * `solo`, and nothing imported is ever `me` or `them`.
  *
  * These three are the SPEECH tracks: 16 kHz mono, what Whisper and the voice
  * fingerprint read. A transcript line is always on one of them.
  */
export type TrackName = 'me' | 'them' | 'solo';

/**
 * A file a session can hold on disk: a speech track, or `mix`.
 *
 * `mix` is the one file of a MUSIC take (doc 249 §6): the computer's sound, at
 * the sound card's rate, in stereo. Its own name and its own file (`mix.wav`)
 * rather than `them`: `them.wav` is 16 kHz mono by contract, and every reader
 * of that name would be right to assume so.
 *
 * 🚨 `mix` is deliberately NOT a `TrackName`. Every loop that hands a file to
 * the transcription engine walks `TRACK_NAMES` and types its track as
 * `TrackName`, so the Whisper path has no way to name a `mix.wav`. A music take
 * is refused by its `kind` at each door; this is the second fence, the one
 * that still holds the day a manifest loses its `kind`.
 */
export type StoredTrack = TrackName | 'mix';

/**
 * What a session is (doc 249 §6).
 *
 * `conversation`: microphone and system mix, 16 kHz mono, made to be
 * transcribed. `music`: the computer's sound alone, one stereo file at the
 * native rate, made to be cut into a loop. A manifest written before this
 * field existed has none and reads as a conversation.
 */
export type SessionKind = 'conversation' | 'music';

export interface TrackInfo {
  /** File name inside the session directory, not a path — the dir may move. */
  file: string;
  bytes: number;
  durationMs: number;
}

export interface SessionManifest {
  id: string;
  /**
   * Conversation or music take. Always present once READ: `parseManifest`
   * answers `conversation` for a manifest that has no kind.
   */
  kind: SessionKind;
  /**
   * The format of a music take's `mix.wav`, MEASURED on the stream the capture
   * obtained (never the one asked for). Absent on a conversation, whose tracks
   * are 16 kHz mono by contract, and on a take that never received a sample.
   */
  sampleRate?: number;
  channels?: number;
  /** ISO 8601, from the machine's clock at start. */
  startedAt: string;
  /** ISO 8601, or null while a recording is running / was never finished. */
  endedAt: string | null;
  /**
   * Whether the system-audio track was captured at all.
   *
   * 🚨 Declared by the caller from what it actually obtained, never inferred
   * from the platform: a Windows machine whose loopback request failed has no
   * `them` track, and a manifest claiming otherwise would send a reader
   * looking for a file that does not exist.
   */
  systemAudio: boolean;
  tracks: Partial<Record<StoredTrack, TrackInfo>>;
  /** A name the human typed. Absent until they type one. */
  label?: string;
  /**
   * Set when this session is a file somebody imported rather than something
   * this machine recorded.
   *
   * 🎭 Its own field, not inferred from "has a solo track": a reader should
   * never have to work out where audio came from, and the original file name
   * is the only thing that says WHICH file this was once it is converted.
   */
  imported?: { name: string };
  /**
   * The calendar appointment this recording was made during (doc 153 §5).
   *
   * 🚨 Declared by the renderer at START from the agenda as it stood then,
   * never deduced later from the dates: an appointment moved or deleted
   * afterwards must not re-attribute a recording. Absent when nothing was on.
   */
  meeting?: RecordingMeeting;
  /**
   * The batch this session was imported in (doc 112 §13), by id only.
   *
   * 🎭 The batch's name and vault live ONCE in `batches.json`. Copying them
   * here would put the same fact in thirty manifests, and renaming a batch
   * would leave twenty-nine of them saying the old name.
   */
  batch?: string;
  /**
   * Where this session's transcript was last written into a vault.
   *
   * 🚨 Kept so a second transcription REWRITES that file. Without it every
   * pass would land next to the previous one under a new name, and the vault
   * would hold three copies of one conversation, each read as its own memory.
   */
  filed?: FiledTranscript;
  /**
   * The audio was deleted on purpose and the transcript kept (doc 112 §14).
   *
   * 🚨 `tracks` is EMPTIED when this is set, so every reader of the audio
   * (transcription, excerpt, voice enrolment, the line) refuses through the
   * logic it already has — none of them has to learn a new word. What the
   * row still needs to say (how long it was, how much it took) lives here.
   */
  audioRemoved?: AudioRemoved;
}

/** What the deleted audio was, kept so the row can still say it. */
export interface AudioRemoved {
  /** ISO 8601. */
  at: string;
  /** Bytes the files took, measured by `stat` before deleting; null when none could be measured. */
  bytes: number | null;
  /** The conversation's length, or null when it was never measured. */
  durationMs: number | null;
}

/** A transcript written into a vault's watched folder: which vault, which file, when. */
export interface FiledTranscript {
  workspaceId: string;
  /** Absolute path of the Markdown file written. */
  path: string;
  /** ISO 8601. */
  at: string;
}

/** Which appointment a recording belongs to. Ids only, plus the title it had. */
export interface RecordingMeeting {
  /** The local agenda event's id. */
  eventId: string;
  /** `google:<calendarId>:<eventId>` when the appointment came from Google. */
  sourceId?: string;
  title: string;
}

export interface SessionSummary extends SessionManifest {
  /** Absolute directory holding the manifest and the wav files. */
  dir: string;
  /**
   * True when the directory exists but its manifest could not be read.
   *
   * 🎭 Such a directory is LISTED and flagged, never skipped: hiding a folder
   * that holds an hour of somebody's audio because a 300-byte json went bad
   * is the app deciding a recording did not happen.
   */
  broken?: boolean;
}

/** The recording in flight, as a UI that mounted mid-session sees it. */
export interface ActiveSessionView {
  id: string;
  dir: string;
  startedAt: string;
  systemAudio: boolean;
  kind: SessionKind;
}
