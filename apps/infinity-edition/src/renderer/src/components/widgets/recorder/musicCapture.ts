// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * musicCapture — the computer's sound alone, at the sound card's own rate, in
 * stereo (doc 249 §6).
 *
 * The second audio graph of the Recorder, and deliberately not a parameter of
 * the first. `dualCapture` goes through the chat's `createPcmContext()`: a
 * 16 kHz context and a mono tap, tuned for Whisper. Everything above 8 kHz is
 * gone and so is the stereo image, which is right for speech and useless for
 * music.
 *
 * What differs here:
 *  - 🚨 NO microphone. Nothing in this file calls `getUserMedia`. A music take
 *    is what the machine plays, never what the room says.
 *  - the loopback is asked with `echoCancellation`, `noiseSuppression` and
 *    `autoGainControl` at `false`: three treatments made for a voice, each of
 *    which would rewrite a piece of music.
 *  - the AudioContext is created with NO sample rate, so it runs at the output
 *    device's own rate and nothing is resampled down to 16 kHz.
 *  - the tap reads TWO channels and sends them interleaved (L R L R).
 *
 * 🎭 The format is REPORTED, never assumed: the rate is the one the context
 * actually runs at, the channel count is the one the tap actually reads. Both
 * travel with every chunk, and main writes them into the WAV header and the
 * manifest. A machine that gives 44.1 kHz gets a 44.1 kHz file.
 *
 * ⚠️ A ScriptProcessorNode, like `pcmCapture`: this app ships no AudioWorklet,
 * and a first one would have to be proven under the app's CSP before a take
 * depends on it. Same muted sink as there, for the same reason.
 *
 * ⛔ None of this graph has been seen running: jsdom has no Web Audio. The
 * tests exercise the arithmetic (interleaving, chunking, the measured format)
 * and the setup and teardown against a FAKE context.
 *
 * @module widgets/recorder/musicCapture
 */
import { floatToInt16, openLoopback, type SystemAudioFailure } from './dualCapture';

/** What the samples sent to main are. Measured, see the module header. */
export interface MusicFormat {
  /** Frames per second of the context the tap runs in. */
  sampleRate: number;
  /** Channels the tap reads and interleaves: 1 or 2. */
  channels: number;
}

/**
 * The audio half of the loopback request.
 *
 * Each of the three is a voice treatment. Left on, the canceller would hunt
 * for an echo in a drum loop, the suppressor would take a hi-hat for noise,
 * and the gain control would pump the level between two notes.
 */
export const MUSIC_AUDIO_CONSTRAINTS: Readonly<MediaTrackConstraints> = Object.freeze({
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
});

/** A ScriptProcessor buffer: 4096 frames, 85 ms at 48 kHz. */
const BUFFER_FRAMES = 4096;

export interface MusicCaptureOptions {
  /** About one second of interleaved Int16 PCM, with the format it is in. */
  onChunk: (pcm: Int16Array, format: MusicFormat) => void;
  /** RMS of each buffer, across every channel, for the level meter. */
  onLevel?: (rms: number) => void;
  chunkMs?: number;
}

export interface MusicCapture {
  /** What every chunk of this capture is. */
  format: MusicFormat;
  /** Flush the trailing chunk, release the graph and every track. Idempotent. */
  stop: () => Promise<void>;
}

/**
 * A capture, or why there is none.
 *
 * 🎭 The same three refusals as `dualCapture`, and they stay three: "this
 * machine cannot", "the request was refused" and "the stream carried no audio"
 * send somebody to three different next steps. In this mode a refusal is the
 * WHOLE answer: there is no microphone to fall back on.
 */
export type MusicCaptureStart = { capture: MusicCapture } | { failure: SystemAudioFailure };

/**
 * The format of what the tap will send.
 *
 * @param contextRate `AudioContext.sampleRate`: the rate the samples really
 *   are at once they reach the tap, whatever the device behind them runs at.
 * @param reportedChannels `MediaStreamTrack.getSettings().channelCount`. A
 *   track that says ONE channel is tapped in mono: writing it as stereo would
 *   be two copies of the same signal under a header that claims an image.
 *   Anything else, including a track that says nothing, is tapped in stereo.
 * @throws BAD_SAMPLE_RATE when the context reports no usable rate.
 */
export function measuredFormat(contextRate: number, reportedChannels: number | undefined): MusicFormat {
  const sampleRate = Math.round(contextRate);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new Error('BAD_SAMPLE_RATE');
  return { sampleRate, channels: reportedChannels === 1 ? 1 : 2 };
}

/**
 * Planar channels to one interleaved array: L R L R.
 *
 * The length is that of the SHORTEST channel: a frame that lacks a channel is
 * not a frame, and padding it would shift every sample after it.
 */
export function interleave(channels: readonly Float32Array[]): Float32Array {
  const count = channels.length;
  if (count === 0) return new Float32Array(0);
  const frames = Math.min(...channels.map(c => c.length));
  const out = new Float32Array(frames * count);
  for (let c = 0; c < count; c++) {
    const src = channels[c] as Float32Array;
    for (let i = 0; i < frames; i++) out[i * count + c] = src[i] ?? 0;
  }
  return out;
}

/** RMS across every sample of every channel. 0 for an empty buffer, never NaN. */
export function rmsOf(channels: readonly Float32Array[]): number {
  let sum = 0;
  let n = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) { const x = ch[i] ?? 0; sum += x * x; }
    n += ch.length;
  }
  return n === 0 ? 0 : Math.sqrt(sum / n);
}

/** Frames in one chunk of `chunkMs` at this rate. At least one. */
export function chunkFrames(sampleRate: number, chunkMs: number): number {
  return Math.max(1, Math.round((sampleRate * chunkMs) / 1000));
}

export interface MusicChunker {
  /** Take one buffer of planar channels. The arrays are copied: the engine reuses them. */
  push: (channels: readonly Float32Array[]) => void;
  /** Send what was gathered since the last chunk, as a shorter chunk. */
  flush: () => void;
}

/**
 * Gathers buffers and sends them as interleaved Int16 chunks of about
 * `chunkMs`. No Web Audio in here, so the rule is tested as arithmetic.
 *
 * A chunk is always a whole number of frames: main refuses anything else
 * (`BAD_CHUNK`), because half a frame would swap left and right from there on.
 */
export function createMusicChunker(
  format: MusicFormat,
  chunkMs: number,
  onChunk: (pcm: Int16Array, format: MusicFormat) => void,
): MusicChunker {
  const target = chunkFrames(format.sampleRate, chunkMs);
  let parts: Float32Array[] = [];
  let frames = 0;
  const flush = (): void => {
    if (frames === 0) return;
    const merged = new Float32Array(frames * format.channels);
    let o = 0;
    for (const p of parts) { merged.set(p, o); o += p.length; }
    parts = [];
    frames = 0;
    onChunk(floatToInt16(merged), format);
  };
  return {
    push(channels) {
      // Exactly the channels the format declares: a buffer that brings fewer
      // is not interleaved under a header that promises more.
      if (channels.length < format.channels) return;
      const inter = interleave(channels.slice(0, format.channels));
      if (inter.length === 0) return;
      parts.push(inter);
      frames += inter.length / format.channels;
      if (frames >= target) flush();
    },
    flush,
  };
}

/** An AudioContext at the output device's own rate: no `sampleRate` asked. */
function createNativeContext(): AudioContext {
  const AudioCtx: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new AudioCtx();
}

/**
 * Tap one stream into the chunker, every channel of the format.
 *
 * Does not own the context or the stream. The processor is routed through a
 * MUTED gain and its output buffers are zeroed, as in `pcmCapture.tapStream`:
 * a ScriptProcessor only runs while connected, and whatever sits in its output
 * buffer is played. Here that matters twice, because what is played is what
 * the loopback records: an audible output would be captured again, a second
 * later, on top of the music.
 */
function tapChannels(
  ctx: AudioContext,
  stream: MediaStream,
  format: MusicFormat,
  chunker: MusicChunker,
  onLevel?: (rms: number) => void,
): { stop: () => void } {
  const src = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(BUFFER_FRAMES, format.channels, format.channels);
  const muteSink = ctx.createGain();
  muteSink.gain.value = 0;

  processor.onaudioprocess = (e) => {
    const data: Float32Array[] = [];
    for (let c = 0; c < format.channels; c++) data.push(e.inputBuffer.getChannelData(c));
    if (onLevel) onLevel(rmsOf(data));
    chunker.push(data);
    for (let c = 0; c < e.outputBuffer.numberOfChannels; c++) e.outputBuffer.getChannelData(c).fill(0);
  };

  src.connect(processor);
  processor.connect(muteSink);
  muteSink.connect(ctx.destination);

  return {
    stop: () => {
      processor.onaudioprocess = null;
      chunker.flush(); // the trailing partial second belongs to the take
      try { processor.disconnect(); src.disconnect(); muteSink.disconnect(); } catch (err) { console.warn('[recorder] music capture: a node was already disconnected', err); }
    },
  };
}

/**
 * Open the loopback and start sending chunks.
 *
 * ⚠️ Main must have been told first (`recorder.start(…, 'music')`): that call
 * arms the loopback gate, and the request below is refused until it is.
 *
 * @returns the capture, or the refusal. Throws only when the Web Audio graph
 *   itself cannot be built, after releasing everything it had opened.
 */
export async function startMusicCapture(opts: MusicCaptureOptions): Promise<MusicCaptureStart> {
  const chunkMs = opts.chunkMs ?? 1000;
  const res = await openLoopback(MUSIC_AUDIO_CONSTRAINTS);
  if ('failure' in res) return { failure: res.failure };
  const stream = res.stream;

  // 🚨 The stream is live from here on. If building the graph throws, the
  // exception must not leave a loopback tap behind with nobody holding a
  // reference to stop it (the same care as `startDualCapture`).
  let ctx: AudioContext | undefined;
  let tap: { stop: () => void } | undefined;
  let format: MusicFormat;
  try {
    ctx = createNativeContext();
    format = measuredFormat(ctx.sampleRate, stream.getAudioTracks()[0]?.getSettings?.().channelCount);
    // A context born suspended never calls onaudioprocess: the stream is open,
    // no frame arrives, no error is raised (pcmCapture, 2026-10-05). Not
    // awaited: without a gesture resume() can stay pending.
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(err => console.warn('[recorder] music capture: audio context resume failed — no audio will arrive', err));
    }
    tap = tapChannels(ctx, stream, format, createMusicChunker(format, chunkMs, opts.onChunk), opts.onLevel);
  } catch (err) {
    tap?.stop();
    stream.getTracks().forEach(t => t.stop());
    await ctx?.close().catch(closeErr => { console.warn('[recorder] music capture: the audio context did not close after a failed setup', closeErr); });
    throw err;
  }

  // Reaching here means the try block completed: both were assigned.
  const graph = ctx;
  const running = tap;
  let stopped = false;
  return {
    capture: {
      format,
      stop: async () => {
        // Idempotent: the stop button and the unmount both reach here.
        if (stopped) return;
        stopped = true;
        running.stop();
        stream.getTracks().forEach(t => t.stop());
        await graph.close().catch(err => { console.warn('[recorder] music capture: the audio context did not close', err); });
      },
    },
  };
}
