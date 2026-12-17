// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeDictation — the microphone a cartridge speaks into, held by the
 * HOST (doc 123, 2026-09-23, "le chat vocal ça fonctionne comme le bot
 * telegram ?").
 *
 * A cartridge is a cross-origin iframe: its `getUserMedia` is fenced by the
 * Permissions Policy of the frame element, and opening that fence would hand
 * the microphone to every cartridge at once. So the frame never touches the
 * device. It asks the host to LISTEN, the host records with the same door the
 * chat's dictation uses (`openMic`, counted by the mic light), transcribes with
 * the engine the person chose in Settings › Voice, and hands back TEXT. Through
 * THIS door the cartridge sees words, never audio. A cartridge that needs the
 * sound itself (a music app recording a voice) asks for it through
 * `cartridgeMic` (doc 249 §18), under its own permission, `mic:record`, whose
 * consent sentence says the app receives the recording.
 *
 * One recording at a time, for the whole host: a second cartridge asking while
 * one listens is told `MIC_BUSY`, never silently queued. A recording nobody
 * stops (the frame died mid-sentence) ends itself at {@link MAX_LISTEN_MS} and
 * its words wait for a `stop` that may never come — the device is released the
 * moment the ceiling fires, which is the half that matters. The other half:
 * those orphaned words must not hold the SLOT. Until the verifier pass on doc
 * 123 (2026-09-27) they did, and every cartridge — the reopened cockpit
 * included — was told `MIC_BUSY` until the app restarted. A recording the
 * ceiling ended is now evicted by the next `start`, whoever asks.
 *
 * Every dependency is injected so the rule is testable without a browser:
 * the mic, the recorder, the decoder, the engine probe and the two
 * transcribers.
 * @module cartridgeDictation
 */
import type { SttAvailability } from '../../components/widgets/chat/sttModels';
import { resolveSttEngine } from '../../components/widgets/chat/sttModels';

/** Longest listen the host keeps a cartridge's microphone open for. */
export const MAX_LISTEN_MS = 120_000;
/** Below this the clip is silence or a click, not speech — the chat's own floor. */
export const MIN_SPEECH_SECONDS = 0.4;
export const MIN_SPEECH_RMS = 0.006;

export type DictationError =
  | 'MIC_BUSY'
  | 'NOT_LISTENING'
  | 'NO_ENGINE'
  | 'NO_SPEECH'
  | 'MIC_FAILED'
  | 'TRANSCRIPTION_FAILED';

export interface DictationRecorder {
  start(): void;
  stop(): void;
  /** Fires once with the recorded bytes after stop(). */
  onData(cb: (blob: Blob | null) => void): void;
}

export interface DictationDeps {
  /** Opens the device (the chat's `openMic`, so the mic light counts it). */
  openMic: (label: string) => Promise<MediaStream>;
  makeRecorder: (stream: MediaStream) => DictationRecorder;
  /** A recorded blob → mono 16 kHz PCM, what Whisper wants. */
  decode: (blob: Blob) => Promise<Float32Array>;
  /** Which engines can answer right now, as `stt:status` reports them. */
  availability: () => Promise<SttAvailability | null>;
  /** The person's choice in Settings › Voice, read at stop time. */
  chosenLocal: () => boolean;
  isGpuModel: () => boolean;
  model: () => string;
  transcribeLocal: (pcm: Float32Array, lang: string | undefined, model: string) => Promise<{ success: boolean; text?: string; error?: string }>;
  transcribeCloud: (pcm: Float32Array, lang: string | undefined) => Promise<{ success: boolean; text?: string; error?: string }>;
  clean: (text: string) => string;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
}

export interface ListenResult {
  text: string;
  /** Measured length of the clip, seconds. */
  seconds: number;
  engine: 'local' | 'cloud';
  /** The ceiling ended the recording before the cartridge did. */
  ceilingHit: boolean;
}

interface Active {
  pluginId: string;
  recorder: DictationRecorder;
  stream: MediaStream;
  startedAt: number;
  /** Set when the ceiling stopped the recorder; the bytes then wait here. */
  ended: Promise<Blob | null> | null;
  ceilingHit: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export interface Dictation {
  start(pluginId: string): Promise<{ startedAt: number; maxMs: number }>;
  stop(pluginId: string, lang?: string): Promise<ListenResult>;
  cancel(pluginId: string): { cancelled: boolean };
  /** What a `start` would find: an engine, and whether someone else holds the mic. */
  status(): Promise<{ available: boolean; engine: 'local' | 'cloud' | null; busy: boolean }>;
  /** Test seam. */
  active(): { pluginId: string } | null;
}

export function dictationError(code: DictationError, detail?: string): Error {
  return new Error(detail ? `${code}: ${detail}` : code);
}

/** The RMS of a clip — the chat's speech floor, so a click is refused the same way. */
export function clipRms(pcm: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < pcm.length; i++) { const s = pcm[i] ?? 0; energy += s * s; }
  return Math.sqrt(energy / (pcm.length || 1));
}

export function createDictation(deps: DictationDeps): Dictation {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? setTimeout;
  const clearTimer = deps.clearTimer ?? clearTimeout;
  let active: Active | null = null;

  const release = (a: Active) => {
    if (a.timer !== undefined) clearTimer(a.timer);
    a.timer = undefined;
    for (const t of a.stream.getTracks()) t.stop();
  };

  /** Ask the recorder for its bytes once. Safe to call twice: the second call gets the same promise. */
  const endRecording = (a: Active): Promise<Blob | null> => {
    if (a.ended) return a.ended;
    a.ended = new Promise<Blob | null>((resolve) => {
      a.recorder.onData((blob) => resolve(blob));
      try { a.recorder.stop(); } catch { resolve(null); }
    });
    release(a);
    return a.ended;
  };

  const engineNow = async (): Promise<'local' | 'cloud' | null> => {
    const availability = await deps.availability();
    const choice = resolveSttEngine(availability, { chosenLocal: deps.chosenLocal(), isGpuModel: deps.isGpuModel() });
    // A GPU model in batch mode transcribes locally too — the chat's own reading.
    if (choice === 'stream' || choice === 'local') return 'local';
    return choice;
  };

  return {
    async start(pluginId) {
      // The ceiling already released the device: what waits is words nobody
      // came back for. They never hold the microphone against a new listen.
      if (active?.ceilingHit) active = null;
      if (active) throw dictationError('MIC_BUSY', active.pluginId === pluginId ? 'already listening' : 'another cartridge is listening');
      // Refuse BEFORE opening the device: a mic that opens for nothing is a
      // light that turns on and a person who talks to no one.
      if ((await engineNow()) === null) throw dictationError('NO_ENGINE');
      let stream: MediaStream;
      try {
        stream = await deps.openMic(`cartridge dictation (${pluginId})`);
      } catch (err) {
        throw dictationError('MIC_FAILED', err instanceof Error ? err.message : String(err));
      }
      // Two starts raced across the await: the second opened a device nobody
      // will ever stop. Close it and say so.
      if (active) {
        for (const t of stream.getTracks()) t.stop();
        throw dictationError('MIC_BUSY', 'a start raced this one');
      }
      const a: Active = { pluginId, recorder: deps.makeRecorder(stream), stream, startedAt: now(), ended: null, ceilingHit: false, timer: undefined };
      active = a;
      a.timer = setTimer(() => { a.ceilingHit = true; void endRecording(a); }, MAX_LISTEN_MS);
      try {
        a.recorder.start();
      } catch (err) {
        release(a);
        active = null;
        throw dictationError('MIC_FAILED', err instanceof Error ? err.message : String(err));
      }
      return { startedAt: a.startedAt, maxMs: MAX_LISTEN_MS };
    },

    async stop(pluginId, lang) {
      const a = active;
      if (!a || a.pluginId !== pluginId) throw dictationError('NOT_LISTENING');
      active = null;
      const blob = await endRecording(a);
      if (!blob) throw dictationError('NO_SPEECH', 'nothing recorded');
      const engine = await engineNow();
      if (engine === null) throw dictationError('NO_ENGINE');
      let pcm: Float32Array;
      try {
        pcm = await deps.decode(blob);
      } catch (err) {
        throw dictationError('TRANSCRIPTION_FAILED', err instanceof Error ? err.message : String(err));
      }
      const seconds = pcm.length / 16_000;
      if (seconds < MIN_SPEECH_SECONDS || clipRms(pcm) < MIN_SPEECH_RMS) throw dictationError('NO_SPEECH');
      const res = engine === 'local'
        ? await deps.transcribeLocal(pcm, lang, deps.model())
        : await deps.transcribeCloud(pcm, lang);
      if (!res.success || typeof res.text !== 'string') throw dictationError('TRANSCRIPTION_FAILED', res.error);
      const text = deps.clean(res.text);
      if (!text.trim()) throw dictationError('NO_SPEECH', 'transcript empty');
      return { text, seconds, engine, ceilingHit: a.ceilingHit };
    },

    cancel(pluginId) {
      const a = active;
      if (!a || a.pluginId !== pluginId) return { cancelled: false };
      active = null;
      // Drop the bytes: nobody asked for words.
      void endRecording(a);
      return { cancelled: true };
    },

    async status() {
      const engine = await engineNow();
      return { available: engine !== null, engine, busy: active !== null && !active.ceilingHit };
    },

    active: () => (active ? { pluginId: active.pluginId } : null),
  };
}

/** The production recorder: MediaRecorder over the opened stream, webm/opus by default. */
export function mediaRecorderFor(stream: MediaStream): DictationRecorder {
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let cb: ((blob: Blob | null) => void) | null = null;
  rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  rec.onstop = () => {
    const type = rec.mimeType || 'audio/webm';
    cb?.(chunks.length ? new Blob(chunks, { type }) : null);
  };
  return {
    start: () => rec.start(),
    stop: () => rec.stop(),
    onData: (fn) => { cb = fn; },
  };
}
