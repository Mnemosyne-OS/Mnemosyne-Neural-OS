// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ttsPipeline — the audio half of read-aloud and of the spoken conversation:
 * the synthesizers, the chunk decoder, the gapless scheduler and the lead a
 * slow engine builds before the first sound.
 *
 * Out of useTextToSpeech.ts (935 lines, verification pass 2026-09-30): the
 * hook keeps the React state and the two speaking loops, this module keeps
 * everything that has no reason to know about React. Every name the hook used
 * to export is re-exported from it.
 *
 * @module components/widgets/chat/ttsPipeline
 */
import { readLocalSpeed, readLocalExaggeration, LOCAL_TTS_ENGINES } from './localTtsEngines';
import { speakingClone, speakingElevenVoice, speakingLocalVoice } from './avatarVoice';
import { trackWarmup, shortModelName } from '../../../lib/voiceTurnStatus';
import {
  readTtsVolume, readTtsEngine, readLocalEngine,
  readElevenKey, readElevenModel, emitTtsFallback,
} from './ttsPreferences';
import { audioCtx, ttsOutput, decodePcm, trimSilence, fadeEdges, leadSecondsFor, engineNeedsLead, noteSpokenSentence, type DecodedChunk } from './ttsAudio';
import { gapMsForChunk, expressivityForChunk, speakableChunk, withSentenceGap } from './ttsChunking';
import { spokenClock } from './spokenClock';

/**
 * Say it in BOTH places: the renderer console for a live session, and the app
 * journal for everything else.
 *
 * 🚨 The audio pipeline is entirely renderer-side, so every number that explains
 * what a listener actually heard — synthesis time, silence added, playback
 * running dry — used to reach DevTools and nothing else: not the log file, not
 * the in-app viewer, not a bug report. A voice fault was missed for exactly that
 * reason (doc 31). Fire-and-forget by construction: telemetry must never delay
 * or break the audio it describes.
 */
let noteBridgeWarned = false;
export function ttsNote(text: string): void {
  console.info(text);
  const note = window.mnemo?.logs?.note;
  // 🚨 `?.` all the way down would make a MISSING bridge produce exactly nothing:
  // no line in the journal, no error, no clue. That is how this shipped broken —
  // the preload binding never landed, the optional call swallowed it, and an
  // empty journal read as "the build is old" for an hour. Absent is not zero:
  // say it once, then stay quiet.
  if (typeof note !== 'function') {
    if (!noteBridgeWarned) {
      noteBridgeWarned = true;
      console.warn('[tts] window.mnemo.logs.note is missing — renderer telemetry is NOT reaching the app journal');
    }
    return;
  }
  try { note(text); } catch { /* a note is never worth a throw */ }
}

/** Controller for a Web Audio playback (so callers can stop it). */
export interface PcmPlayback { stop: () => void }

/**
 * One synthesized chunk as returned by main (base64 s16le PCM).
 *
 * `more` (doc 31 §12.7): the chunk is streamed and this is only its first part;
 * calling it fetches the next part(s), and resolves null when the rest is lost.
 * A part with no `more` is the last one, and may hold no samples at all.
 */
export interface PcmChunk { pcmBase64: string; sampleRate: number; more?: () => Promise<PcmChunk | null> }

/**
 * Synthesize one chunk. `expressivity` is how animated this chunk should land
 * (1 = the engine's default) — see expressivityForChunk. An engine with no
 * delivery knob simply ignores the argument, and one that cannot stream ignores
 * `stream`.
 */
export type Synthesize = (text: string, expressivity: number, opts?: { stream?: boolean }) => Promise<PcmChunk | null>;

/**
 * Handle for streaming speech (voice assistant): push sentences as the model
 * produces them — they synthesize ahead and play gapless; each push's
 * `onStart` fires when ITS audio actually begins (text-reveal sync). `end()`
 * closes the turn; busy state clears once the last audio finishes. Both are
 * safe no-ops after stop() or a newer speak/stream superseded this one.
 */
export interface SpeechStream {
  push(text: string, onStart?: () => void): void;
  end(): void;
}

/** ElevenLabs synthesizer with settings snapshotted at creation. `onError` is
 *  called with the raw failure reason so the caller can surface it (never silent). */
export function makeElevenSynth(
  onError?: (engine: string, reason: string) => void,
  /** [VAULT-GOV] Read at EACH sentence, so main's backstop sees a grounding that
   *  arrived after the stream was opened (doc 77, M2). */
  groundedIn?: () => string[] | undefined,
): Synthesize {
  // The avatar's ElevenLabs voice when it has one (doc 181 §3), else the app's.
  const voiceId = speakingElevenVoice();
  // B5: the key is main's (keys.enc). A copy still in localStorage from an
  // older build is handed over ONCE so main can move it into the store.
  const legacyKey = readElevenKey() || undefined;
  const model = readElevenModel();
  return async (text) => {
    const res = await window.mnemo.tts.elevenSpeak(text, voiceId, legacyKey, model, groundedIn?.());
    if (!res?.success || !res.pcmBase64) {
      const reason = res?.error ?? 'no audio';
      console.warn('[tts] ElevenLabs synthesis failed:', reason);
      onError?.('elevenlabs', reason);
      return null;
    }
    return { pcmBase64: res.pcmBase64, sampleRate: res.sampleRate ?? 24000 };
  };
}

/** Local-engine synthesizer with engine + voice snapshotted at creation. `onError`
 *  is called with the engine + raw failure reason so the caller can surface it. */
export function makeLocalSynth(
  onError?: (engine: string, reason: string) => void,
  /** Which engine THIS surface speaks with; defaults to the read-aloud choice. */
  engineOverride?: string,
  /** The language the text is written in; a voice of another language is swapped for one of it. */
  textLang?: string,
): { engine: string; synth: Synthesize } {
  const engine = engineOverride || readLocalEngine();
  // The avatar's voice for this engine, or one in its language, or the app's choice (doc 181 §3).
  const voice = speakingLocalVoice(engine, textLang);
  // A named voice of the library (doc 181 §10), snapshotted like the rest: a
  // turn never changes voice between two of its sentences.
  const clone = speakingClone(engine);
  const speed = readLocalSpeed();
  // Snapshotted with the rest: a slider moved mid-read must not re-condition the
  // clone between two sentences of the same turn.
  const exaggeration = readLocalExaggeration();
  /**
   * The rest of a streamed chunk (doc 31 §12.7). A lost part is said here and
   * resolves null: the head already played, so there is no fallback voice for
   * it — the chunk stops where its audio stopped, and the next one speaks.
   */
  const pull = (token: string) => async (): Promise<PcmChunk | null> => {
    const res = await window.mnemo.tts.localSpeak(engine, '', voice, speed, undefined, exaggeration, { continuation: token });
    if (!res?.success) {
      ttsNote(`[tts] the rest of a streamed chunk is lost: ${res?.error ?? 'no reply'}`);
      return null;
    }
    return {
      pcmBase64: res.pcmBase64 ?? '',
      sampleRate: res.sampleRate || 24000,
      ...(res.more ? { more: pull(res.more) } : {}),
    };
  };
  return {
    engine,
    synth: async (text, expressivity, opts) => {
      const flow = opts?.stream || clone ? { ...(opts?.stream ? { stream: true } : {}), ...(clone ? { clone } : {}) } : undefined;
      // « 10:00 » said « 10 heures », not « dix heures zéro zéro » (spokenClock).
      const res = await window.mnemo.tts.localSpeak(engine, spokenClock(text, textLang), voice, speed, expressivity, exaggeration, flow);
      if (!res?.success || !res.pcmBase64) {
        const reason = res?.error ?? 'no audio';
        console.warn('[tts] Local TTS synthesis failed:', reason);
        onError?.(engine, reason);
        return null;
      }
      return {
        pcmBase64: res.pcmBase64,
        sampleRate: res.sampleRate ?? 24000,
        ...(res.more ? { more: pull(res.more) } : {}),
      };
    },
  };
}

/** One notice per speak attempt — the synth can fail on every chunk, but the
 *  user needs to be told exactly once. Returns a guarded callback for make*Synth. */
export function onceFallbackNotifier(): (engine: string, reason: string) => void {
  let done = false;
  return (engine, reason) => { if (!done) { done = true; emitTtsFallback(engine, reason); } };
}


/**
 * Decode a synthesized chunk → edge-trimmed, edge-faded samples + a
 * punctuation-aware pause. `next` (the text that will follow, when it is already
 * known) lets the pause tell a real break from a budget cut. `breathMs`
 * overrides the base pause for an ear session.
 *
 * `trace` exists because "there are gaps between the sentences" has TWO possible
 * causes and they call for opposite fixes: the breath we append, or the engine's
 * own padding that trimSilence failed to cut. `cut` near zero on an engine that
 * clearly pauses means its silence sits above the trim threshold and is being
 * kept — shortening the breath would then be treating the wrong number.
 */
function decodeChunk(
  pcmBase64: string, sampleRate: number, text: string, next?: string, breathMs?: number,
  role: PartRole = 'whole',
): { chunk: DecodedChunk; trace: string; audioSec: number } {
  const raw = decodePcm(pcmBase64);
  // [DOC-31 §12.7] The parts of one streamed chunk play back to back: only the
  // chunk's own outer edges are trimmed and faded, and only its last part
  // carries the breath. A seam between two parts is the middle of a word.
  const edges = role === 'head' ? 'head' : role === 'last' ? 'tail' : 'both';
  const trimmed = role === 'middle' ? raw : trimSilence(raw, sampleRate, edges);
  const gapMs = role === 'whole' || role === 'last' ? gapMsForChunk(text, next, breathMs) : 0;
  const samples = withSentenceGap(trimmed, sampleRate, gapMs);
  if (role !== 'middle') fadeEdges(samples, sampleRate, trimmed.length, edges); // fade the audio, not the appended pad
  const ms = (n: number) => Math.round(n / sampleRate * 1000);
  return {
    chunk: { samples, sampleRate },
    trace: `${ms(trimmed.length)}ms speech · cut ${ms(raw.length - trimmed.length)}ms · breath ${gapMs}ms`,
    // The PLAYED duration, breath included — that is what a lead has to cover.
    audioSec: samples.length / sampleRate,
  };
}

/** Where a decoded buffer sits in its chunk: a whole chunk, or one part of a streamed one. */
type PartRole = 'whole' | 'head' | 'middle' | 'last';

/**
 * A decoded chunk, or the first part of a streamed one (doc 31 §12.7).
 * `next` resolves to the following part (null once the rest is lost); `whole`
 * resolves when the chunk's last part has arrived, which is when the engine is
 * free for the next chunk.
 */
export type DecodedPart = DecodedChunk & { next?: Promise<DecodedPart | null>; whole?: Promise<void>; /** The sentence it says. */ text?: string };

/** Start a decoded chunk on the shared context (near-instant). */
function playDecoded(chunk: DecodedChunk, volume: number, onEnded: () => void): PcmPlayback {
  const ctx = audioCtx();
  const buffer = ctx.createBuffer(1, Math.max(1, chunk.samples.length), chunk.sampleRate);
  buffer.copyToChannel(chunk.samples, 0);
  const gain = ctx.createGain();
  gain.gain.value = volume;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(gain);
  gain.connect(ttsOutput());
  let stopped = false;
  src.onended = () => { if (!stopped) { stopped = true; gain.disconnect(); onEnded(); } };
  src.start();
  return { stop: () => { if (!stopped) { stopped = true; try { src.stop(); } catch { /* already stopped */ } gain.disconnect(); } } };
}

/**
 * Play raw 16-bit LE mono PCM (base64) via the Web Audio API — no <audio>
 * element, no codec, no blob/data URL. This is the only path that survives
 * Electron builds without ffmpeg and strict CSP media-src.
 */
export function playPcmBase64(pcmBase64: string, sampleRate: number, volume: number, onEnded: () => void): PcmPlayback {
  const samples = trimSilence(decodePcm(pcmBase64), sampleRate);
  fadeEdges(samples, sampleRate); // no edge clicks on the settings voice test
  return playDecoded({ samples, sampleRate }, volume, onEnded);
}

// ── Long-text chunking ──────────────────────────────────────────────────────────
// The budgets, the sentence splitter and the markdown stripper live in
// ./ttsChunking (imported above and re-exported for the existing importers).

// Warm the configured sidecar once per app session at the FIRST audio act —
// never at mount. Mount-time warming loaded torch + weights on EVERY boot
// (a chat is always on the canvas) and starved the rest of the machine: at
// 86% RAM the Theia image tower could not come up and « Indexer maintenant »
// crawled (field 2026-08-25). The first utterance pays the cold start once,
// with the existing warming UI; every later one is instant.
/**
 * Which engine has already been asked to warm.
 *
 * A boolean here meant that switching engine mid-session left the NEW one cold:
 * the flag was already true, so its spawn fell back to the first sentence — the
 * silence this preload exists to remove, reappearing for anyone who changes
 * voice. Keyed by engine id, it stays once-per-engine.
 */
const localWarmRequested = new Set<string>();
/**
 * Exported so the spoken session can pay this cold start EARLY.
 *
 * It used to fire on the first sentence to be spoken, which put a python spawn,
 * a torch import and weights into VRAM after the model had already answered:
 * measured 2026-08-28, 78 796 ms of "synthesis" for 2 552 ms of speech, on a
 * first utterance — a minute and a quarter of silence that reads as the model
 * thinking, when the model had finished in 1.6 s. Called at session open it
 * overlaps with the human speaking instead.
 *
 * Idempotent by the module flag: calling it early does not make the first
 * sentence warm twice.
 *
 * @param engine The engine the CALLER will speak with. Read-aloud speaks with
 *   `readLocalEngine` (the default); the spoken conversation passes
 *   `readVoiceEngine`. 🚨 With a declared split the orb used to warm read-aloud's
 *   engine and speak with its own, so its first word paid the whole cold start
 *   anyway, and a second model it never used sat in VRAM (doc 31 §13.3). Without
 *   a split both readers return the same id, so nothing is warmed twice.
 */
export function warmLocalIfConfigured(engine: string = readLocalEngine()): void {
  if (readTtsEngine() !== 'local') return;
  if (localWarmRequested.has(engine)) return;
  // 🚨 Only XTTS was warmed here. Every sidecar engine pays the same cold start
  // — python spawn, torch import, weights into VRAM — and with Chatterbox
  // selected the FIRST sentence of the session paid all of it, which is exactly
  // the silence this preload exists to remove. Piper holds nothing between
  // utterances, so it has nothing to warm.
  if (engine === 'piper') return;
  localWarmRequested.add(engine);
  // Watched until it settles: the title bar names this load and its clock
  // while it runs, and says so when it fails (lib/voiceTurnStatus).
  const label = LOCAL_TTS_ENGINES.find(e => e.id === engine)?.name;
  trackWarmup('tts', engine, label ? shortModelName(label) : engine, window.mnemo?.tts?.localWarm?.(engine));
}

/**
 * [DOC-31 §12.7.1] How a later chunk is priced before it asks for a stream:
 * the turn's measured rate, times at least this many characters, plus a margin.
 *
 * Both measured on the journal of 13-15/10 (700 later chunks, 204 holes when
 * nothing streamed). The bare rate misses 10 holes (up to 11 s), the margin
 * brings that to 2 (under 200 ms each) for 52 more asks. The floor is for SHORT
 * chunks: XTTS gives them more audio per character (12 characters, 1.2 s of
 * speech), so under 30 characters a chunk took up to 1.75 times its price at
 * the 90th percentile, and the first live miss after the merge was one of them
 * (25 characters, 1.87 times). It costs 9 asks more in 700.
 *
 * Asking too often costs a streamed chunk's 12-20 % of extra synthesis; asking
 * too rarely leaves a silence. The second is the one a listener hears.
 */
const STREAM_PRICE_MIN_CHARS = 30;
const STREAM_PRICE_MARGIN = 1.25;

/**
 * Sample-accurate gapless PCM pipeline on the shared AudioContext — the SINGLE
 * engine behind both speaking surfaces (read-aloud `speakPcmChunks` and the ∞
 * conversation's `speakStream`). It owns BOTH the sequential synthesis-ahead
 * chain AND the scheduler that starts every decoded chunk exactly where the
 * previous one ends (`src.start(prevEnd)`) — the natural breath lives in each
 * chunk's trimmed margins, so there's no seam mechanic. Extracted so a fluidity
 * fix reaches both surfaces at once (they used to carry near-identical copies
 * that could silently drift apart).
 *
 * The caller drives its own item loop (fixed array vs growable stream) via:
 *   enqueue(i)                — start synth for chunk i (chained, ≤1 in flight)
 *   get(i)                    — decoded chunk i (null on failure/supersede)
 *   schedule(chunk, onStart?) — queue its audio; onStart fires when it begins
 *   waitForCapacity/drain     — backpressure + end-of-turn barriers
 *   untilWoken/wakeUp         — the single-flight park the growable loop uses
 *   stopAll                   — hard stop of all live nodes
 */
export function createGaplessPipeline(opts: {
  ctx: AudioContext;
  isCurrent: () => boolean;                        // false once this turn is superseded/stopped
  getText: (i: number) => string | undefined;      // undefined past the end of the item list
  synthesize: Synthesize;
  label: string;                                   // telemetry tag ('chunk' | 'stream')
  onFirstAudio: () => void;                         // first scheduled chunk: loading → active
  breathMs?: number;                                // ear-session override, snapshotted per turn
  /**
   * [DOC-31 §12.7.1] Ask the engine to stream every chunk whose synthesis would
   * outlast the audio already in hand (the spoken turn only). Chunk 0 always
   * qualifies: nothing plays yet.
   */
  streamWhenBehind?: boolean;
}) {
  const { ctx, isCurrent, getText, synthesize, label, onFirstAudio, breathMs, streamWhenBehind } = opts;

  // ── Sequential synthesis-ahead chain (one request in flight; decoded here,
  //    i.e. while earlier chunks still play). Never rejects: a failed queued
  //    synthesis must not surface as an unhandled rejection during playback. ──
  const queued: Array<Promise<DecodedPart | null>> = [];
  let chain: Promise<unknown> = Promise.resolve();
  // What this engine is actually costing, accumulated as chunks resolve. The
  // prebuffer below is sized from these rather than from a constant: the same
  // code has to serve an engine at 0.05× realtime and one at 1.24×, and only a
  // measurement can tell them apart.
  let synthMsSum = 0;
  let audioSecSum = 0;
  let charsSum = 0;
  // [DOC-31 §12.7.1] When the audio decoded so far would finish playing, on the
  // context clock, if every buffer played as soon as it was decoded. Tracked at
  // DECODE time, not at schedule time: the question it answers is asked the
  // moment the previous chunk resolves, before the turn's loop has scheduled it.
  let projectedEnd = 0;
  const project = (sec: number) => { projectedEnd = Math.max(projectedEnd, ctx.currentTime) + sec; };

  /**
   * [DOC-31 §12.7.1] Whether chunk `i` is asked to stream: its synthesis, priced
   * at this turn's own measured rate, would outlast the audio already in hand.
   * Chunk 0 always is: nothing plays yet.
   *
   * 🚨 This is the silence after chunk 0. Chunk 1 cannot start before chunk 0 is
   * done, so when it takes longer to synthesize than chunk 0 takes to play, a
   * hole opens: 54 of 117 turns on 15/10, median 600 ms. Streaming chunk 0 made
   * it longer by as much as the first sound moved forward. Streamed, chunk 1
   * sounds after its first yield instead of its last.
   *
   * The price carries a margin and a floor (STREAM_PRICE_*): the bare rate
   * missed 10 holes in 204 over 700 later chunks of 13-15/10, and the first live
   * miss after the merge was a 25-character chunk that took 1.87 times its price.
   * 🎭 A price that cannot be made (chunk 0 failed) is not "fast": it streams.
   * Whether a stream really happens stays the sidecar's call, on its own speed.
   */
  const shouldStream = (text: string, i: number): boolean => {
    if (!streamWhenBehind) return false;
    const m = measured();
    const aheadSec = Math.max(0, projectedEnd - ctx.currentTime);
    const synthSec = m
      ? m.factor * m.secPerChar * Math.max(text.length, STREAM_PRICE_MIN_CHARS) * STREAM_PRICE_MARGIN
      : Infinity;
    if (synthSec <= aheadSec) return false;
    if (i > 0) {
      ttsNote(`[tts] ${label} ${i} asks to stream: ≈${Number.isFinite(synthSec) ? synthSec.toFixed(1) : '?'}s`
        + ` to synthesize, ${aheadSec.toFixed(1)}s of audio ahead`);
    }
    return true;
  };

  /**
   * [DOC-31 §12.7] The parts after a streamed head, fetched as soon as each one
   * is decoded — never waiting for playback to ask, since the next part is what
   * the head is buying time for. The chunk counts in `measured()` only at its
   * last part, so a half-heard chunk never passes for the engine's speed.
   */
  const followParts = (
    more: () => Promise<PcmChunk | null>, text: string, i: number, t0: number, sofar: { sec: number; parts: number },
    finish: () => void,
  ): Promise<DecodedPart | null> => {
    if (!isCurrent()) { finish(); return Promise.resolve(null); }
    return more().then((p): DecodedPart | null => {
      if (!p || !isCurrent()) {
        if (!p) ttsNote(`[tts] ${label} ${i} part ${sofar.parts} lost — the chunk stops there`);
        finish();
        return null;
      }
      const last = !p.more;
      // A last part with no samples (the head was the whole chunk) still closes
      // it with its breath.
      const d = decodeChunk(p.pcmBase64, p.sampleRate, text, last ? getText(i + 1) : undefined, breathMs, last ? 'last' : 'middle');
      project(d.audioSec);
      sofar.sec += d.audioSec;
      sofar.parts += 1;
      const part: DecodedPart = d.chunk;
      if (p.more) {
        part.next = followParts(p.more, text, i, t0, sofar, finish);
        return part;
      }
      const elapsed = performance.now() - t0;
      synthMsSum += elapsed;
      audioSecSum += sofar.sec;
      charsSum += text.length;
      ttsNote(`[tts] ${label} ${i}: ${text.length}ch → ${Math.round(elapsed)}ms synth · streamed in ${sofar.parts} parts`
        + ` · ${Math.round(sofar.sec * 1000)}ms played`);
      finish();
      return part;
    }).catch((err: unknown) => {
      ttsNote(`[tts] ${label} ${i} part ${sofar.parts} lost: ${err instanceof Error ? err.message : String(err)}`);
      finish();
      return null;
    });
  };

  const safe = (text: string, i: number): Promise<DecodedPart | null> => {
    const t0 = performance.now();
    // getText(i + 1) is read TWICE on purpose, and the two reads can disagree:
    // the delivery has to be decided BEFORE synthesis, while the pause is only
    // appended after it. On a growable stream the next sentence often lands in
    // between, so the pause gets the better-informed reading of the same seam —
    // and an unknown neighbour simply falls back to punctuation alone in both.
    const expressivity = expressivityForChunk(text, getText(i + 1));
    // ...and only now is the text made speakable: the ellipsis it may still
    // carry was the input to that reading, and must not reach the engine. Same
    // neighbour, so the character it becomes agrees with the delivery just asked.
    return synthesize(speakableChunk(text, getText(i + 1)), expressivity,
      shouldStream(text, i) ? { stream: true } : undefined)
      .then((r): DecodedPart | null => {
        if (r?.more) {
          // [DOC-31 §12.7] The head of a streamed chunk: it plays while the rest
          // is generated, so it is trimmed and faded at its START only.
          const head = decodeChunk(r.pcmBase64, r.sampleRate, text, undefined, breathMs, 'head');
          project(head.audioSec);
          const sofar = { sec: head.audioSec, parts: 1 };
          let finish!: () => void;
          const whole = new Promise<void>((resolve) => { finish = resolve; });
          ttsNote(`[tts] ${label} ${i} first part: ${text.length}ch → ${Math.round(performance.now() - t0)}ms`
            + ` · ${head.trace}`);
          const part: DecodedPart = head.chunk;
          part.text = text;
          part.whole = whole;
          part.next = followParts(r.more, text, i, t0, sofar, finish);
          return part;
        }
        const decoded = r ? decodeChunk(r.pcmBase64, r.sampleRate, text, getText(i + 1), breathMs) : null;
        // Timing telemetry: a gap means synthesis fell behind — this says by how
        // much. The × factor is the delivery asked of the engine, and the silence
        // breakdown says which silence a listener is actually hearing, so an ear
        // session can tie what it hears to what was requested.
        const elapsed = performance.now() - t0;
        if (decoded) {
          project(decoded.audioSec);
          synthMsSum += elapsed;
          audioSecSum += decoded.audioSec;
          charsSum += text.length;
        }
        ttsNote(`[tts] ${label} ${i}: ${text.length}ch ×${expressivity}`
          + ` → ${Math.round(elapsed)}ms synth`
          + (decoded ? ` · ${decoded.trace}` : ''));
        if (decoded) (decoded.chunk as DecodedPart).text = text;
        return decoded?.chunk ?? null;
      })
      .catch((err: unknown) => {
        // Never rejects (see `queued`), but never silently either: a chunk lost
        // here is a sentence the listener does not hear.
        ttsNote(`[tts] ${label} ${i} lost: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      });
  };
  const enqueue = (i: number) => {
    const text = getText(i);
    if (text === undefined || queued[i] !== undefined) return;
    const p = chain.then(() => (isCurrent() && text ? safe(text, i) : null));
    queued[i] = p;
    // A streamed chunk still holds the engine after its head: the next synthesis
    // starts once its LAST part is in, as it would have after one piece.
    chain = p.then(c => c?.whole);
  };
  const get = (i: number): Promise<DecodedPart | null> => queued[i] ?? Promise.resolve(null);

  // ── Sample-accurate scheduler on the shared context ──
  const live = new Set<{ src: AudioBufferSourceNode; gain: GainNode }>();
  let nextStartTime = 0;   // ctx-clock time where the next chunk must begin
  // Counted per CHUNK, never per part: a streamed chunk is scheduled once (its
  // head) and ends once (its last part, played out). Counting parts on either
  // side alone would let `drain` return while the rest of a word still plays.
  let endedCount = 0;
  let scheduledCount = 0;
  // 🚨 [DOC-31 §12.7] While a streamed chunk's parts are still coming, a later
  // chunk waits here. With the lookahead, chunk i+1 is often decoded before the
  // rest of chunk i arrives, and scheduling it at once would put it at the end of
  // i's HEAD, in the middle of i's sentence.
  const waiting: Array<{ chunk: DecodedPart; onStart?: () => void }> = [];
  let streaming = false;
  let wake: (() => void) | null = null;             // one slot: loop awaits are single-flight
  const wakeUp = () => { wake?.(); wake = null; };
  const untilWoken = () => new Promise<void>((resolve) => { wake = resolve; });
  const stopAll = () => {
    for (const node of live) { try { node.src.stop(); } catch { /* not started/finished */ } node.gain.disconnect(); }
    live.clear();
    waiting.length = 0;
    wakeUp();
  };
  /** One chunk on the line: how many of its buffers still play, and whether its last part is in. */
  interface Slot { playing: number; complete: boolean }
  const slotDone = (slot: Slot) => {
    if (slot.playing === 0 && slot.complete) { endedCount += 1; wakeUp(); }
  };
  const startBuffer = (chunk: DecodedChunk, slot: Slot, partIndex: number): number => {
    const buffer = ctx.createBuffer(1, Math.max(1, chunk.samples.length), chunk.sampleRate);
    buffer.copyToChannel(chunk.samples, 0);
    const gain = ctx.createGain();
    gain.gain.value = readTtsVolume();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(ttsOutput());
    const node = { src, gain };
    live.add(node);
    slot.playing += 1;
    src.onended = () => {
      if (!live.has(node)) return;    // stopped via stopAll
      live.delete(node);
      gain.disconnect();
      slot.playing -= 1;
      slotDone(slot);
    };
    const startAt = Math.max(ctx.currentTime, nextStartTime);
    // Underrun telemetry, kept as TELEMETRY. With the guard armed this should
    // stay near zero — the breath advances nextStartTime, so a covered hole is
    // no longer a gap. A number here means the guard did not fire in time, which
    // is worth seeing rather than smoothing over. Inside a streamed chunk it is
    // a hole in a sentence, and says so.
    if (nextStartTime > 0 && startAt - nextStartTime > 0.05) {
      ttsNote(`[tts] ${label} gap ${(startAt - nextStartTime).toFixed(2)}s`
        + (partIndex > 0 ? ` inside a streamed chunk (part ${partIndex})` : '')
        + ' — synthesis behind playback');
    }
    src.start(startAt);
    nextStartTime = startAt + buffer.duration;
    return startAt;
  };
  /** Play a streamed chunk's later parts as they come, then let the waiting chunks through. */
  const followSlot = (next: Promise<DecodedPart | null>, slot: Slot, partIndex: number) => {
    void next.then((part) => {
      if (!isCurrent()) return;
      if (part) startBuffer(part, slot, partIndex);
      if (part?.next) { followSlot(part.next, slot, partIndex + 1); return; }
      slot.complete = true;
      streaming = false;
      slotDone(slot);
      flush();
      wakeUp();
    });
  };
  const flush = () => {
    while (!streaming && waiting.length > 0) {
      const { chunk, onStart } = waiting.shift() as { chunk: DecodedPart; onStart?: () => void };
      const slot: Slot = { playing: 0, complete: !chunk.next };
      const prevEnd = nextStartTime;                 // where the chunk before ends, breath included
      const startAt = startBuffer(chunk, slot, 0);
      // The face on the board reads the sentence's tone when its sound begins.
      if (chunk.text) noteSpokenSentence(chunk.text, startAt - ctx.currentTime);
      scheduledCount += 1;
      if (scheduledCount === 1) onFirstAudio();
      // [DOC-31 §12.7.5] The silence a listener hears after the first sentence,
      // once per turn and 0 included, so turns without a hole are counted too.
      // The `gap` line above only speaks past 50 ms.
      if (scheduledCount === 2) {
        ttsNote(`[tts] ${label} hole after the first chunk: ${Math.round(Math.max(0, startAt - prevEnd) * 1000)}ms`);
      }
      if (onStart) {
        // Fire the reveal when this chunk's audio actually begins (text-reveal sync).
        const delayMs = (startAt - ctx.currentTime) * 1000;
        if (delayMs < 15) onStart();
        else setTimeout(() => { if (isCurrent()) onStart(); }, delayMs);
      }
      if (chunk.next) { streaming = true; followSlot(chunk.next, slot, 1); }
    }
  };
  const schedule = (chunk: DecodedPart, onStart?: () => void) => {
    waiting.push({ chunk, onStart });
    flush();
  };
  // Backpressure: at most `lookahead` chunks scheduled beyond the one playing —
  // bounds wasted synthesis on an early stop. A chunk waiting behind a streamed
  // one counts as scheduled: it is.
  const waitForCapacity = async (lookahead: number) => {
    while (isCurrent() && scheduledCount + waiting.length - endedCount > lookahead) await untilWoken();
  };
  // Wait for every scheduled chunk to finish playing (end-of-turn tail), the
  // parts of a streamed chunk included.
  const drain = async () => {
    while (isCurrent() && (endedCount < scheduledCount || streaming || waiting.length > 0)) await untilWoken();
  };

  /**
   * What has been measured so far, or null while nothing has resolved.
   *
   * ⚠️ `factor` is CLAMPED. The very first chunk of a session can carry a cold
   * model load or a voice conditioning — tens of seconds for two seconds of
   * audio — and taking that at face value would demand an absurd lead for a
   * cost that is paid once and never again.
   *
   * `chars` is how much text the measure covers: a factor read on one short
   * chunk is mostly the engine's cost per CALL, not its speed (doc 31 §12.7.2).
   */
  const measured = (): { factor: number; secPerChar: number; chars: number } | null => {
    if (audioSecSum <= 0 || charsSum <= 0) return null;
    const raw = synthMsSum / 1000 / audioSecSum;
    return { factor: Math.min(3, Math.max(0.01, raw)), secPerChar: audioSecSum / charsSum, chars: charsSum };
  };

  return { enqueue, get, schedule, waitForCapacity, drain, untilWoken, wakeUp, stopAll, measured };
}

/** What createGaplessPipeline hands back. */
export type GaplessPipeline = ReturnType<typeof createGaplessPipeline>;

/** The part of a pipeline the read-aloud lead reads: start, wait, measure. */
export type LeadPipe = Pick<GaplessPipeline, 'enqueue' | 'get' | 'measured'>;

/** Longest silence a click on « read » may buy before the first sound. */
export const PREBUFFER_MAX_MS = 9000;

/**
 * Read-aloud only: hold the first sound until enough audio is buffered that the
 * rest can play without a hole.
 *
 * 🚨 The whole idea rests on one measurement and one asymmetry. Measured
 * 2026-08-19 on an RTX 4050 Laptop, off the app: Chatterbox synthesizes at
 * **1.24× realtime** — slower than speech — so the gapless scheduler falls behind
 * cumulatively and a hole opens after sentences. No engine setting fixes that
 * (fp16 was measured at 13.57×, ten times worse, and removed). But a CONVERSATION
 * cannot wait and a READ-ALOUD can: the surface, not the engine, is where the
 * problem is solvable.
 *
 * The arithmetic: with total audio `A` and factor `f`, starting playback once `B`
 * seconds of audio are buffered means synthesis finishes at `f·A` and playback at
 * `f·B + A`. Gapless requires `f·A ≤ f·B + A`, i.e.
 *
 *     B ≥ A · (f − 1) / f
 *
 * At f = 1.24 a 20 s reply needs ≈3.9 s of buffered audio, costing ≈4.8 s of
 * wall clock. Painful in a conversation, unremarkable after clicking "read".
 *
 * ⚠️ Below PREBUFFER_MIN_FACTOR (ttsAudio) nothing waits AT ALL — Piper, XTTS and every cloud
 * voice run faster than speech and already play seamlessly. This must stay
 * byte-identical for them, or a fix for one engine becomes a regression for the
 * rest.
 *
 * ⚠️ PREBUFFER_MAX_MS bounds the harm rather than the benefit: on a very long text
 * the full lead would be tens of seconds, so the read starts anyway with a partial
 * lead — fewer holes rather than none. An unbounded wait would be a worse bug than
 * the one being fixed.
 *
 * Returns how many chunks were resolved before playback (the lead), or null
 * when the turn was superseded while it waited. Out of the hook (verification
 * pass 2026-09-30) so the wiring of the threshold is testable: before, only
 * the pure formula was, and M22 survived.
 */
export async function buildReadAloudLead(
  pipe: LeadPipe, chunks: readonly string[], lookahead: number, isCurrent: () => boolean,
): Promise<number | null> {
  // Chunk 0 is what measures the engine; everything after it is decided from
  // that measurement rather than from a constant.
  let lead = 0;                       // chunks already resolved before playback
  for (let k = 0; k <= lookahead; k++) pipe.enqueue(k);
  const firstChunk = await pipe.get(0);
  if (!isCurrent()) return null;
  const m = firstChunk ? pipe.measured() : null;
  if (m && engineNeedsLead(m.factor) && chunks.length > 1) {
    const totalChars = chunks.reduce((n, c) => n + c.length, 0);
    const totalAudio = totalChars * m.secPerChar;
    const needSec = leadSecondsFor(totalAudio, m.factor);
    let haveSec = firstChunk ? firstChunk.samples.length / firstChunk.sampleRate : 0;
    const t0 = performance.now();
    let k = 1;
    while (haveSec < needSec && k < chunks.length && performance.now() - t0 < PREBUFFER_MAX_MS) {
      for (let j = k; j <= k + lookahead; j++) pipe.enqueue(j);
      const c = await pipe.get(k);
      if (!isCurrent()) return null;
      if (!c) break;                  // a failed chunk is the main loop's business
      haveSec += c.samples.length / c.sampleRate;
      k += 1;
    }
    lead = k;
    ttsNote(`[tts] prebuffer: ${m.factor.toFixed(2)}× realtime`
      + ` → held ${Math.round(performance.now() - t0)}ms for ${haveSec.toFixed(1)}s of lead`
      + ` (needed ${needSec.toFixed(1)}s of ${totalAudio.toFixed(0)}s)`);
  }
  return lead;
}
