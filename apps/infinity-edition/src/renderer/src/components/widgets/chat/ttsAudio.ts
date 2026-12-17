// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chat/ttsAudio.ts — turning base64 PCM into something audible, gaplessly.
 *
 * One shared AudioContext, the analyser the orb's level meter reads, and the
 * three signal operations every chunk goes through before it plays: decode,
 * trim, fade.
 *
 * All three exist because of a specific audible defect:
 *   • ONE context for all playback — creating one per chunk cost 30-150 ms of
 *     audio-thread startup on Windows, which is an audible hole at every chunk
 *     seam. A warm context starts a buffer in ~1-5 ms.
 *   • trimSilence — synthesizers pad their output; the padding stacks up into a
 *     stutter across a long reply.
 *   • fadeEdges — an 8 ms ramp at each end. Cutting a waveform mid-cycle clicks.
 *
 * @module chat/ttsAudio
 */
import type { OwnedBytes, OwnedFloats } from '../../../../../shared/lib/ownedBuffer';

/** One chunk decoded and edge-trimmed, ready to start instantly. */
export interface DecodedChunk { samples: OwnedFloats; sampleRate: number }

// One shared AudioContext for all playback: creating a context per chunk cost
// 30-150 ms of audio-thread startup on Windows — an audible hole at every
// chunk seam. A warm context starts a buffer in ~1-5 ms.
let sharedCtx: AudioContext | null = null;
let sharedAnalyser: AnalyserNode | null = null;
export function audioCtx(): AudioContext {
  const AudioCtx: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
    sharedAnalyser = null;
    ctxStale = false;
    watchOutputDevice();
  }
  if (sharedCtx.state === 'suspended') void sharedCtx.resume().catch(() => { /* resumes on next gesture */ });
  return sharedCtx;
}

/**
 * The shared context, rebuilt first when the system's default output changed
 * since it was made. Called where a NEW turn of speech starts, never mid-turn:
 * the nodes of a turn all belong to one context.
 *
 * 🪤 Field 2026-12-11: a Bluetooth speaker (JBL) connected while the app ran
 * made the voice play chopped, « comme des coupures de Bluetooth », until a
 * Ctrl+R rebuilt the context. The context keeps the output it was born on.
 *
 * A context a media element is wired to (the music tap) is never rebuilt: an
 * element can be wired only once, and closing its context would mute it.
 */
export function freshAudioCtx(): AudioContext {
  if (sharedCtx && ctxStale && !ctxPinned && sharedCtx.state !== 'closed') {
    console.info('[tts] default audio output changed: the voice gets a new audio context');
    const old = sharedCtx;
    sharedCtx = null;
    void old.close().catch((err: unknown) => console.warn('[tts] closing the old audio context failed:', err));
  }
  return audioCtx();
}

/** Marks the shared context as carrying a media element (see freshAudioCtx). */
export function pinAudioCtx(): void { ctxPinned = true; }

let ctxStale = false;
let ctxPinned = false;
let watching = false;
let defaultOutput: string | null = null;

/** The label of the system's default output, as Chromium lists it ('default' entry). */
async function readDefaultOutput(): Promise<string | null> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.find(d => d.kind === 'audiooutput' && d.deviceId === 'default')?.label ?? null;
}

/** Notes, once per window, when the default output becomes another device. */
function watchOutputDevice(): void {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (watching || !md?.addEventListener) return;
  watching = true;
  const check = async (): Promise<void> => {
    try {
      const now = await readDefaultOutput();
      if (defaultOutput !== null && now !== defaultOutput) ctxStale = true;
      defaultOutput = now;
    } catch (err) {
      console.warn('[tts] reading the audio outputs failed:', err);
    }
  };
  void check();
  md.addEventListener('devicechange', () => { void check(); });
}

/** Test-only: forget the module's context and watch state. */
export function __resetAudioCtxForTests(): void {
  sharedCtx = null; sharedAnalyser = null; ctxStale = false; ctxPinned = false; watching = false; defaultOutput = null;
}

/**
 * Shared analyser tapping ALL TTS playback — playback routes gain → analyser →
 * destination (transparent to the audio). Lets the voice orb move a mouth in
 * sync with the actual voice. `getTtsLevel()` = current loudness, 0..1.
 */
export function ttsOutput(): AnalyserNode {
  const ctx = audioCtx();
  if (!sharedAnalyser) {
    sharedAnalyser = ctx.createAnalyser();
    sharedAnalyser.fftSize = 256;
    sharedAnalyser.smoothingTimeConstant = 0.6;
    sharedAnalyser.connect(ctx.destination);
  }
  return sharedAnalyser;
}

const _levelBuf = new Uint8Array(256);
/** Current TTS loudness (0..1), read from the shared analyser — drives lip-sync. */
export function getTtsLevel(): number {
  if (!sharedAnalyser) return 0;
  sharedAnalyser.getByteTimeDomainData(_levelBuf);
  let sum = 0;
  for (let i = 0; i < _levelBuf.length; i++) { const x = ((_levelBuf[i] ?? 128) - 128) / 128; sum += x * x; }
  return Math.min(1, Math.sqrt(sum / _levelBuf.length) * 4.5); // scaled for visible mouth movement
}

/**
 * Current TTS spectrum, written into `out` (one byte magnitude per frequency
 * bin of the shared analyser: 128 bins at fftSize 256). Drives the light behind
 * the orb, which needs to know WHERE the energy of her voice sits.
 *
 * 🚨 Returns false and leaves `out` alone while nothing has ever played. It
 * never goes through `ttsOutput()`: that CREATES an AudioContext, and a paint
 * loop must not open one.
 */
export function getTtsSpectrum(out: OwnedBytes): boolean {
  if (!sharedAnalyser) return false;
  sharedAnalyser.getByteFrequencyData(out);
  return true;
}

/**
 * Seconds of audio that must be buffered before playback starts, so a synthesis
 * SLOWER than speech still plays without a hole.
 *
 * With total audio `A` and a realtime factor `f` (synthesis seconds per audio
 * second), starting once `B` seconds are buffered puts the end of synthesis at
 * `f·A` and the end of playback at `f·B + A`. Gapless requires the first not to
 * exceed the second:
 *
 *     f·A ≤ f·B + A     ⟹     B ≥ A · (f − 1) / f
 *
 * 🚨 Returns 0 for any engine at or under realtime, which is most of them — Piper,
 * XTTS and every cloud voice already outrun speech, and making them wait would
 * turn a fix for one engine into a regression for the rest.
 */
export function leadSecondsFor(totalAudioSec: number, factor: number): number {
  if (!(totalAudioSec > 0) || !(factor > 1)) return 0;
  return totalAudioSec * (factor - 1) / factor;
}

/** Under this realtime factor the engine already outruns speech (doc 40 §4bis). */
export const PREBUFFER_MIN_FACTOR = 1.05;

/**
 * Whether a measured engine must build a lead before playing at all.
 *
 * 🚨 False at or under 1.05× so Piper, XTTS and the cloud voices keep a path
 * identical to the one before the lead existed: nothing waits. The margin over
 * 1.0 absorbs the measurement noise of a single first chunk. Verification pass
 * 2026-09-30: both call sites read the constant inline and no test held it.
 */
export function engineNeedsLead(factor: number | null | undefined): boolean {
  return typeof factor === 'number' && factor > PREBUFFER_MIN_FACTOR;
}

/** Decode base64 s16le mono PCM to Float32 samples. */
export function decodePcm(pcmBase64: string): OwnedFloats {
  const bin = atob(pcmBase64);
  const sampleCount = bin.length >> 1;
  const f32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const lo = bin.charCodeAt(i * 2);
    const hi = bin.charCodeAt(i * 2 + 1);
    f32[i] = (((lo | (hi << 8)) << 16) >> 16) / 32768; // little-endian, sign-extended
  }
  return f32;
}

/**
 * Trim edge silence to a small anti-clip margin (~30 ms each side). TTS engines
 * (XTTS especially) pad their output with a VARIABLE amount of TRUE silence;
 * stripping it to a fixed floor makes every chunk start/end consistently, so the
 * sentence-end pause is owned by `withSentenceGap` (below) instead of XTTS's
 * unpredictable padding.
 *
 * EXPERIMENT (symmetric opposite): a HIGH floor (~-46 dB) + tight 15 ms margin.
 * Keeping more of XTTS's faint low-level texture (a very low floor + wide
 * margin) sounded MORE robotic, not less — that quiet "room tone" between
 * words is synthetic. So this trims aggressively: cut close to real speech
 * level, leaving only a hair of margin. A/B against the permissive end; the
 * sweet spot is likely between the two.
 */
export function trimSilence(samples: OwnedFloats, sampleRate: number, edges: AudioEdges = 'both'): OwnedFloats {
  const threshold = 0.005;
  let a = 0;
  let b = samples.length;
  if (edges !== 'tail') while (a < b && Math.abs(samples[a] ?? 0) < threshold) a++;
  if (edges !== 'head') while (b > a && Math.abs(samples[b - 1] ?? 0) < threshold) b--;
  if (a >= b) return samples.subarray(0, 0); // all silence
  const head = Math.min(a, Math.round(sampleRate * 0.015));
  const tail = Math.min(samples.length - b, Math.round(sampleRate * 0.015));
  return samples.subarray(a - head, b + tail);
}

/**
 * Which edges of a buffer face silence (doc 31 §12.7). A chunk played whole has
 * both. A streamed chunk arrives in parts that play back to back: its head
 * faces silence only before it, its last part only after it, and the seams
 * between parts must stay untouched — a trim or a fade there is a cut in a word.
 */
export type AudioEdges = 'both' | 'head' | 'tail';

/**
 * Short raised fade on the audio edges (~8 ms). Cutting/​padding at a non-zero
 * sample clicks, and a hard-cut expressive tail sounds "coupé"; a brief
 * fade-out lets the last sound decay INTO the pause naturally (and a fade-in
 * removes onset clicks). Mutates `samples` in place; fades only the first/last
 * `audioLen` samples so an appended silent pad stays silent.
 */
const EDGE_FADE_MS = 8;
export function fadeEdges(samples: Float32Array, sampleRate: number, audioLen = samples.length, edges: AudioEdges = 'both'): void {
  const fade = Math.min(audioLen >> 1, Math.round(sampleRate * EDGE_FADE_MS / 1000));
  for (let i = 0; i < fade; i++) {
    const g = (i + 1) / (fade + 1);
    if (edges !== 'tail') samples[i] = (samples[i] ?? 0) * g;        // fade-in (head)
    const j = audioLen - 1 - i;
    if (edges !== 'head') samples[j] = (samples[j] ?? 0) * g;        // fade-out (tail → into the pad)
  }
}

/**
 * The sentences the voice has scheduled, each with when its sound starts (performance.now), for a
 * face that shows their tone. Read by time rather than by timer: a stopped turn leaves nothing armed.
 */
let spoken: Array<{ text: string; at: number }> = [];

/** Called by the player when a sentence's sound is scheduled to start `inSec` from now. */
export function noteSpokenSentence(text: string, inSec: number): void {
  const now = performance.now();
  // Keep the one being said and those still to come; a sentence is scheduled after the one before.
  const saying = spoken.findLastIndex(s => s.at <= now);
  spoken = [...spoken.slice(Math.max(0, saying)), { text, at: now + Math.max(0, inSec) * 1000 }];
}

/** The sentence being said, or the last one said (its `at` tells when it began); null before any. */
export function getSpokenSentence(now = performance.now()): { text: string; at: number } | null {
  let said: { text: string; at: number } | null = null;
  for (const s of spoken) if (s.at <= now) said = s;
  return said;
}
