// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/dub/dubJob.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { DubLine, Fit } from './dubPlan';

export type DubVoice = { kind: 'own' } | { kind: 'library'; name: string } | { kind: 'speaker'; consent: boolean };

export type DubModelChoice = { route: 'local'; localModelId?: string | null } | { route: 'cloud'; cloudModelId?: string | null };

export interface DubRequest {
  video: string;
  /** Target language, one of Qwen3's ten codes. */
  target: string;
  /** Source language hint for Whisper; absent = detected. */
  source?: string | null;
  voice: DubVoice;
  model: DubModelChoice;
  maxTempo?: number;
  /**
   * Stop at `review` once the lines are translated, before any voice speaks.
   * Set by the agent door: a voice says a text only after the person read it
   * and clicked (doc 215 lot 4). The person's `render` clears it.
   */
  stopBeforeVoice?: boolean;
}

export type DubPhase = 'audio' | 'transcribe' | 'translate' | 'shorten' | 'voice' | 'review' | 'mix' | 'done' | 'failed' | 'cancelled';

export interface DubLineState extends DubLine {
  translation: string | null;
  /** The person wrote this translation: it is never shortened by the model. */
  edited: boolean;
  /** The model already shortened it once. */
  shortened: boolean;
  clip: { file: string; seconds: number } | null;
  fit: Fit['kind'] | null;
  tempo: number | null;
}

export interface DubJobState {
  id: string;
  dir: string;
  video: string;
  title: string;
  request: DubRequest;
  createdAt: number;
  updatedAt: number;
  phase: DubPhase;
  running: boolean;
  /** The orb holds the voice: the run waits for it. */
  waitingForVoice: boolean;
  error: string | null;
  /** Progress inside the phase; units are the phase's own (seconds of audio, lines). */
  progress: { done: number; total: number | null } | null;
  mediaS: number | null;
  /** The source language Whisper detected; null when it reported none. */
  language: string | null;
  /** Null until the transcript exists. */
  lines: DubLineState[] | null;
  tooLong: number[];
  unmeasured: number[];
  output: { video: string; srt: string } | null;
}

/** A row of the list: enough to choose a dub without reading its lines. */
export interface DubSummary {
  id: string;
  title: string;
  video: string;
  target: string;
  phase: DubPhase;
  running: boolean;
  lines: number | null;
  tooLong: number;
  updatedAt: number;
  output: { video: string; srt: string } | null;
}
