// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * audioDecode — turn a recorded audio Blob into mono PCM Float32. Uses an
 * OfflineAudioContext to decode + resample entirely in the renderer (no extra
 * deps).
 *
 * Two rates, for two jobs:
 *   - **16 kHz** for Whisper (transformers.js), which expects exactly that.
 *   - **24 kHz** for a voice-CLONING reference. 16 kHz throws away everything
 *     above 8 kHz, and that band carries much of what makes a voice recognisable
 *     — sibilance, breath, the edge of a timbre. XTTS and Chatterbox are both
 *     trained on 24 kHz references, so handing them a 16 kHz clip costs
 *     likeness for nothing.
 */

const TARGET_RATE = 16_000;
/** Reference-audio rate for voice cloning. See the note above. */
export const CLONE_RATE = 24_000;

/** Decode + downmix to mono at `rate`. */
export async function blobToPcm(blob: Blob, rate: number): Promise<Float32Array> {
  const arrayBuf = await blob.arrayBuffer();

  // Decode with a regular AudioContext (handles webm/opus, mp4, wav…).
  const AudioCtx: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
  } finally {
    decodeCtx.close().catch(() => {});
  }

  // Downmix to mono and resample via an offline render.
  const frames = Math.ceil(decoded.duration * rate);
  const offline = new OfflineAudioContext(1, frames, rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

/** Speech-to-text path: Whisper wants 16 kHz exactly. */
export function blobToPcm16k(blob: Blob): Promise<Float32Array> {
  return blobToPcm(blob, TARGET_RATE);
}

/**
 * The samples of `pcm`, as a plain `ArrayBuffer` holding exactly those samples.
 *
 * 🪤 `pcm.buffer` is the wrong thing to hand over, in two ways that arrive
 * together. It is typed `ArrayBufferLike`, so it may be a `SharedArrayBuffer`
 * — which the STT bridge's `ArrayBuffer` parameter and `postMessage`'s
 * transfer list both refuse — and it ignores the view's `byteOffset` and
 * `byteLength`, so a `subarray` of a longer recording hands over the WHOLE
 * recording. The reader on the far side does `new Float32Array(buf)` over all
 * of it and transcribes audio nobody asked about, quietly and plausibly.
 *
 * Every caller today passes a tight view, which is why neither half has ever
 * shown. Copying from the typed array makes that irrelevant rather than
 * true-for-now, and the type then follows the fix instead of a cast covering
 * it up.
 */
export function pcmBuffer(pcm: Float32Array): ArrayBuffer {
  return new Float32Array(pcm).buffer;
}

/** Encode mono Float32 PCM into a 16-bit WAV (accepted by OpenAI/Gemini STT). */
export function pcmToWav(pcm: Float32Array, sampleRate = TARGET_RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);          // PCM chunk size
  view.setUint16(20, 1, true);           // format = PCM
  view.setUint16(22, 1, true);           // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true);           // block align
  view.setUint16(34, 16, true);          // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);

  let off = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i] ?? 0));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return buf;
}
