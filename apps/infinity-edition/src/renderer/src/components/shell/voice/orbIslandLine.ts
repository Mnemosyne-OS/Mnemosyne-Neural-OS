// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbIsland — what the pill under the bare orb says while she waits on a model.
 *
 * The bare orb (her light alone, no words) turned amber at start-up and said
 * nothing more: the title bar named the engine, but the board in far view has
 * no title bar on screen (field, Tony, 2026-11-10). This pill carries the same
 * line as the title bar (voiceIslandLine), while she waits on something.
 *
 * 🚨 « Cold start » comes from a FACT the store holds: a start the renderer
 * asked for and has not heard the end of (a pending warm-up), or main's own
 * `model_load` stage. Never from elapsed time: a slow warm model is not cold.
 *
 * @module components/shell/voice/orbIslandLine
 */
import { voiceIslandLine, type VoiceStatus } from '../../../lib/voiceTurnStatus';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface OrbIslandLine {
  text: string;
  /** Full detail for the tooltip (a failure's raw reason). */
  title?: string;
  /** A model is starting from nothing: the words open on « Cold start ». */
  cold: boolean;
  tone: 'busy' | 'error';
  /** The text holds a clock: the caller redraws it every second. */
  ticking: boolean;
}

/**
 * The pill's line, or null when she does not wait (the pill then leaves).
 *
 * Shown for every wait, the steps the orb is amber for: waking an engine,
 * the transcription, the answer being made (with main's stage: the memory,
 * the model loading…), the voice being made. Shown only for model loads at
 * first, it opened on the first opening of the day and never again, since
 * Whisper and the voice stay loaded after it (field, 2026-11-19): the orb kept
 * turning amber with nothing saying why. Gone the moment the person may speak
 * (listening) or hears her (speaking): the pill says what she waits on.
 */
export function orbIslandLine(s: VoiceStatus | null, now: number, t: Translate): OrbIslandLine | null {
  if (!s) return null;
  const step = s.step;
  if (step.kind === 'listening' || step.kind === 'speaking' || step.kind === 'error') return null;
  const pending = s.warmups.some(w => w.state === 'pending');
  const modelLoad = step.kind === 'thinking' && step.stage === 'model_load';
  const line = voiceIslandLine(s, now, t, false);
  const cold = pending || modelLoad;
  return {
    text: cold ? `${t('voiceAgent.island.cold')} · ${line.text}` : line.text,
    ...(line.title ? { title: line.title } : {}),
    cold,
    tone: line.tone === 'error' ? 'error' : 'busy',
    ticking: line.ticking,
  };
}
