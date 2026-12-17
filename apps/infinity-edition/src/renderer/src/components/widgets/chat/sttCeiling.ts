// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sttCeiling — no step of starting to listen may hang forever.
 *
 * Opening the mic is two awaits: `stt:streamStart`, which may load a model into
 * VRAM, and `startPcmCapture`, which opens the device. Neither had a ceiling.
 * When one of them simply never settled, the voice assistant sat on "Waking up
 * the model…" indefinitely and the chat mic reported ready while doing nothing —
 * no error, no log, no way to tell a slow start from a dead one. A failure that
 * cannot be observed is worse than a loud one: it is the kind that ships.
 *
 * The ceilings are generous on purpose. A cold `large-v3-turbo` load was measured
 * at ~16s from disk to CUDA, so a start that takes 20s is working, not stuck.
 * These bounds exist to turn "never" into "eventually, with a reason" — not to
 * police latency.
 *
 * @module chat/sttCeiling
 */

/** Cold model load into VRAM, measured ~16s; this leaves generous headroom. */
export const STT_START_CEILING_MS = 45_000;
/** Opening the device. Electron auto-grants media, so there is no prompt to wait on. */
export const MIC_CEILING_MS = 15_000;

/** Distinguishable prefix so a caller can tell a ceiling from any other failure. */
export const STT_TIMEOUT_PREFIX = 'stt-timeout';

/**
 * Rejects with `stt-timeout:<step>` if `promise` has not settled within `ms`.
 *
 * The timer is always cleared, including on the happy path: a 45s handle left
 * behind on every successful listen would keep the renderer awake for nothing.
 *
 * `Promise.race` never cancels the loser: if `promise` is still pending when the
 * ceiling wins, it keeps running in the background and — for a caller like
 * `startPcmCapture`, which opens a live mic stream + AudioContext — resolves
 * later into a value nothing holds a reference to, orphaned for the rest of the
 * session. `onOrphan`, when given, is the caller's one chance to dispose of that
 * late arrival (e.g. `cap => cap.stop()`); it fires only when the ceiling
 * actually won AND `promise` goes on to resolve, never on the happy path and
 * never when `promise` itself rejects (nothing was opened in that case).
 *
 * @param step - named in the error so the message says WHICH half hung
 *   ('peek': the final pass the orb asks during a silence, doc 31 §12.10)
 */
export function withCeiling<T>(
  promise: Promise<T>,
  ms: number,
  step: 'start' | 'mic' | 'peek',
  setTimer: typeof setTimeout = setTimeout,
  clearTimer: typeof clearTimeout = clearTimeout,
  onOrphan?: (value: T) => void,
): Promise<T> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  let ceilingWon = false;
  const ceiling = new Promise<never>((_, reject) => {
    handle = setTimer(() => { ceilingWon = true; reject(new Error(`${STT_TIMEOUT_PREFIX}:${step}`)); }, ms);
  });
  if (onOrphan) {
    promise.then((value) => { if (ceilingWon) onOrphan(value); }, () => { /* promise itself failed — nothing to dispose */ });
  }
  return Promise.race([promise, ceiling]).finally(() => {
    if (handle !== undefined) clearTimer(handle);
  });
}

/** True for an error this module produced, whatever the caller did with it. */
export function isSttTimeout(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.startsWith(`${STT_TIMEOUT_PREFIX}:`);
}

/** Which half timed out, for the message shown to the user. */
export function sttTimeoutStep(err: unknown): 'start' | 'mic' | null {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg === `${STT_TIMEOUT_PREFIX}:start`) return 'start';
  if (msg === `${STT_TIMEOUT_PREFIX}:mic`) return 'mic';
  return null;
}
