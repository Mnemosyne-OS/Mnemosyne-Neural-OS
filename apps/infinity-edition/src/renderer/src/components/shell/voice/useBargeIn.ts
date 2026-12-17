// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBargeIn — detect the user talking *over* the assistant so it can stop and
 * listen ("barge-in"). A lightweight AnalyserNode-only monitor (no recorder):
 * it fires once sustained, loud-enough speech is heard. Thresholds are high and
 * require ~500ms of voice so the assistant's own (echo-cancelled) output doesn't
 * trigger it.
 */
import { useCallback, useRef } from 'react';
import { openMic } from '../../widgets/chat/micDevice';
import { ORB_BARGE_IN_MIC } from '../../../lib/voiceTurnStatus';
import { captureErrorOf, type GuardCaptureError } from '../../../lib/guard/guardCapture';

/**
 * Why the monitor could not listen: the names the Guard and the wake word
 * already use for a microphone that did not open (three refusals, three
 * sentences, `voice.wake.err.*`).
 */
export type BargeInFailure = GuardCaptureError;

const BARGEIN_RMS = 0.07;       // well above the assistant's own (echo-cancelled) output
const BARGEIN_SUSTAIN_MS = 650; // long sustained voice required (vs. a transient/echo/feedback)

/** User preference: allow talking over the assistant to interrupt it.
 *  Default OFF — on speakers the mic hears the assistant and it self-interrupts.
 *  Best enabled with headphones. */
export const BARGEIN_KEY = 'mnemo:voice_bargein';
export function readBargeIn(): boolean {
  try { return localStorage.getItem(BARGEIN_KEY) === '1'; } catch { return false; }
}
export function writeBargeIn(on: boolean): void {
  try { localStorage.setItem(BARGEIN_KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

export function useBargeIn() {
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const onRef = useRef(false);

  const stop = useCallback(() => {
    onRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach(tr => tr.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
  }, []);

  /**
   * Arm the monitor; `onBargeIn` fires once when the user clearly speaks over.
   * `onFailure` fires when the microphone did not open, with the reason.
   */
  const start = useCallback(async (onBargeIn: () => void, onFailure?: (code: BargeInFailure) => void) => {
    if (onRef.current) return;
    onRef.current = true;
    try {
      const stream = await openMic(ORB_BARGE_IN_MIC);
      if (!onRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;
      const AudioCtx: typeof AudioContext =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);

      let prev = Date.now();
      let voiceMs = 0;
      const loop = () => {
        if (!onRef.current) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const x = ((data[i] ?? 128) - 128) / 128; sum += x * x; }
        const rms = Math.sqrt(sum / data.length);
        const now = Date.now(); const dt = now - prev; prev = now;
        if (rms > BARGEIN_RMS) {
          voiceMs += dt;
          if (voiceMs >= BARGEIN_SUSTAIN_MS) { stop(); onBargeIn(); return; }
        } else {
          voiceMs = Math.max(0, voiceMs - dt * 1.5); // decay so only *sustained* voice counts
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch (err) {
      // 🚨 Never silent: with the switch on, a monitor that did not open reads
      // exactly like a person who did not speak loud enough. stop() also
      // releases a stream that opened before the audio graph failed.
      // A stop() during the await means nobody waits for the answer any more:
      // logged, never reported to a session that already ended.
      const wanted = onRef.current;
      const code = captureErrorOf(err);
      console.warn(`[barge-in] the microphone did not open (${code}):`, err);
      stop();
      if (wanted) onFailure?.(code);
    }
  }, [stop]);

  return { start, stop };
}
