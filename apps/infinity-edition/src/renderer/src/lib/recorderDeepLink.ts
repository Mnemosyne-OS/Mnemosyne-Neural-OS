// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * recorderDeepLink — « record this meeting », raised from a meeting card
 * (doc 154 lot 1, doc 153 §5).
 *
 * The capture lives in the Recorder window (the microphone graph dies with
 * it), so the card cannot record by itself: it asks the canvas to open the
 * Recorder, and the Recorder starts a recording LINKED to the appointment the
 * card is about.
 *
 * 🚨 The appointment is DECLARED by the card (its id), never re-derived from
 * the clock: two overlapping meetings would make `meetingNow` guess.
 *
 * Same shape as plannerDeepLink: the request rides the EVENT (a Recorder
 * already open hears it) and a stash (a Recorder not mounted yet reads it on
 * mount). Read-and-clear, so one press is one recording.
 *
 * @module lib/recorderDeepLink
 */

export const OPEN_RECORDER_EVENT = 'mnemo:open-recorder';

/** The appointment a recording is asked for. Mirrors `RecordingMeetingDTO`. */
export interface RecordRequest {
  eventId: string;
  title: string;
  sourceId?: string;
}

let pending: RecordRequest | null = null;

/** Open the Recorder and ask it to record this appointment. */
export function requestRecording(meeting: RecordRequest): void {
  pending = meeting;
  window.dispatchEvent(new CustomEvent(OPEN_RECORDER_EVENT, { detail: meeting }));
}

/** Open the Recorder and nothing more: no request is stashed, so nothing records. */
export function openRecorder(): void {
  window.dispatchEvent(new CustomEvent(OPEN_RECORDER_EVENT));
}

/** Read AND clear the request — the Recorder, once it has started (or refused). */
export function consumeRecordRequest(): RecordRequest | null {
  const r = pending;
  pending = null;
  return r;
}
