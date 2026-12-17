// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationListen — hands-free listening with voice-activity detection.
 *
 * Two paths, chosen per the active STT engine:
 *   ✦ stream — LIVE transcription (local GPU sidecar): PCM streams to the sidecar
 *              as you speak, so the final text is ready the instant you stop. VAD
 *              (off the same audio graph) only decides end-of-utterance; because
 *              nothing is lost while it waits, it can give more room to think.
 *   ✦ batch  — record → transcribe the whole clip on stop (cloud / worker models).
 * Either way it auto-stops ~2s after you stop talking and returns the text — the
 * back-and-forth that makes the voice assistant a real conversation.
 */
import { useCallback, useRef, useState } from 'react';
import { openMic } from '../../widgets/chat/micDevice';
import type { OwnedBytes } from '../../../../../shared/lib/ownedBuffer';
import { blobToPcm16k, pcmBuffer, pcmToWav } from '../../widgets/chat/audioDecode';
import { readSttModel, isGpuSidecarModel, resolveSttEngine } from '../../widgets/chat/sttModels';
import { cleanTranscript, heardLine, transcriptPairOrThrow, type TranscriptPair } from '../../widgets/chat/sttCorrections';
import { startPcmCapture, type PcmCapture } from '../../widgets/chat/pcmCapture';
import { ORB_LISTEN_MIC } from '../../../lib/voiceTurnStatus';
import { markUserVoice, ROOM_LISTENER } from '../../../lib/userVoice';
import { withCeiling, isSttTimeout, STT_START_CEILING_MS, MIC_CEILING_MS } from '../../widgets/chat/sttCeiling';
import { foldLetters, sentenceEnding, silenceBudgetMs, OPEN_SILENCE_MS, type SentenceEnding } from './endOfSentence';

/**
 * Is this live partial evidence that someone is speaking? It must have
 * CHANGED since the last one (the sidecar repeats a settled text) and carry
 * real words (two letters or digits, after the phantom blocklist).
 *
 * 🪤 [DOC-31 §12.6] Changed WORDS, not changed characters: the sidecar often
 * re-sends the same words with a mark added (« de la pluie » → « de la
 * pluie ? ») once it has heard the silence after them. That is the end of a
 * sentence arriving, not speech, and counting it as voice restarted the
 * end-of-sentence wait exactly when it had just become shorter.
 */
export function isSpeechPartial(cleaned: string, previous: string): boolean {
  if (foldLetters(cleaned) === foldLetters(previous)) return false;
  return (cleaned.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}

/**
 * Is this partial the assistant's name and nothing else (once, or repeated:
 * « Irina. Irina. »), in a turn whose microphone has not heard a single frame
 * of voice yet? Then it is a phantom of the name, not speech. Repeated counts
 * too because a held-back phantom lets the listen run its full no-speech
 * wait, and Whisper keeps writing on that silence.
 *
 * 🎤 Field 2026-12-11: after each of her own questions the orb listened again,
 * the microphone stayed under the speech gate for the whole listen, and
 * Whisper wrote « Irina » twelve times in three minutes. Words count as speech
 * whatever the volume (the quiet voice of 2026-10-04, below), so each phantom
 * went through as a sentence and she answered every one, aloud, to nobody.
 * Only the name ALONE is held back: a quiet sentence that carries more than
 * the name still counts, and so does the name once the mic has heard a voice.
 *
 * @param cleaned - The partial, after the phantom blocklist
 * @param name - The assistant's name; none = nothing is held back
 * @param micVoiceMs - How long the microphone heard voice so far in this turn
 */
export function isPhantomName(cleaned: string, name: string | null | undefined, micVoiceMs: number): boolean {
  if (micVoiceMs > 0 || !name) return false;
  const folded = foldLetters(name);
  const heard = foldLetters(cleaned);
  // Wordless partials are not the name: they keep their own path.
  return folded !== '' && heard !== '' && heard.split(folded).every(rest => rest.trim() === '');
}

const START_RMS = 0.022;          // above this = speech (raised to ignore room noise)
/**
 * Silence after speech → end of utterance, when the words heard so far end on
 * nothing: room to breathe / pause to think mid-sentence on a long message.
 * A sentence the transcription has closed waits less (endOfSentence.ts, §12.6).
 */
const STOP_SILENCE_MS = OPEN_SILENCE_MS;
/** [DOC-31 §12.6] A pause at least this long that the person broke is journaled. */
const RESUMED_PAUSE_LOG_MS = 600;
const MIN_SPEECH_MS = 280;        // need this much *cumulative* voice before it counts (noise gate)
const NO_SPEECH_MS = 7000;        // give up if nothing said
const MAX_UTTERANCE_MS = 60000;   // hard cap (long messages: up to 1 min)
/**
 * [DOC-31 §12.5] Silence after which the caller hears of a pause (and may look
 * up memory for the words so far). Frames come every ~256 ms, so this fires on
 * the second silent frame: late enough to skip the gaps between words, early
 * enough to finish a ~0.5 s retrieval well inside the end-of-sentence wait.
 */
const PAUSE_MS = 500;
/** No audio frame from the mic for this long = the capture died (frames come every ~100 ms). */
const MIC_SILENT_MS = 3000;
/** [DOC-31 §12.9] The capture's rate, and its frame when a stand-in does not say. */
const AUDIO_SR = 16_000;
const FRAME_SAMPLES = 4096;
/**
 * [DOC-31 §12.9] How long past the end-of-sentence wait the orb still waits for
 * the transcription to read the last loud frame. Past it the sidecar is late or
 * stuck, and holding the turn for the 60 s cap would be worse.
 */
const COVERAGE_GRACE_MS = 2000;
/** [DOC-31 §12.9] A word ending this far past the last loud frame counts as said under the threshold. */
const QUIET_MARGIN_MS = 256;
const QUIET_MARGIN_SAMPLES = (QUIET_MARGIN_MS * AUDIO_SR) / 1000;
/**
 * [DOC-31 §12.10] How long the orb waits for the pass it asked during a silence.
 * Past it, no pass is asked again in this listen. The sidecar may still be
 * running it: the stop that follows waits behind it there, on main's own bound.
 */
const PEEK_CEILING_MS = 15_000;

const wordCount = (text: string): number => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
/** Median of a non-empty list (the journal only asks once it holds a value). */
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const hi = s[mid] ?? 0;
  return s.length % 2 ? hi : Math.round(((s[mid - 1] ?? hi) + hi) / 2);
};

export type ListenError = 'no-speech' | 'mic-denied' | 'no-engine' | string;

/**
 * What the microphone itself carried during a listen that ended as no-speech.
 * « No sentence » is said both by a person who kept quiet and by a microphone
 * that sends nothing; only the level tells them apart (field 2026-10-22: the
 * orb told Tony to check his mic because he had not spoken).
 * `peakRms` is the loudest frame, null when no frame arrived at all; `stalled`
 * means the frames stopped coming mid-listen (the watchdog ended it).
 */
export interface ListenLevel { peakRms: number | null; stalled: boolean }

/**
 * Under this RMS a frame is digital silence (−80 dBFS). A working microphone
 * in any room stays above it for a whole listen; a muted or unplugged one
 * sends zeros.
 */
export const DIGITAL_SILENCE_RMS = 1e-4;

/**
 * Did this silent listen prove the microphone dead? Only when its frames
 * stopped, none arrived, or every one was digital silence. A level nobody
 * read (undefined) proves nothing: the orb never blames a microphone it did
 * not measure.
 */
export function micProvedDead(level: ListenLevel | undefined): boolean {
  if (!level) return false;
  return level.stalled || level.peakRms === null || level.peakRms < DIGITAL_SILENCE_RMS;
}

/**
 * The GPU sidecar holds ONE stream for the whole window. Two starts in the
 * same tick (two orbs open, or one orb re-armed twice) each opened a mic and
 * both pushed into that one stream, so every word reached Whisper twice and
 * came back doubled («Irina, Irina, Quelle est la météo… Ajakas, Ajakas»,
 * log 2026-10-02). The newest start owns the stream; an older one that is
 * still starting or capturing stands down on its own, and never calls
 * streamStop (that would close the newer session).
 */
let liveStreamSession = 0;
/** [DOC-31 §12.10] Numbers the passes asked during a silence; with the session, an id no other listen reuses. */
let peekSeq = 0;


/** Concatenates 16 kHz mono PCM chunks into one WAV — best-effort, for
 *  speaker verification alongside a transcript. Never throws: a probe clip
 *  is an optional extra, and a caller with none just skips verification. */
function chunksToWav(chunks: Float32Array[]): ArrayBuffer | null {
  const len = chunks.reduce((n, c) => n + c.length, 0);
  if (len === 0) return null;
  const merged = new Float32Array(len);
  let o = 0;
  for (const c of chunks) { merged.set(c, o); o += c.length; }
  try { return pcmToWav(merged); }
  catch (err) { console.warn('[listen] verify clip: could not encode the utterance — no speaker check this turn', err); return null; }
}

/** Same best-effort contract, from the batch path's recorded Blob (any
 *  codec — decoded the same way the transcript itself is). */
async function blobToVerifyWav(blob: Blob): Promise<ArrayBuffer | null> {
  try { return pcmToWav(await blobToPcm16k(blob)); }
  catch (err) { console.warn('[listen] verify clip: could not decode the recording — no speaker check this turn', err); return null; }
}

/**
 * Which engine would transcribe the next listen, or null when none can. Exported
 * for the called orb (doc 159 C), which shows its text field on a machine
 * where she cannot hear: the SAME answer the listen gets, never a second guess.
 */
export async function resolveEngine(): Promise<'stream' | 'local' | 'cloud' | null> {
  const model = readSttModel();
  const status = (await window.mnemo.stt.status(model))?.data;
  return resolveSttEngine(status, {
    chosenLocal: localStorage.getItem('mnemo:chat_stt_engine') === 'local',
    isGpuModel: isGpuSidecarModel(model),
  });
}

/** One start's caller: what it is told and what it asked for (see `start`). */
interface ListenArgs {
  lang: string | undefined;
  onResult: (text: string, wav: ArrayBuffer | null) => void;
  onError: (e: ListenError, level?: ListenLevel) => void;
  onSpeechEnd?: () => void;
  onPartial?: (text: string) => void;
  keepVerifyClip: boolean;
  onPause?: (words: string, from: 'pause' | 'pass') => void;
  onPassStale?: () => void;
  context?: string | null;
  /** Heard alone on a silent microphone, this name is a phantom (isPhantomName). */
  assistantName?: string | null;
}

/**
 * The refs, setter and stable callbacks every listen step writes through.
 * Built inside `start` on each call: all of them keep their identity for the
 * life of the hook (refs, a setter, callbacks with no dependency), and `who`
 * and `toHer` are already in `start`'s dependency array.
 */
interface ListenKit {
  streamRef: { current: MediaStream | null };
  ctxRef: { current: AudioContext | null };
  recRef: { current: MediaRecorder | null };
  rafRef: { current: number | null };
  chunksRef: { current: Blob[] };
  cancelledRef: { current: boolean };
  captureRef: { current: PcmCapture | null };
  offPartialRef: { current: (() => void) | null };
  verifyChunksRef: { current: Float32Array[] };
  contextRef: { current: string | null };
  setListening: (on: boolean) => void;
  cleanup: () => void;
  transcribeBatch: (blob: Blob, lang: string | undefined, engine: 'local' | 'cloud') => Promise<TranscriptPair>;
  toHer: boolean;
  who: string;
}

/** The pass asked of the sidecar during a silence (doc 31 §12.10). */
interface PeekAsk { id: string; sentAt: number; ms?: number; queuedMs?: number }

/** One streamed start: its number on the sidecar's one stream, and its own mic and partial listener. */
interface StreamSession {
  kit: ListenKit;
  a: ListenArgs;
  session: number;
  // This start's own mic and partial listener. The refs may already hold a
  // NEWER start's, so standing down must touch only these.
  ownCapture: PcmCapture | null;
  ownOffPartial: (() => void) | null;
  stoodDown: boolean;
}

/** What one streamed turn has heard so far, from the moment the sidecar answered. */
interface StreamTurn {
  s: StreamSession;
  t0: number;
  lastFrame: number;
  lastVoice: number;
  speechMs: number;
  hasSpoken: boolean;
  finalizing: boolean;
  // What the mic carried, for a listen that ends without a sentence (ListenLevel).
  peakRms: number | null;
  stalled: boolean;
  lastPartialText: string;
  // The `lastVoice` a pause was already reported for: one call per pause.
  pauseReportedFor: number;
  // [DOC-31 §12.6] The last frame the MICROPHONE heard voice in. `lastVoice`
  // also moves when new words arrive late from the sidecar, so the silence it
  // measures is shorter than the one the person actually left.
  lastSoundAt: number;
  // The ending that chose the end-of-sentence wait, and the pauses the person
  // broke (how long, after which ending): what a shorter wait would have cut.
  endedOn: SentenceEnding;
  brokenPauses: string[];
  // [DOC-31 §12.9] The audio clock. Every level frame adds its samples, so
  // a position in the audio (the sidecar's seconds since the stream started)
  // has a time on the wall: the earliest `now − samples heard` is when the
  // first sample was captured. Positions, not times, decide coverage: a
  // wall-clock comparison lands a few ms short even on a frame already read.
  heardSamples: number;
  audioT0: number;
  lastSoundSample: number;               // end of the last frame above START_RMS
  coveredSample: number | null;          // null: no partial said what it read (an older sidecar)
  flushedFor: number;                    // the strong frame a missing coverage already flushed for
  closedShortBy: number;                 // samples the transcription had not read when the grace ran out
  lastWordSample: number | null;
  lateMs: number[];                      // a partial's arrival minus the time its last word was said
  stepMs: number[];
  wordsAt: Array<{ sample: number; words: number }>;
  // [DOC-31 §12.10] The final pass asked of the sidecar during the silence,
  // which the stop serves instead of running it again. [DOC-31 §12.14] A
  // new pause asks again as soon as the one in flight is stale: main holds
  // a pass until the one before it has answered, and never sends a held
  // pass that a newer one replaced, so a stale pass not yet sent costs
  // nothing, and one already running costs only its rest (the next ask
  // used to wait for its answer: 2.7 s from ask to ready on the slow turns
  // of 27/10).
  peek: PeekAsk | null;
  peekOff: string | null;                // why no pass is asked again in this listen
  peeksSent: number;
  // [DOC-31 §12.13] The pass whose words went to onPause('pass'), until the
  // microphone hears voice after it.
  handedPass: string | null;
  // The name's phantom was journaled once for this turn (isPhantomName).
  phantomNoted: boolean;
}

/** A newer start reopened the one sidecar stream: it owns the stream now. */
const superseded = (s: StreamSession): boolean => s.session !== liveStreamSession;

/** Hands this start's own mic and partial listener back, once. */
function standDown(s: StreamSession): void {
  if (s.stoodDown) return; s.stoodDown = true;
  const { kit } = s;
  s.ownOffPartial?.();
  if (kit.offPartialRef.current === s.ownOffPartial) kit.offPartialRef.current = null;
  const ours = kit.captureRef.current === s.ownCapture;
  s.ownCapture?.stop().catch(err => console.warn('[listen] superseded mic capture failed to stop — the microphone may still be open', err));
  if (ours) { kit.captureRef.current = null; kit.setListening(false); }
}

/** The turn's clock and counters, started the moment the sidecar answered. */
function openTurn(s: StreamSession): StreamTurn {
  const t0 = Date.now();
  return {
    s, t0, lastFrame: t0, lastVoice: t0, speechMs: 0, hasSpoken: false, finalizing: false,
    peakRms: null, stalled: false, lastPartialText: '', pauseReportedFor: -1, lastSoundAt: t0,
    endedOn: 'open', brokenPauses: [],
    heardSamples: 0, audioT0: Number.POSITIVE_INFINITY, lastSoundSample: 0, coveredSample: null,
    flushedFor: -1, closedShortBy: 0, lastWordSample: null, lateMs: [], stepMs: [], wordsAt: [],
    peek: null, peekOff: null, peeksSent: 0, handedPass: null, phantomNoted: false,
  };
}

// 🚨 Stale = the MICROPHONE heard voice after it was asked, and nothing
// else. A partial bringing new words is not that: the frames flushed with
// the request carry the last word, and the sidecar answers for them just
// before it starts the pass, so that partial lands after the request by
// construction — counting it threw the pass away on half the turns. A
// voice too quiet for the gate is the sidecar's to find, in the audio
// after the pass, before it serves it.
const peekStale = (t: StreamTurn): boolean => t.peek !== null && t.lastSoundAt > t.peek.sentAt;

/** Drops the pass `own` when it is still the one in hand: no pass is asked again in this listen. */
function dropPeek(t: StreamTurn, own: PeekAsk, why: string): void {
  if (t.peek === own) { t.peek = null; t.peekOff = why; }
}

function sendPeek(t: StreamTurn): void {
  const own: PeekAsk = { id: `${t.s.session}.${++peekSeq}`, sentAt: Date.now() };
  // Frames still gathering in the capture hold the last word: they go
  // first, so the pass hears everything said up to now.
  t.s.ownCapture?.flush?.();
  t.peek = own; t.peeksSent += 1;
  withCeiling(window.mnemo.stt.streamPeek(own.id), PEEK_CEILING_MS, 'peek')
    .then(res => onPeekAnswer(t, own, res))
    .catch((err: unknown) => onPeekFailed(t, own, err));
}

/** The sidecar's answer to the pass asked during the silence. */
function onPeekAnswer(t: StreamTurn, own: PeekAsk, res: Awaited<ReturnType<typeof window.mnemo.stt.streamPeek>>): void {
  // [DOC-31 §12.14] The sidecar skips the live partials ahead of a pass,
  // so the audio the pass read is coverage, whichever pass it was: a
  // stale one read it as truly as the current one.
  if (typeof res?.coveredTo === 'number') t.coveredSample = Math.max(t.coveredSample ?? 0, Math.round(res.coveredTo * AUDIO_SR));
  if (typeof res?.queuedMs === 'number') own.queuedMs = res.queuedMs;
  if (t.peek !== own || t.finalizing || t.s.kit.cancelledRef.current || superseded(t.s)) return;
  if (!res?.success) {
    console.warn('[listen] the pass during the silence was refused — the stop runs it as before:', res?.error);
    dropPeek(t, own, `failed: ${res?.error ?? 'no answer'}`);
    return;
  }
  if (!res.held) {
    // On the CPU a pass costs seconds and holds every partial behind it,
    // and a broken pass would be paid again at every pause: neither is
    // asked again. Too short or wordless: the next pause may try.
    if (res.skipped === 'cpu') dropPeek(t, own, 'the engine runs on the CPU');
    else if (res.skipped?.startsWith('failed')) dropPeek(t, own, res.skipped);
    else t.peek = null;
    return;
  }
  // The pass's own time, measured by the sidecar: what the silence hid.
  if (typeof res.ms === 'number') own.ms = res.ms;
  // Voice since it was asked: not adopted. [DOC-31 §12.14] The pause that
  // follows that voice asks again by itself (the stale pass no longer
  // holds it back), so nothing is asked from here.
  if (peekStale(t)) return;
  // The memory lookup of the pause, on the words the turn will carry
  // rather than the live ones (§12.5): the caller skips words it already
  // looked up, so an identical text costs nothing.
  const finalWords = res.text ? cleanTranscript(res.text) : '';
  const { onPause } = t.s.a;
  if (onPause && finalWords) {
    t.handedPass = own.id;
    try { onPause(finalWords, 'pass'); }
    catch (err) { console.warn('[listen] pause handler threw on the final words — nothing prepared for them', err); }
  }
}

/** The pass asked during the silence failed or ran past its ceiling. */
function onPeekFailed(t: StreamTurn, own: PeekAsk, err: unknown): void {
  // After the end, the stop's own answer says what became of the pass.
  if (!t.finalizing) dropPeek(t, own, isSttTimeout(err) ? `no answer in ${PEEK_CEILING_MS / 1000} s` : `failed: ${err instanceof Error ? err.message : String(err)}`);
  console.warn('[listen] the pass during the silence failed — the stop runs it as before', err);
}

/**
 * [DOC-31 §12.9] What the dated words say, for the journal: how late the
 * partials came, how long the sidecar took to read, and the words said
 * after the last loud frame. Late words and a voice under the threshold
 * both push the end back; only these numbers tell them apart. The margin
 * is printed with the count: Whisper stretches a last word into the
 * silence after it, and the first field days will say where it belongs.
 */
function datedNote(t: StreamTurn): string {
  const parts: string[] = [];
  if (t.lateMs.length) parts.push(`partials late p50 ${median(t.lateMs)} ms, max ${Math.max(...t.lateMs)} ms (${t.lateMs.length})`);
  if (t.stepMs.length) parts.push(`step p50 ${median(t.stepMs)} ms, max ${Math.max(...t.stepMs)} ms`);
  if (t.lastWordSample !== null) {
    const quiet = t.wordsAt.filter(w => w.sample > t.lastSoundSample + QUIET_MARGIN_SAMPLES).reduce((n, w) => n + w.words, 0);
    const afterMs = Math.round(((t.lastWordSample - t.lastSoundSample) / AUDIO_SR) * 1000);
    parts.push(`last word ${afterMs} ms after the last strong frame, ${quiet} quiet words (> ${QUIET_MARGIN_MS} ms)`);
  }
  if (t.closedShortBy > 0) parts.push(`closed without coverage, short by ${t.closedShortBy} samples`);
  return parts.join(' · ');
}

/** The journal's account of the pass, read with the stop's answer. */
function peekNote(t: StreamTurn, stop: { final?: string; why?: string; ms?: number } | undefined, reuse: string | undefined, decidedAt: number, tailNote: string | null): string {
  const count = t.peeksSent > 1 ? `, ${t.peeksSent} asked` : '';
  const engine = typeof stop?.ms === 'number' ? ` · engine stop ${stop.ms} ms` : '';
  let state: string;
  // A 'tail' answer that is still the one in hand is a tail the phantom
  // list emptied: the pass stood.
  if (reuse && t.peek && (stop?.final === 'peek' || stop?.final === 'tail')) {
    const pass = typeof t.peek.ms === 'number'
      ? `, pass ${t.peek.ms} ms${typeof t.peek.queuedMs === 'number' ? ` after ${t.peek.queuedMs} ms in line` : ''}` : '';
    state = `reused (asked ${decidedAt - t.peek.sentAt} ms before the end${pass}${tailNote ? `, ${tailNote}` : ''}${count})`;
  }
  else if (reuse) state = `refused (${tailNote ?? stop?.why ?? stop?.final ?? 'no answer'}${count})`;
  else if (t.peek) state = `discarded (voice after it${count})`;
  else if (t.peekOff) state = `off (${t.peekOff}${count})`;
  else state = t.peeksSent ? `none held${count}` : 'none';
  return `silence pass: ${state}${engine}`;
}

/** One live partial pushed by the sidecar. */
function onPartialPushed(t: StreamTurn, p: Parameters<Parameters<typeof window.mnemo.stt.onStreamPartial>[0]>[0], onPartial: (text: string) => void): void {
  if (t.s.kit.cancelledRef.current || superseded(t.s)) return;
  const arrivedAt = Date.now();
  // [DOC-31 §12.9] Read on EVERY partial, wordless ones first: the one
  // that covers the last loud frame is usually the silence after it.
  if (typeof p.coveredTo === 'number') t.coveredSample = Math.max(t.coveredSample ?? 0, Math.round(p.coveredTo * AUDIO_SR));
  if (typeof p.stepMs === 'number') t.stepMs.push(p.stepMs);
  const text = `${p.committed} ${p.partial}`.trim();
  // Show the CLEANED partial (no `|| text` fallback): a partial that is
  // entirely a hallucination cleans to '' and stays hidden. The blocklist
  // handles silence phantoms — no hasSpoken gate (it suppressed the whole
  // live stream when VAD hadn't tripped yet).
  const cleaned = cleanTranscript(text);
  // Except the name alone on a silent mic: neither shown nor counted, and the
  // listen ends as no-speech unless a voice follows (isPhantomName).
  if (isPhantomName(cleaned, t.s.a.assistantName, t.speechMs)) {
    if (!t.phantomNoted) {
      t.phantomNoted = true;
      window.mnemo.logs?.note?.(`[listen] «${cleaned.slice(0, 40)}» alone and no voice on the microphone: the name's phantom, not counted as speech`);
    }
    return;
  }
  // WORDS are speech, whatever the volume: field 2026-10-04 23:51, a
  // quiet voice stayed under START_RMS, the 7 s no-speech timer fired,
  // and « J'ai le droit quand même à quelques vacances », transcribed in
  // full, was thrown away as silence. A partial that grows counts as
  // voice for both timers (no-speech and end-of-sentence silence).
  if (isSpeechPartial(cleaned, t.lastPartialText)) {
    t.hasSpoken = true;
    // [DOC-31 §12.9] At the time the word was SAID, when the sidecar
    // dates it: a partial lands up to seconds after its words (the
    // chunk, the queue, the read), and counting the silence from its
    // arrival made the orb wait for a silence that had already passed.
    const heardTo = typeof p.heardTo === 'number' && Number.isFinite(t.audioT0) ? p.heardTo : null;
    if (heardTo === null) t.lastVoice = arrivedAt;
    else {
      const saidAt = Math.min(arrivedAt, t.audioT0 + heardTo * 1000);
      t.lastVoice = Math.max(t.lastVoice, saidAt);
      t.lateMs.push(arrivedAt - saidAt);
      const sample = Math.round(heardTo * AUDIO_SR);
      t.lastWordSample = Math.max(t.lastWordSample ?? 0, sample);
      const added = wordCount(cleaned) - wordCount(t.lastPartialText);
      if (added > 0) t.wordsAt.push({ sample, words: added });
    }
  }
  t.lastPartialText = cleaned;
  onPartial(cleaned);
}

/** One PCM chunk from this start's mic, on its way to the sidecar. */
function onStreamChunk(t: StreamTurn, pcm: Float32Array): void {
  const { kit, a } = t.s;
  if (kit.cancelledRef.current) return;
  if (superseded(t.s)) { standDown(t.s); return; } // never a second mic into the one stream
  window.mnemo.stt.streamChunk(pcmBuffer(pcm));
  if (a.keepVerifyClip) kit.verifyChunksRef.current.push(pcm); // pcmCapture copies each chunk — safe to hold onto
}

/** A frame louder than the speech gate: the person is speaking. */
function voiceFrame(t: StreamTurn, now: number, dt: number): void {
  // The person is speaking: the face listens, and does not yawn (lib/userVoice); to her,
  // unless this is a room being listened to (doc 180 §46).
  markUserVoice(undefined, t.s.kit.toHer);
  // [DOC-31 §12.9] The pause as the wait counted it (`lastVoice`), not
  // as the microphone heard it: only that length says what a shorter
  // wait would have cut. On the mic clock it once read 3590 ms after
  // 'statement' on a turn the 1 400 ms rule could never have ended.
  if (t.hasSpoken && now - t.lastVoice >= RESUMED_PAUSE_LOG_MS) {
    t.brokenPauses.push(`${now - t.lastVoice} ms after '${sentenceEnding(t.lastPartialText)}'`);
  }
  t.speechMs += dt; t.lastVoice = now; t.lastSoundAt = now; t.lastSoundSample = t.heardSamples;
  if (t.speechMs >= MIN_SPEECH_MS) t.hasSpoken = true;
  if (t.handedPass !== null) {
    t.handedPass = null;
    try { t.s.a.onPassStale?.(); }
    catch (err) { console.warn('[listen] pass-stale handler threw — what it prepared may stand until the turn', err); }
  }
}

/** Ends the turn when its silence, its no-speech wait or its cap ran out; true when it did. */
function endOfTurn(t: StreamTurn, now: number): boolean {
  // [DOC-31 §12.6] The wait follows the words heard so far: a sentence the
  // transcription has closed waits less than one still open.
  t.endedOn = sentenceEnding(t.lastPartialText);
  const budget = silenceBudgetMs(t.endedOn);
  if (t.hasSpoken && now - t.lastVoice > budget) {
    // [DOC-31 §12.9] And only once the transcription has read the audio up
    // to the last loud frame: never on audio nobody has read yet. The
    // frames still gathering in the capture go at once (one flush per
    // loud frame). A sidecar that stops answering must not hold the turn
    // for the 60 s cap: after the grace it ends, and the journal says so.
    const short = t.coveredSample === null ? 0 : t.lastSoundSample - t.coveredSample;
    if (short <= 0 || now - t.lastVoice > budget + COVERAGE_GRACE_MS) {
      t.closedShortBy = Math.max(0, short);
      void finalizeStream(t); return true;
    }
    if (t.flushedFor !== t.lastSoundSample) { t.flushedFor = t.lastSoundSample; t.s.ownCapture?.flush?.(); }
  }
  if (!t.hasSpoken && now - t.t0 > NO_SPEECH_MS) { void finalizeStream(t, 'no-speech'); return true; }
  if (now - t.t0 > MAX_UTTERANCE_MS) { void finalizeStream(t); return true; }
  return false;
}

/** [DOC-31 §12.5] A pause in words already heard: the caller hears of it, and a pass is asked. */
function reportPause(t: StreamTurn, now: number): void {
  if (t.hasSpoken && t.lastPartialText && now - t.lastVoice > PAUSE_MS && t.pauseReportedFor !== t.lastVoice) {
    t.pauseReportedFor = t.lastVoice;
    const { onPause } = t.s.a;
    if (onPause) {
      try { onPause(t.lastPartialText, 'pause'); }
      catch (err) { console.warn('[listen] pause handler threw — nothing prepared for this pause', err); }
    }
    // [DOC-31 §12.10] And the final pass, unless one is still good.
    // [DOC-31 §12.14] A stale one still running no longer holds the ask
    // back: main never sends it if it is still waiting for its turn.
    if (!t.peekOff && (!t.peek || peekStale(t))) sendPeek(t);
  }
}

/** VAD driven by per-frame RMS off the same capture graph. */
function onStreamLevel(t: StreamTurn, rms: number, samples: number | undefined): void {
  if (t.s.kit.cancelledRef.current || t.finalizing) return;
  if (superseded(t.s)) { standDown(t.s); return; } // its finalize would streamStop the newer session
  const now = Date.now();
  const dt = now - t.lastFrame; t.lastFrame = now;
  // A stand-in capture may not say its frame size: the real one's is 4096.
  t.heardSamples += samples ?? FRAME_SAMPLES;
  t.audioT0 = Math.min(t.audioT0, now - (t.heardSamples / AUDIO_SR) * 1000);
  t.peakRms = Math.max(t.peakRms ?? 0, rms);
  if (rms > START_RMS) voiceFrame(t, now, dt);
  if (endOfTurn(t, now)) return;
  reportPause(t, now);
}

/**
 * The final stop, serving the pass `reuse` names when there is one.
 * [DOC-31 §12.10] Words heard after the pass come back unjudged: the
 * list that cleans the turn's text (Whisper's phantoms, and the ones
 * the person declared) says whether they are words. Words: the whole
 * pass again. Nothing left: the pass stands.
 */
async function finalStop(reuse: string | undefined): Promise<{ stopped: Awaited<ReturnType<typeof window.mnemo.stt.streamStop>> | undefined; tailNote: string | null }> {
  let tailNote: string | null = null;
  let stopped = await (reuse ? window.mnemo.stt.streamStop({ reuse }) : window.mnemo.stt.streamStop());
  if (stopped?.success && stopped.final === 'tail') {
    const tailRaw = (stopped.tail ?? '').replace(/\s+/g, ' ').trim();
    const tailWords = cleanTranscript(tailRaw);
    if (tailWords) {
      tailNote = `words after it: «${tailWords.slice(0, 60)}»`;
      stopped = await window.mnemo.stt.streamStop();
    } else {
      tailNote = `a phantom after it ignored: «${tailRaw.slice(0, 60)}»`;
    }
  }
  return { stopped, tailNote };
}

/** The journal's account of a spoken turn: the wait, the pauses, the dated words, the pass. */
function noteTurn(t: StreamTurn, stopped: { final?: string; why?: string; ms?: number } | undefined, reuse: string | undefined, decidedAt: number, stopAt: number, tailNote: string | null): void {
  // 🪤 One note per block: main keeps the first 400 characters of a
  // note (logHandlers NOTE_MAX), and one line carrying every block lost
  // the silence pass's verdict on the long turns of 15/10. The first
  // line keeps its exact shape up to `last voice frame`; the blocks
  // follow it, each under its own `[listen]` prefix.
  const note = (text: string): void => { window.mnemo.logs?.note?.(text); };
  note(`[listen] end of speech → text: ${decidedAt - t.lastVoice} ms of silence waited, `
    + `mic closed in ${stopAt - decidedAt} ms, final transcription ${Date.now() - stopAt} ms `
    + `(listened ${((decidedAt - t.t0) / 1000).toFixed(1)} s)`
    // [DOC-31 §12.6] Which ending chose the wait and the silence the person
    // actually left; with the pauses they broke, they say whether a
    // shorter wait would have cut someone off.
    + ` · ended on '${t.endedOn}', waits ${silenceBudgetMs(t.endedOn)} ms · last voice frame ${decidedAt - t.lastSoundAt} ms before`);
  if (t.brokenPauses.length) note(`[listen] pauses broken: ${t.brokenPauses.slice(-6).join(', ')}`);
  const dated = datedNote(t);
  if (dated) note(`[listen] dated: ${dated}`);
  note(`[listen] ${peekNote(t, stopped, reuse, decidedAt, tailNote)}`);
}

/** The end of a streamed turn: the mic closed, the final text read, the caller told. */
async function finalizeStream(t: StreamTurn, reason?: ListenError): Promise<void> {
  if (t.finalizing) return; t.finalizing = true;
  const { kit, a } = t.s;
  // The wait between the last word and the text was invisible: the log
  // only said what was heard, after it arrived. These stamps split it into
  // the silence the VAD waited for and the final transcription.
  const decidedAt = Date.now();
  if (t.hasSpoken && !reason && !kit.cancelledRef.current) { try { a.onSpeechEnd?.(); } catch { /* ignore */ } }
  try { await kit.captureRef.current?.stop(); } catch { /* ignore */ }
  kit.captureRef.current = null;
  kit.offPartialRef.current?.(); kit.offPartialRef.current = null;
  const stopAt = Date.now();
  let heard: TranscriptPair = { raw: '', text: '' };
  // [DOC-31 §12.10] A pass nobody spoke over since it was asked is served,
  // even one still running: the sidecar reads stdin in order, so it has
  // finished it by the time it reads this stop.
  const reuse = t.peek && !peekStale(t) ? t.peek.id : undefined;
  let stopped: Awaited<ReturnType<typeof window.mnemo.stt.streamStop>> | undefined;
  let tailNote: string | null = null;
  try {
    ({ stopped, tailNote } = await finalStop(reuse));
    heard = transcriptPairOrThrow(stopped);
  }
  catch (err) { if (!kit.cancelledRef.current) a.onError(err instanceof Error ? err.message : String(err)); kit.cleanup(); return; }
  if (t.hasSpoken && !reason) noteTurn(t, stopped, reuse, decidedAt, stopAt, tailNote);
  // ONE gate, at the push above: nothing retained → null here. A second
  // gate on this line would hide a retention bug behind a null wav.
  const wav = chunksToWav(kit.verifyChunksRef.current);
  kit.verifyChunksRef.current = [];
  kit.cleanup();
  if (kit.cancelledRef.current) return;
  window.mnemo.logs?.note?.(heardLine('stream', readSttModel(), heard));
  const text = heard.text;
  if (t.hasSpoken && text) a.onResult(text, wav);
  else { const code = reason ?? 'no-speech'; a.onError(code, code === 'no-speech' ? { peakRms: t.peakRms, stalled: t.stalled } : undefined); }
}

/**
 * Every timer above (no-speech, end of sentence, the 60 s cap) runs
 * INSIDE the per-frame callback: a mic that stops sending frames stops
 * them all, and the orb listens for ever to nothing (field 2026-10-05
 * 00:02:29 — 70 s, no frame, no cap, « je parle dans le vide »). This
 * clock does not depend on the mic: no frame for MIC_SILENT_MS =
 * journaled, and the listen ends as no-speech so the caller reopens it.
 */
function watchdogTick(t: StreamTurn, watchdog: number): void {
  if (t.finalizing || t.s.kit.cancelledRef.current || superseded(t.s)) { window.clearInterval(watchdog); return; }
  const gap = Date.now() - t.lastFrame;
  if (gap > MIC_SILENT_MS) {
    window.clearInterval(watchdog);
    window.mnemo.logs?.note?.(`[listen] the microphone sent no audio for ${Math.round(gap / 1000)} s — listening again`);
    t.stalled = true;
    void finalizeStream(t, 'no-speech');
  }
}

/** The streamed start, from the sidecar's stream to a live mic: throws what the caller is told. */
async function runStream(s: StreamSession): Promise<void> {
  const { kit, a } = s;
  const res = await withCeiling(
    window.mnemo.stt.streamStart(readSttModel(), a.lang, kit.who, kit.contextRef.current ?? undefined),
    STT_START_CEILING_MS,
    'start',
  );
  if (!res?.success) throw new Error(res?.error ?? 'stream-failed');
  // A newer start reopened the one sidecar stream while this one waited:
  // it owns the stream now, so leave without a streamStop.
  if (superseded(s)) return;
  // stop() may already have fired while the sidecar was warming up — no
  // mic has opened yet at this point, but the sidecar session has, and
  // nothing else will ever close it once this function returns.
  if (kit.cancelledRef.current) {
    window.mnemo.stt.streamStop().catch(err => console.warn('[listen] streamStop failed after a cancelled start — the sidecar session may still be open', err));
    return;
  }

  const t = openTurn(s);

  const { onPartial } = a;
  if (onPartial) {
    s.ownOffPartial = window.mnemo.stt.onStreamPartial((p) => onPartialPushed(t, p, onPartial));
    kit.offPartialRef.current = s.ownOffPartial;
  }

  // VAD driven by per-frame RMS off the same capture graph.
  s.ownCapture = await withCeiling(startPcmCapture(
    (pcm) => onStreamChunk(t, pcm),
    800,
    (rms, samples) => onStreamLevel(t, rms, samples),
    // The orb's door, not dictation's: the title bar speaks for the orb's own mic.
    ORB_LISTEN_MIC,
  ), MIC_CEILING_MS, 'mic');
  // Superseded while the mic was opening: hand this mic back, leave the
  // stream to the newer start.
  if (superseded(s)) { standDown(s); return; }
  kit.captureRef.current = s.ownCapture;
  // The mic prompt (or the capture graph's own setup) can also outlive a
  // stop() called while it was pending — this is the actual microphone,
  // now open with no caller left tracking it. Same rule: hand it back.
  if (kit.cancelledRef.current) {
    const cap = kit.captureRef.current; kit.captureRef.current = null;
    kit.offPartialRef.current?.(); kit.offPartialRef.current = null;
    try { await cap?.stop(); }
    catch (err) { console.warn('[listen] mic capture stop failed after a cancelled start — the microphone may still be open', err); }
    window.mnemo.stt.streamStop().catch(err => console.warn('[listen] streamStop failed after a cancelled start — the sidecar session may still be open', err));
    return;
  }
  kit.setListening(true); // mic is live now → honest "listening" (streamStart above may have loaded the model)

  // The watchdog (watchdogTick): the one clock that does not wait for a frame.
  const watchdog = window.setInterval(() => watchdogTick(t, watchdog), 1000);
}

/** ── Streaming path (local GPU sidecar) ── */
async function startStream(kit: ListenKit, a: ListenArgs): Promise<void> {
  // [DOC-31 §12.11] stop() fired while the engine was being resolved: no
  // stream is asked for. Asked anyway, it opened a sidecar stream only to
  // close it, and its number took the stream from a listen still running.
  if (kit.cancelledRef.current) return;
  const s: StreamSession = { kit, a, session: ++liveStreamSession, ownCapture: null, ownOffPartial: null, stoodDown: false };
  try {
    await runStream(s);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    kit.cleanup();
    a.onError(name === 'NotAllowedError' ? 'mic-denied' : (err instanceof Error ? err.message : String(err)));
  }
}

/** One batch recording in progress: its recorder, its analyser, and what the VAD heard. */
interface BatchTurn {
  kit: ListenKit;
  a: ListenArgs;
  engine: 'local' | 'cloud';
  analyser: AnalyserNode;
  data: OwnedBytes;
  rec: MediaRecorder;
  t0: number;
  prev: number;
  speechMs: number;
  hasSpoken: boolean;
  lastVoice: number;
  peakRms: number | null;
}

const batchLevel = (b: BatchTurn): ListenLevel => ({ peakRms: b.peakRms, stalled: false });

/** The recorder has handed over its last chunk: transcribe what it holds. */
async function onBatchStopped(b: BatchTurn, reason: ListenError | undefined): Promise<void> {
  const { kit, a, rec } = b;
  const type = rec.mimeType || 'audio/webm';
  const blob = kit.chunksRef.current.length ? new Blob(kit.chunksRef.current, { type }) : null;
  const captured = b.hasSpoken && !!blob;
  kit.cleanup();
  if (kit.cancelledRef.current) return;
  if (!captured) { const code = reason ?? 'no-speech'; a.onError(code, code === 'no-speech' ? batchLevel(b) : undefined); return; }
  try {
    const [heard, wav] = await Promise.all([
      kit.transcribeBatch(blob, a.lang, b.engine),
      a.keepVerifyClip ? blobToVerifyWav(blob) : Promise.resolve<ArrayBuffer | null>(null),
    ]);
    window.mnemo.logs?.note?.(heardLine(b.engine, readSttModel(), heard));
    if (heard.text) a.onResult(heard.text, wav); else a.onError('no-speech', batchLevel(b));
  } catch (err) { a.onError(err instanceof Error ? err.message : String(err)); }
}

function finishBatch(b: BatchTurn, reason?: ListenError): void {
  const { kit, a, rec } = b;
  if (kit.rafRef.current) cancelAnimationFrame(kit.rafRef.current);
  kit.rafRef.current = null;
  if (b.hasSpoken && !reason && !kit.cancelledRef.current) { try { a.onSpeechEnd?.(); } catch { /* ignore */ } }
  rec.onstop = () => onBatchStopped(b, reason);
  try { rec.stop(); } catch { kit.cleanup(); }
}

function batchLoop(b: BatchTurn): void {
  const { kit } = b;
  if (kit.cancelledRef.current) return;
  b.analyser.getByteTimeDomainData(b.data);
  let sum = 0;
  for (let i = 0; i < b.data.length; i++) { const x = ((b.data[i] ?? 128) - 128) / 128; sum += x * x; }
  const rms = Math.sqrt(sum / b.data.length);
  b.peakRms = Math.max(b.peakRms ?? 0, rms);
  const now = Date.now();
  const dt = now - b.prev; b.prev = now;
  if (rms > START_RMS) { markUserVoice(undefined, kit.toHer); b.speechMs += dt; b.lastVoice = now; if (b.speechMs >= MIN_SPEECH_MS) b.hasSpoken = true; }
  if (b.hasSpoken && now - b.lastVoice > STOP_SILENCE_MS) { finishBatch(b); return; }
  if (!b.hasSpoken && now - b.t0 > NO_SPEECH_MS) { finishBatch(b, 'no-speech'); return; }
  if (now - b.t0 > MAX_UTTERANCE_MS) { finishBatch(b); return; }
  kit.rafRef.current = requestAnimationFrame(() => batchLoop(b));
}

/** ── Batch path (cloud / local worker models) ── */
async function startBatch(kit: ListenKit, a: ListenArgs, engine: 'local' | 'cloud'): Promise<void> {
  try {
    const stream = await openMic(ORB_LISTEN_MIC);
    // stop() may have already fired while the permission prompt (or a slow
    // device open) was pending — nothing else will ever release a stream
    // granted after that point, since the caller already believes listening
    // stopped. Hand the mic straight back rather than starting to record.
    if (kit.cancelledRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
    kit.streamRef.current = stream;
    const AudioCtx: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    kit.ctxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);

    kit.chunksRef.current = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data.size > 0) kit.chunksRef.current.push(e.data); };
    kit.recRef.current = rec;

    const t0 = Date.now();
    const b: BatchTurn = { kit, a, engine, analyser, data, rec, t0, prev: t0, speechMs: 0, hasSpoken: false, lastVoice: t0, peakRms: null };

    rec.start();
    kit.setListening(true);
    batchLoop(b);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    kit.cleanup();
    a.onError(name === 'NotAllowedError' ? 'mic-denied' : (err instanceof Error ? err.message : String(err)));
  }
}

/** One listen, from the engine's choice to the caller's answer. */
async function startListen(kit: ListenKit, a: ListenArgs): Promise<void> {
  kit.cancelledRef.current = false;
  kit.contextRef.current = a.context ?? null;
  kit.verifyChunksRef.current = [];
  // NOTE: listening is flipped true only once the mic is ACTUALLY capturing
  // (after streamStart, which on a cold first use spends seconds loading the
  // model into VRAM). Setting it optimistically here would show "listening"
  // while the mic isn't live yet — the user speaks into the void. The caller
  // shows a "loading" state until listening turns true.
  const engine = await resolveEngine();
  if (!engine) { a.onError('no-engine'); return; }

  if (engine === 'stream') {
    await startStream(kit, a);
    return;
  }

  await startBatch(kit, a, engine);
}

/** Hands-free listen for one utterance. `listening` turns true only once the
 *  mic is actually capturing; no STT engine reports 'no-engine' instead of
 *  recording into the void. `who` names the surface in main's journal when it
 *  asks for the sidecar's one stream (doc 31 §12.11). */
export function useConversationListen(who = 'listen') {
  // A voice this listen hears is the person speaking TO her, unless it listens to a room (lib/userVoice).
  const toHer = who !== ROOM_LISTENER;
  const [listening, setListening] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const captureRef = useRef<PcmCapture | null>(null);      // streaming capture
  const offPartialRef = useRef<(() => void) | null>(null); // streaming partial listener
  const verifyChunksRef = useRef<Float32Array[]>([]);      // stream path: PCM kept alongside what goes to the sidecar
  // The current start's `context` (see start): read when it opens the engine
  // and when the batch path transcribes. The GPU engine only; the worker has no prompt.
  const contextRef = useRef<string | null>(null);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach(tr => tr.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    recRef.current = null;
    offPartialRef.current?.(); offPartialRef.current = null;
    captureRef.current?.stop().catch(() => {}); captureRef.current = null;
    setListening(false);
  }, []);

  const stop = useCallback(() => {
    cancelledRef.current = true;
    if (recRef.current && recRef.current.state !== 'inactive') {
      try { recRef.current.onstop = null; recRef.current.stop(); } catch { /* ignore */ }
    }
    // A streamStop that fails leaves the GPU STT session open on the sidecar
    // with nothing left to close it — said, never swallowed.
    if (captureRef.current) { window.mnemo.stt.streamStop().catch(err => console.warn('[listen] streamStop failed on stop() — the sidecar session may still be open', err)); }
    cleanup();
  }, [cleanup]);

  const transcribeBatch = useCallback(async (blob: Blob, lang: string | undefined, engine: 'local' | 'cloud'): Promise<TranscriptPair> => {
    const pcm = await blobToPcm16k(blob);
    if (engine === 'local') {
      // A refusal is thrown, not read as silence (transcriptOrThrow).
      return transcriptPairOrThrow(await window.mnemo.stt.transcribeLocal(pcmBuffer(pcm), lang, readSttModel(), contextRef.current ?? undefined));
    }
    return transcriptPairOrThrow(await window.mnemo.stt.transcribeCloud(pcmToWav(pcm), lang));
  }, []);

  const start = useCallback((
    lang: string | undefined,
    // `wav` is best-effort — a 16 kHz mono clip of what was just said, for
    // speaker verification alongside the transcript. null when none could be
    // captured; a caller that doesn't verify just ignores it.
    onResult: (text: string, wav: ArrayBuffer | null) => void,
    // `level` rides along with 'no-speech' only: what the mic carried meanwhile.
    onError: (e: ListenError, level?: ListenLevel) => void,
    onSpeechEnd?: () => void,           // fired the instant real speech ends (before transcription) → mask STT latency
    onPartial?: (text: string) => void, // live partial text (streaming only)
    // Keep the probe clip for `onResult`'s `wav`? Off, `wav` is always null
    // and NOTHING is retained or decoded for it: the stream path used to hold
    // every PCM chunk of the utterance (up to ~3.8 MB) and the batch path
    // decoded the recording a second time, for a verdict that can only exist
    // when a voice is enrolled — the caller knows that, this hook does not.
    keepVerifyClip = false,
    // [DOC-31 §12.5] The person has been silent for PAUSE_MS: the live words so far,
    // once per pause (streaming only). A pause is not the end of the sentence —
    // the caller may only prepare, never act. [DOC-31 §12.13] Called again with
    // 'pass' when the silence pass is held: those words are the turn's own if
    // the stop reuses it, so the caller may start the answer.
    onPause?: (words: string, from: 'pause' | 'pass') => void,
    // [DOC-31 §12.13] The microphone heard voice after a pass whose words went
    // to onPause('pass'): whatever the caller started from them is not the
    // turn's anymore. Once per pass.
    onPassStale?: () => void,
    // The orb's own closing question, given to the GPU Whisper as the text
    // spoken before the reply (orbQuestion.ts). Per start: a start without one
    // sends none, so a question never outlives the listen it was asked for.
    context?: string | null,
    // The assistant's name: heard alone while the mic carries no voice, it is
    // Whisper's phantom, not a summons (isPhantomName). None = nothing held back.
    assistantName?: string | null,
  ): Promise<void> => startListen(
    {
      streamRef, ctxRef, recRef, rafRef, chunksRef, cancelledRef, captureRef, offPartialRef, verifyChunksRef, contextRef,
      setListening, cleanup, transcribeBatch, toHer, who,
    },
    { lang, onResult, onError, onSpeechEnd, onPartial, keepVerifyClip, onPause, onPassStale, context, assistantName },
  ), [cleanup, transcribeBatch, toHer, who]);

  return { listening, start, stop };
}
