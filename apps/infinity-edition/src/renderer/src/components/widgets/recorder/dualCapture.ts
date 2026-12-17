// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dualCapture — the microphone and the system mix, as two separate streams.
 *
 * This is the whole trick of the recorder: the mic is the human at this
 * machine, the loopback is everyone else, and keeping them apart labels the
 * speakers with no diarisation model at all (see main/recorder/recorderSession).
 *
 * 🚨 Echo cancellation stays ON for the microphone — the default constraints
 * `micDevice.openMic` applies — and that is not an oversight carried over from
 * the assistant: without it the remote
 * party's voice comes back through the speakers into the mic and lands on BOTH
 * tracks, which is exactly the separation we are here to get.
 *
 * ⚠️ `getDisplayMedia` is asked with `video: true` because Chromium requires
 * the video half of a display-media request to be satisfiable. Main answers
 * with a screen source and `audio: 'loopback'`; the video track is stopped the
 * instant the stream arrives and nothing ever reads a frame of it.
 *
 * 🎭 A machine that cannot give us system audio still records the human. The
 * capture REPORTS which tracks it actually got — it never claims a `them`
 * track it did not obtain, because main would then be asked to write chunks
 * into a file it never opened.
 */
import { openMic } from '../chat/micDevice';
import { createPcmContext, tapStream, type StreamTap } from '../chat/pcmCapture';

export type TrackName = 'me' | 'them';

/** Why the system mix is not being recorded, when it is not. */
export type SystemAudioFailure = 'unsupported' | 'denied' | 'no-audio-track';

export interface DualCaptureOptions {
  /** Whether to even try for the system mix. False = microphone only. */
  wantSystemAudio: boolean;
  /** One chunk of Int16 PCM at 16 kHz, ready for the IPC channel. */
  onChunk: (track: TrackName, pcm: Int16Array) => void;
  /** Per-frame RMS, for the level meters. */
  onLevel?: (track: TrackName, rms: number) => void;
  chunkMs?: number;
}

export interface DualCapture {
  /** Whether the system mix is actually being recorded. */
  systemAudio: boolean;
  /** Why not, when not. Absent when `systemAudio` is true. */
  systemAudioFailure?: SystemAudioFailure;
  /** Release both graphs and every track. Idempotent. */
  stop: () => Promise<void>;
}

/**
 * Float32 [-1, 1] → Int16, clamped.
 *
 * Clamping matters: a loopback stream can exceed 1.0 on a loud passage, and
 * an unclamped `x * 32768` wraps around — a burst of full-scale noise in the
 * middle of a sentence, which is worse than the clipping it came from.
 */
export function floatToInt16(pcm: Float32Array): Int16Array {
  const out = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const x = pcm[i] ?? 0;
    const c = x < -1 ? -1 : x > 1 ? 1 : x;
    out[i] = c < 0 ? c * 0x8000 : c * 0x7fff;
  }
  return out;
}

/**
 * Ask for the system mix. Resolves to null (with a reason) rather than
 * throwing — a refused loopback must not take the microphone down with it.
 *
 * Exported because the music capture asks the SAME way (musicCapture.ts): the
 * video half that only satisfies Chromium, and the three refusals, must exist
 * once.
 *
 * @param audio The audio half of the request. `true` for a conversation; the
 *   music capture passes its three « do not process » constraints.
 */
export async function openLoopback(
  audio: boolean | MediaTrackConstraints = true,
): Promise<{ stream: MediaStream } | { failure: SystemAudioFailure }> {
  const md = navigator.mediaDevices as MediaDevices & {
    getDisplayMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  };
  if (typeof md.getDisplayMedia !== 'function') return { failure: 'unsupported' };
  let stream: MediaStream;
  try {
    stream = await md.getDisplayMedia({ audio, video: true });
  } catch {
    // Main refused (gate shut, wrong platform, sub-frame) or the request threw.
    return { failure: 'denied' };
  }
  // The video half was only ever there to satisfy Chromium.
  stream.getVideoTracks().forEach(t => { t.stop(); stream.removeTrack(t); });
  if (stream.getAudioTracks().length === 0) {
    stream.getTracks().forEach(t => t.stop());
    return { failure: 'no-audio-track' };
  }
  return { stream };
}

export async function startDualCapture(opts: DualCaptureOptions): Promise<DualCapture> {
  const chunkMs = opts.chunkMs ?? 1000;
  // The microphone first: it is the track that must exist. If it fails, the
  // caller gets the exception and nothing has been opened.
  const micStream = await openMic('recorder');

  let sysStream: MediaStream | null = null;
  let failure: SystemAudioFailure | undefined;
  if (opts.wantSystemAudio) {
    const res = await openLoopback();
    if ('stream' in res) sysStream = res.stream;
    else failure = res.failure;
  }

  // 🚨 Both streams are live from here on. If building the Web Audio graph
  // throws (an AudioContext that refuses to construct, a MediaStreamSource
  // that rejects the stream), the exception must not leave a live microphone
  // and a live loopback tap behind with nobody holding a reference to stop
  // them — exactly the "worst thing this feature could do" the module header
  // warns about, just reached from setup instead of from an unmount.
  let ctx: AudioContext | undefined;
  const taps: StreamTap[] = [];
  try {
    ctx = createPcmContext();
    const graph = ctx;
    const tapFor = (track: TrackName, stream: MediaStream) =>
      taps.push(tapStream(
        graph,
        stream,
        (pcm) => opts.onChunk(track, floatToInt16(pcm)),
        chunkMs,
        opts.onLevel ? (rms) => opts.onLevel?.(track, rms) : undefined,
      ));

    tapFor('me', micStream);
    if (sysStream) tapFor('them', sysStream);
  } catch (err) {
    for (const t of taps) t.stop();
    micStream.getTracks().forEach(t => t.stop());
    sysStream?.getTracks().forEach(t => t.stop());
    await ctx?.close().catch(() => { /* already closed, or never opened */ });
    throw err;
  }

  // Reaching here means the try block above completed without throwing, so
  // `ctx` was assigned — this only restates that fact for the type checker.
  const graph = ctx as AudioContext;

  let stopped = false;
  return {
    systemAudio: sysStream !== null,
    ...(failure ? { systemAudioFailure: failure } : {}),
    stop: async () => {
      // Idempotent: the stop button and the unmount both reach here, and the
      // second caller must not throw at a graph that is already gone.
      if (stopped) return;
      stopped = true;
      for (const t of taps) t.stop();
      micStream.getTracks().forEach(t => t.stop());
      sysStream?.getTracks().forEach(t => t.stop());
      await graph.close().catch(() => { /* already closed */ });
    },
  };
}
