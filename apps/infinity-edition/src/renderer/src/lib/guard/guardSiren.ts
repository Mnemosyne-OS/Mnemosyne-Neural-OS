// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardSiren.ts — Sentinel's siren (doc 152 §21.4): two tones that
 * alternate, synthesized by WebAudio, no sound file shipped.
 *
 * Played by the primary window only, on a REAL trigger only (never in a
 * rehearsal, never in the test of the Settings page: a siren in a quiet room
 * at 2 a.m. is not something to try by accident). It stops on its own after
 * {@link SIREN_MAX_MS}, and the handle stops it sooner (a disarm).
 *
 * While it sounds, the window is audible, so main makes the detector deaf
 * (§20): a noise during the siren opens nothing, the incident already open
 * keeps its clip.
 *
 * @module lib/guard/guardSiren
 */

/** A siren never sounds longer than this. */
export const SIREN_MAX_MS = 8_000;
/** The two tones, Hz, and how long each one lasts. */
export const SIREN_TONES: readonly [number, number] = [650, 960];
export const SIREN_STEP_S = 0.45;
/** Gain: loud enough to be heard in the room, never full scale. */
const SIREN_GAIN = 0.32;

export interface SirenHandle { stop(): void }

type Ctx = Pick<AudioContext, 'createOscillator' | 'createGain' | 'destination' | 'currentTime' | 'close'>;

/** The tone of step `i` of the siren: it alternates, starting low. */
export function sirenTone(i: number): number {
  return SIREN_TONES[i % 2 === 0 ? 0 : 1];
}

/** Starts the siren. Never throws: an audio stack that refuses is logged and the handle does nothing. */
export function startSiren(ms = SIREN_MAX_MS, makeCtx: () => Ctx = () => new AudioContext()): SirenHandle {
  let ctx: Ctx | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const c = ctx;
    ctx = null;
    if (c) void c.close().catch(err => console.warn('[guard] siren context did not close:', err));
  };
  try {
    ctx = makeCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const t0 = ctx.currentTime;
    const dur = Math.min(ms, SIREN_MAX_MS) / 1000;
    const steps = Math.ceil(dur / SIREN_STEP_S);
    for (let i = 0; i < steps; i++) osc.frequency.setValueAtTime(sirenTone(i), t0 + i * SIREN_STEP_S);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(SIREN_GAIN, t0 + 0.08);
    gain.gain.setValueAtTime(SIREN_GAIN, t0 + Math.max(0.1, dur - 0.2));
    gain.gain.linearRampToValueAtTime(0, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur);
    timer = setTimeout(stop, Math.min(ms, SIREN_MAX_MS) + 200);
  } catch (err) {
    console.error('[guard] the siren could not sound:', err);
    stop();
  }
  return { stop };
}
