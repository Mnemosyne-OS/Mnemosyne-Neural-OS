// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pcmCapture — continuous 16 kHz mono Float32 PCM capture for LIVE streaming STT.
 *
 * Unlike useMicRecorder (MediaRecorder → one webm blob on stop = batch), this
 * taps the mic through a Web Audio graph and emits raw PCM chunks as they arrive,
 * so the sidecar can transcribe while the user is still speaking.
 *
 * The AudioContext is created at 16 kHz so the graph resamples for us — no manual
 * resampling. A ScriptProcessorNode collects frames; connecting it to destination
 * is silent (we never write its output buffer), so there's no mic feedback.
 *
 * `tapStream` is the graph itself, exported because the conversation recorder
 * runs TWO of them (microphone + system loopback) in one AudioContext. The
 * muted-sink detail below is the kind of thing that must exist once.
 */
import { openMic } from './micDevice';

export interface PcmCapture {
  /** Stop capture, flush any tail chunk, release the mic. */
  stop: () => Promise<void>;
  /**
   * Send the frames gathered since the last chunk NOW, as a shorter chunk.
   * [DOC-31 §12.10] A pass asked of the sidecar must hear the audio up to the
   * moment it is asked: up to a second of it, often the last word, would
   * otherwise still be waiting here for the next chunk boundary. [DOC-31 §12.9]
   * The end of a sentence flushes too, when the transcription has not yet
   * read the last loud frame. Optional for
   * a stand-in capture: without it the pass misses those frames, and the
   * sidecar, finding words after the pass, declines to serve it.
   */
  flush?: () => void;
}

export const PCM_SAMPLE_RATE = 16_000;
const SR = PCM_SAMPLE_RATE;

/** An AudioContext at the capture rate, resolving the webkit-prefixed name. */
export function createPcmContext(): AudioContext {
  const AudioCtx: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new AudioCtx({ sampleRate: SR });
}

export interface StreamTap {
  /** Detach from the graph and flush the trailing partial chunk. Leaves the
   *  context and the stream alone — the caller owns both. */
  stop: () => void;
  /** Hand over the frames gathered so far without waiting for a full chunk. */
  flush: () => void;
}

/**
 * Tap one MediaStream into chunked Float32 PCM.
 *
 * Does NOT own the context or the stream: a caller running two taps closes the
 * context once, and a caller that got its stream from elsewhere stops it
 * itself.
 */
export function tapStream(
  ctx: AudioContext,
  stream: MediaStream,
  onChunk: (pcm: Float32Array) => void,
  chunkMs = 1000,
  /**
   * Per-frame RMS level (~256 ms cadence) — lets a caller run VAD off the same
   * graph. `samples` is the frame's length: a caller that counts them knows
   * where each frame sits in the audio it sent (doc 31 §12.9).
   */
  onLevel?: (rms: number, samples?: number) => void,
): StreamTap {
  const src = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  // A ScriptProcessorNode only runs while connected to the graph, but whatever is
  // in its OUTPUT buffer is played. We never fill it, and on some engines that
  // buffer is left holding the input (or uninitialised garbage) → an audible
  // low buzz/"fart" out the speakers during capture. Route it through a MUTED
  // gain (and zero the output buffer each callback) so the node still pulls but
  // is guaranteed silent.
  const muteSink = ctx.createGain();
  muteSink.gain.value = 0;

  let acc: Float32Array[] = [];
  let accLen = 0;
  const chunkSamples = Math.round((SR * chunkMs) / 1000);
  const flush = () => {
    if (accLen === 0) return;
    const merged = new Float32Array(accLen);
    let o = 0;
    for (const a of acc) { merged.set(a, o); o += a.length; }
    acc = []; accLen = 0;
    onChunk(merged);
  };

  processor.onaudioprocess = (e) => {
    const data = e.inputBuffer.getChannelData(0);
    if (onLevel) {
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const x = data[i] ?? 0; sum += x * x; }
      onLevel(Math.sqrt(sum / data.length), data.length);
    }
    acc.push(new Float32Array(data)); // copy — the underlying buffer is reused
    accLen += data.length;
    if (accLen >= chunkSamples) flush();
    e.outputBuffer.getChannelData(0).fill(0); // guarantee silence out the speakers
  };

  src.connect(processor);
  processor.connect(muteSink);
  muteSink.connect(ctx.destination); // muted sink — keeps the processor pulling, no audible output

  return {
    stop: () => {
      processor.onaudioprocess = null;
      flush(); // send the trailing partial chunk
      try { processor.disconnect(); src.disconnect(); muteSink.disconnect(); } catch { /* already torn down */ }
    },
    flush,
  };
}

export async function startPcmCapture(
  onChunk: (pcm: Float32Array) => void,
  chunkMs = 1000,
  onLevel?: (rms: number, samples?: number) => void,
  /** Who the title bar names as holding the mic (micDevice label). */
  label = 'dictation',
): Promise<PcmCapture> {
  const stream = await openMic(label);
  const ctx = createPcmContext();
  // A context born 'suspended' (Chromium's autoplay policy, or one opened
  // while the window is in the background) never calls onaudioprocess: the
  // mic is open, no frame arrives, no error is raised — the orb listened to
  // nothing for 70 s on 2026-10-05. Resume it, and say so when it was needed.
  if (ctx.state === 'suspended') {
    window.mnemo?.logs?.note?.('[listen] audio context started suspended — resuming it');
    // Not awaited: without a gesture resume() can stay pending, and the mic
    // must not hang on it — the listen watchdog catches a context that never runs.
    void ctx.resume().catch(err => console.warn('[listen] audio context resume failed — no audio will arrive', err));
  }
  const tap = tapStream(ctx, stream, onChunk, chunkMs, onLevel);

  return {
    stop: async () => {
      tap.stop();
      stream.getTracks().forEach(t => t.stop());
      await ctx.close().catch(() => { /* ignore */ });
    },
    flush: tap.flush,
  };
}
