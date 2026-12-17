// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardCapture.ts — the Guard's microphone (doc 152 §4.2, §14), and
 * since 2026-10-22 the wake word's (doc 165): the same reader under another
 * owner's label and constraints.
 *
 * Through `openMic` (the one door every microphone of the renderer goes
 * through, so the title-bar light says "sentinel"), with the Guard's OWN
 * constraints: noise suppression and automatic gain would flatten a steady
 * floor and then raise the gain in the silence, and the measured floor would
 * mean nothing.
 *
 * 🚨 Read with `MediaStreamTrackProcessor`, NOT with Web Audio. Measured at
 * A real desk on 2026-10-14: a context whose output is silent receives 64 % of
 * the samples once the window has been hidden ~20 s (minimised OR screen
 * locked), with or without `backgroundThrottling`; the track processor
 * receives 100 %. A Guard is, by definition, a hidden window.
 *
 * @module lib/guard/guardCapture
 */
import { openMic, readMicDeviceId } from '../../components/widgets/chat/micDevice';
import { Resampler } from './guardSignal';

/** The slice of WebCodecs' AudioData the Guard reads. */
interface AudioDataLike {
  numberOfFrames: number;
  numberOfChannels: number;
  sampleRate: number;
  format: string | null;
  copyTo(dest: Float32Array, opts: { planeIndex: number; format?: string }): void;
  close(): void;
}

interface TrackProcessorCtor {
  new (init: { track: MediaStreamTrack }): { readable: ReadableStream<AudioDataLike> };
}

/** Rule 9: opening the microphone never waits longer than this. */
export const OPEN_MS = 15_000;

export type GuardCaptureError = 'NO_TRACK_PROCESSOR' | 'MIC_REFUSED' | 'NO_MIC' | 'MIC_BUSY' | 'MIC_FAILED';

export interface GuardCapture {
  /** Label of the device actually opened (empty when the OS gives none). */
  deviceLabel: string;
  stop(): void;
}

export interface GuardCaptureHandlers {
  /** 16 kHz mono samples, in order, with no gap the track did not have. */
  onSamples(samples: Float32Array): void;
  /** The track ended without `stop()`: unplugged, revoked, or cut from the title bar. */
  onEnded(): void;
}

/** Maps a getUserMedia failure to a named error (three refusals, three sentences). */
export function captureErrorOf(err: unknown): GuardCaptureError {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'MIC_REFUSED';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'NO_MIC';
  if (name === 'NotReadableError' || name === 'AbortError') return 'MIC_BUSY';
  return 'MIC_FAILED';
}

export class GuardCaptureFailed extends Error {
  constructor(readonly code: GuardCaptureError, cause?: unknown) {
    super(code);
    this.name = 'GuardCaptureFailed';
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

/** The Guard's own constraints: a steady floor needs the raw signal (see the header). */
const SENTINEL_AUDIO: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };

/**
 * Who opens the capture. The Guard by default; the wake word (doc 165) borrows
 * the same reader under its own label and constraints, because a Web Audio
 * capture loses a third of the samples once the window is hidden.
 */
export interface CaptureOwner {
  /** The `openMic` label, the one the title-bar light shows. */
  label: string;
  audio: MediaTrackConstraints;
}

/** Opens the microphone and streams 16 kHz samples until `stop()`. */
export async function startGuardCapture(
  handlers: GuardCaptureHandlers,
  owner: CaptureOwner = { label: 'sentinel', audio: SENTINEL_AUDIO },
): Promise<GuardCapture> {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: TrackProcessorCtor }).MediaStreamTrackProcessor;
  if (typeof Processor !== 'function') throw new GuardCaptureFailed('NO_TRACK_PROCESSOR');

  const id = readMicDeviceId();
  const audio = owner.audio;
  let stream: MediaStream;
  const opening = openMic(owner.label, { audio: id ? { ...audio, deviceId: { exact: id } } : audio });
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    stream = await Promise.race([
      opening,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new GuardCaptureFailed('MIC_FAILED', new Error('getUserMedia timed out'))), OPEN_MS);
      }),
    ]);
  } catch (err) {
    // A stream that arrives AFTER we gave up belongs to nobody: stop it, or
    // the title-bar light stays on until the app quits.
    void opening.then(late => late.getTracks().forEach(t => t.stop()), () => undefined);
    throw err instanceof GuardCaptureFailed ? err : new GuardCaptureFailed(captureErrorOf(err), err);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach(t => t.stop());
    throw new GuardCaptureFailed('NO_MIC');
  }

  let stopped = false;
  let endedSaid = false;
  // Said once, whichever way the microphone went: the 'ended' event (unplugged,
  // revoked) or the readable closing (the title-bar cut stops the track in this
  // same page, and a same-page stop() fires no 'ended').
  const onEnded = (): void => {
    if (stopped || endedSaid) return;
    endedSaid = true;
    handlers.onEnded();
  };
  track.addEventListener('ended', onEnded);

  const reader = new Processor({ track }).readable.getReader();
  let resampler: Resampler | null = null;
  let scratch = new Float32Array(0);

  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done || !value) {
          onEnded();
          break;
        }
        try {
          if (stopped) continue;
          if (!resampler) resampler = new Resampler(value.sampleRate);
          const frames = value.numberOfFrames;
          if (scratch.length < frames) scratch = new Float32Array(frames);
          const plane = scratch.subarray(0, frames);
          // Channel 0 as f32: the format every browser can convert to.
          value.copyTo(plane, { planeIndex: 0, format: 'f32-planar' });
          handlers.onSamples(resampler.push(plane));
        } finally {
          value.close();
        }
      }
    } catch (err) {
      if (!stopped) {
        console.error(`[${owner.label}] microphone read failed:`, err);
        onEnded();
      }
    }
  })();

  return {
    deviceLabel: track.label,
    stop() {
      if (stopped) return;
      stopped = true;
      track.removeEventListener('ended', onEnded);
      reader.cancel().catch(err => console.warn(`[${owner.label}] reader cancel:`, err));
      stream.getTracks().forEach(t => t.stop());
    },
  };
}
