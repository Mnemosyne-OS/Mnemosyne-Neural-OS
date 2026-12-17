// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationLive.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CreationRecord, CreationRole } from './creationEngine';

/** The kinds of job the creation service runs (creationService.JobKind); `polish` is the vision loop (doc 281). */
export type LiveJobKind = 'plan' | 'build' | 'change' | 'polish';

/** How a job ended, as the screen says it. */
export type LiveOutcomeStatus = 'planned' | 'done' | 'blocked' | 'stopped' | 'failed' | 'refused';

export interface LiveOutcome {
  status: LiveOutcomeStatus;
  /** The error that ended the job, by name, or null. */
  error: string | null;
  /** A refused plan or phase: the code and its problems (creationService refusals). */
  refusal: { code: string; problems?: string[]; needs?: string[] } | null;
  /**
   * What the job's cloud calls cost when no record keeps it: a plan refused, failed or stopped
   * before its record exists (creationSpend). Absent when the record says it.
   */
  spend?: { usd: number; calls: number; unknown: number } | null;
}

/** What runs right now. `since` is when it started (ms since epoch). */
export type LiveStep =
  | { what: 'idle'; since: number }
  | { what: 'starting'; since: number }
  /** `install`: the model's engine is being downloaded first (its first use on this machine), in whole percents. */
  | { what: 'loading'; since: number; model: string; install?: number }
  | { what: 'writing'; since: number; call: number }
  | { what: 'checking'; since: number; check: number }
  | { what: 'finished'; since: number; outcome: LiveOutcome };

/** One model call of the job. */
export interface LiveCall {
  n: number;
  role: CreationRole;
  /** The section it writes; null for a plan or a phase. */
  section: string | null;
  model: string;
  /** Its rank among this job's calls for the same thing (the plan, or one section). */
  attempt: number;
  startedAt: number;
  endedAt: number | null;
  /** Characters and streamed pieces received so far (a piece is a token on llama-server). */
  chars: number;
  pieces: number;
  error: string | null;
}

/** One page check of the job. `section` null: the whole page. */
export interface LiveCheck {
  n: number;
  section: string | null;
  startedAt: number;
  ms: number | null;
  ok: boolean | null;
  reasons: string[];
  /** The page the check opened, under the creation's folder (`checks/<file>.html`), once it is written. */
  page: string | null;
}

/** What the model of a call was told: its system prompt and its prompt. */
export interface LiveReceived {
  call: number;
  system: string;
  prompt: string;
}

/** The job a screen follows: one at a time (creationService), its creation's id and kind. `endedAt` null while it runs. */
export interface LiveJob {
  id: string;
  kind: LiveJobKind;
  /** The person's request (a new app) or sentence (a phase), when the job knows it. */
  request: string | null;
  startedAt: number;
  endedAt: number | null;
}

/**
 * Everything a screen needs to draw the job from nothing: it asks for this
 * once, then folds the events whose number follows `seq`. A copy: changing it
 * never changes the hub.
 */
export interface LiveSnapshot {
  /** The number of the last event folded in. */
  seq: number;
  job: LiveJob | null;
  step: LiveStep;
  calls: LiveCall[];
  checks: LiveCheck[];
  /** The text of the call that writes, or of the last one: its tail when it grew past STREAM_KEEP_CHARS. */
  stream: { call: number; text: string; dropped: number } | null;
  /** What the model of the call that writes, or of the last one, was told. */
  received: LiveReceived | null;
  record: CreationRecord | null;
  /** The creation's journal, each line behind its local time; kept while the same creation goes on. */
  log: string[];
  /** Bumped each time the preview page is written again (creationPreview). 0: none yet. */
  preview: number;
}

export type LiveEventBody =
  | { type: 'reset'; snapshot: LiveSnapshot }
  | { type: 'step'; step: LiveStep }
  | { type: 'call'; call: LiveCall }
  /** Text appended to the call's stream, and how many streamed pieces it holds (a piece is a token on llama-server). */
  | { type: 'stream'; call: number; text: string; pieces: number }
  | { type: 'received'; received: LiveReceived }
  | { type: 'check'; check: LiveCheck }
  | { type: 'record'; record: CreationRecord }
  | { type: 'log'; line: string }
  | { type: 'preview'; preview: number }
  | { type: 'job'; job: LiveJob };

/** An event, numbered: a screen that sees a gap asks for the snapshot again. */
export type LiveEvent = LiveEventBody & { seq: number; id: string | null };
