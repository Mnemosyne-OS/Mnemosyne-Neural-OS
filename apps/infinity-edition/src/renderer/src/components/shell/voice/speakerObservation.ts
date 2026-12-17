// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * speakerObservation — the per-command speaker check, OBSERVATION ONLY.
 *
 * The check scores what the orb heard against the voiceprint the person
 * enrolled (the recorder's WeSpeaker print, doc 112), and writes one journal
 * line. Nothing is gated on it: it collects the scores a gate would one day
 * be calibrated on. It used to run on XTTS's cloning encoder, which scored the
 * same person 0.29 against a sample recorded a minute earlier (2026-09-23);
 * that check left with XTTS (doc 31 §13.6).
 *
 * Two things make an observation worth its cost: it is only taken when there
 * is a calibrated print to compare against, and its result lands somewhere a
 * human can read later. Both halves are pure so they can be pinned without a
 * microphone.
 */

export type VoiceprintStatusReply =
  | { success: boolean; data?: { modelReady?: boolean; calibration?: { measured: boolean } }; error?: string }
  | undefined
  | null;

/**
 * Whether the listen loop should keep a probe clip at all.
 *
 * Only a print whose floor was measured can give a verdict (`verdictFor`
 * answers null otherwise), and only with its model on the disk. A clip kept
 * without both is memory and IPC spent on a verdict that cannot exist. An
 * unknown status (the call failed, or came back without data) is not a yes.
 */
export function wantsSpeakerClip(status: VoiceprintStatusReply): boolean {
  return !!status && status.success === true
    && status.data?.modelReady === true && status.data?.calibration?.measured === true;
}

export type CheckReply =
  | {
      success: boolean;
      data?: { verdict: 'owner' | 'near' | 'other' | null; score: number | null; skipped?: string };
      error?: string;
    }
  | undefined
  | null;

/**
 * The one journal line an observation produces: a verdict with its score, a
 * skip with its reason, or the refusal by name. Never empty: a check that ran
 * and said nothing would look like one that never ran.
 */
export function speakerCheckLine(reply: CheckReply, kind: 'action' | 'task' | 'hermes'): string {
  if (!reply || reply.success !== true) {
    return `[voice] speaker check (${kind}) refused: ${reply?.error ?? 'no reply'}`;
  }
  const d = reply.data;
  if (!d) return `[voice] speaker check (${kind}) returned no verdict`;
  if (d.skipped) return `[voice] speaker check (${kind}) skipped: ${d.skipped}`;
  if (d.verdict === null || d.score === null) return `[voice] speaker check (${kind}): not measured`;
  return `[voice] speaker check (${kind}): ${d.verdict} score=${d.score.toFixed(3)}`;
}
