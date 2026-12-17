// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceMemoryGate — is there room to wake her up?
 *
 * Pressing the orb is the only place in this app that loads models with no gate
 * at all: one press can spawn a faster-whisper sidecar and an XTTS tower.
 * (Until 2026-10-22 it could also load a llama worker with a GGUF, for the
 * « short replies in local » switch, removed that day.) On a machine already
 * holding the image engine that is how you get a swap storm instead of a
 * conversation.
 *
 * So the press asks first. What makes this honest rather than a guess:
 *
 *  - **Free memory is MEASURED**, by `model:getSystemRam` (os.freemem). The
 *    metrics collector used to fall back to a hardcoded 16 GB when
 *    `systeminformation` failed (it reads the os module now, D6), but this
 *    gate keeps its own reader: one instrument, one meaning.
 *  - **The requirement is DECLARED**, never inferred. Each piece that is about
 *    to start contributes its own catalogue floor. A piece that declares
 *    nothing contributes nothing, and the dialog says so: the number is a
 *    floor, "at least", not a prediction.
 *  - **An unknown is not a failure.** No measurement, or nothing declaring a
 *    floor, gives `unknown`, and unknown lets the press through. Blocking a
 *    conversation on a number we could not read would turn a missing sensor
 *    into a broken feature — the failure this codebase keeps meeting from the
 *    other side.
 *
 * @module shell/voice/voiceMemoryGate
 */

/** What one press is about to load, as the catalogue declares it. */
export interface VoiceStartPlan {
  /**
   * A GPU Whisper tier will spawn its sidecar. The floor is the weight size the
   * STT catalogue declares for that model — a lower bound on what has to be
   * resident, which is the same basis the runtime panel uses for its sizes.
   */
  sttFloorGb: number | null;
  /**
   * A local voice engine will spawn its tower. It counts because the session
   * now warms it at OPEN rather than on the first sentence — which is exactly
   * why it must be in the number: it is the biggest single cost of a press and
   * it used to arrive after the answer, invisible.
   */
  ttsFloorGb: number | null;
}

export type MemoryVerdict =
  | { kind: 'unknown' }
  | { kind: 'ok'; freeGb: number; floorGb: number }
  | { kind: 'short'; freeGb: number; floorGb: number };

/**
 * The floor for this press: everything that declares one, added up.
 *
 * null when nothing about to start declares a size — a default install, where
 * the press costs a web-speech voice and an in-process whisper-small and there
 * is genuinely nothing to warn about.
 */
export function voiceFloorGb(plan: VoiceStartPlan): number | null {
  const parts = [plan.sttFloorGb, plan.ttsFloorGb]
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0);
  if (parts.length === 0) return null;
  return parts.reduce((a, b) => a + b, 0);
}

/**
 * Headroom kept beyond the declared floor, as a fraction of it.
 *
 * The floor is weights, and weights are not the whole cost: a runtime also
 * holds its graph, its KV cache and the Python interpreter around it. Loading
 * with exactly the floor free is how you land in swap. 25% is a margin, and it
 * is named here rather than folded into the catalogue numbers so that nobody
 * later reads a floor as "measured requirement".
 */
export const MEMORY_HEADROOM = 1.25;

/**
 * @param freeGb - Measured free system memory, GB. null when unread.
 * @param floorGb - Declared floor for what is about to start. null when nothing declares one.
 */
export function voiceMemoryVerdict(freeGb: number | null, floorGb: number | null): MemoryVerdict {
  if (typeof freeGb !== 'number' || !Number.isFinite(freeGb) || freeGb < 0) return { kind: 'unknown' };
  if (typeof floorGb !== 'number' || !Number.isFinite(floorGb) || floorGb <= 0) return { kind: 'unknown' };
  const needed = floorGb * MEMORY_HEADROOM;
  return freeGb >= needed
    ? { kind: 'ok', freeGb, floorGb }
    : { kind: 'short', freeGb, floorGb };
}

/** GB, one decimal — the only formatting a verdict needs. */
export function gb(n: number): string {
  return `${Math.round(n * 10) / 10}`;
}
