// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTextToSpeech — read assistant replies aloud via the built-in Web Speech API
 * (window.speechSynthesis). Offline, no model, no API key — uses the OS voices.
 *
 * `available` is false when no voices are exposed, so the UI can grey out the
 * speak button. One utterance plays at a time; `activeKey` tracks which message.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { localChunkChars, readVoiceEngine } from './localTtsEngines';
import {
  applyLexicon, readTtsVolume,
  readBreathMs, readChunking, readStreamLead,
} from './ttsPreferences';
import { speakingElevenVoice, speakingFamily, speakingLang, speakingLocalEngine } from './avatarVoice';
import { freshAudioCtx, leadSecondsFor, engineNeedsLead, type DecodedChunk } from './ttsAudio';
import {
  speakableChunk, splitForTts,
  splitSentencesForTts, stripMarkdown,
  SYSTEM_CHUNK, ELEVEN_CHUNK, ELEVEN_LOOKAHEAD, LOCAL_LOOKAHEAD, FIRST_CHUNK,
  splitAtClauses,
} from './ttsChunking';
import {
  ttsNote, makeElevenSynth, makeLocalSynth, onceFallbackNotifier, warmLocalIfConfigured,
  createGaplessPipeline, buildReadAloudLead, type DecodedPart, type PcmPlayback, type SpeechStream, type Synthesize,
} from './ttsPipeline';

// The persisted settings, the audio plumbing and the text chunking moved to their
// own modules; every name this hook used to export is re-exported so no importer
// had to change.
export {
  TTS_VOLUME_KEY, readTtsVolume, TTS_ENGINE_KEY, ELEVEN_KEY, ELEVEN_VOICE_KEY,
  ELEVEN_MODEL_KEY, readElevenModel, TTS_LEXICON_KEY, readLexicon, writeLexicon,
  readTtsEngine, TTS_FALLBACK_EVENT, TTS_BREATH_KEY, readBreathMs,
  TTS_STREAM_LEAD_KEY, readStreamLead,
} from './ttsPreferences';
export type { TtsEngine, ElevenModel } from './ttsPreferences';
export { getTtsLevel, decodePcm, trimSilence, fadeEdges, leadSecondsFor, engineNeedsLead } from './ttsAudio';
export { onceFallbackNotifier, playPcmBase64, warmLocalIfConfigured } from './ttsPipeline';
export type { PcmPlayback, SpeechStream } from './ttsPipeline';
export {
  gapMsForChunk, expressivityForChunk, speakableChunk, withSentenceGap, splitForTts,
  splitSentencesForTts, stripMarkdown, FIRST_CHUNK, splitAtClauses,
} from './ttsChunking';


/**
 * Chunk budget for the ∞ conversation, by push index, then the engine's own.
 *
 * 🚨 Measured, not chosen. On this machine a 205-character sentence took 14.6 s to
 * synthesize for 11.5 s of audio, so it landed twelve seconds after the 28-character
 * opener had finished playing. The wait after a chunk is proportional to that
 * chunk's length, and the TOTAL silence in a turn does not change with chunking —
 * only its distribution does. Short early chunks turn one twelve-second hole into
 * a handful of short hesitations, which is the difference between broken and
 * merely slow.
 *
 * ⚠️ It stops ramping at 90 rather than climbing back to the engine's budget. The
 * original ramp reached 220 because a small budget used to mean WORD cuts, and
 * those wreck the prosody — but splitAtClauses only ever seams on punctuation the
 * writer put there, so a short chunk now costs a comma-length pause instead of a
 * broken phrase. Measured after that change: chunks of 147-165 characters were
 * still 9-13 s of audio and left 4-6 s behind each one, which is the "few seconds
 * still dragging". Half the chunk is half the wait, and the total is unchanged
 * either way — only its distribution is ours to choose.
 */
const STREAM_RAMP = [40, 70, 90];

/**
 * The longest silence a spoken turn may buy to run without holes.
 *
 * 🎭 The conversation used to get a flat 4 s target capped at 5 s, on my
 * assumption that "a conversation is judged on how fast it answers". Tested, that
 * assumption was wrong: read-aloud — which sizes its lead from the MEASURED
 * deficit and allows 9 s — was called "vraiment bien", and the question that
 * followed was why the conversation did not do the same.
 *
 * So it does. Same formula (leadSecondsFor), same ceiling. The two surfaces were
 * only ever different because I guessed at a preference instead of asking for it.
 *
 * ⚠️ It stays a ceiling rather than a promise: a long reply needs more lead than
 * this allows and will still open holes later on. Fewer, not none.
 */
const STREAM_LEAD_MAX_MS = 9000;

/**
 * [DOC-31 §12.7.2] Under this many characters measured, the factor is not
 * trusted to hold the first sound: the lead lets go for the turn.
 *
 * 🚨 A short chunk measures the engine's cost per CALL, not its speed. XTTS pads
 * every output with about half a second of silence that the pipeline trims, so a
 * 9-character « D'accord. » took 0.9 s for 0.7 s of speech (1.37×) on 15/10, in
 * a turn whose later chunks ran at 0.7-0.9×. Measured on 1 793 XTTS chunks
 * (Aug-Oct): under 12 characters the factor is 1.19× at the median and 2.41× at
 * the 90th percentile, from 30 characters on it stays under 1.0× at the 90th.
 * ElevenLabs reads its network round trip the same way (1.87× under 12
 * characters). Replayed on the 482 spoken turns of 13-15/10, the first sound
 * waits past chunk 0 in 5 turns instead of 45 (40 of the 45 opened on a chunk
 * under 30 characters), and each of the 5 is a chunk 0 of 30 characters or more
 * measured slower than speech.
 *
 * ⚠️ The factor cannot tell the engines apart on a short chunk: Chatterbox, the
 * engine the lead exists for, measures 1.4-1.9× at every length. What separates
 * them is how much was measured. Chatterbox pays for it: replayed on its 17
 * turns of August, 5 short openers play at once and the silence the lead bought
 * moves behind them (the same total within 2 %, six more holes). So does XTTS on
 * a saturated card (live, 15/10 20:07: 9 s of silence either way).
 */
const LEAD_MIN_MEASURED_CHARS = 30;

/** Rough seconds of speech per character, for estimating a reply not yet spoken.
 *  Only a fallback: the pipeline's own measurement replaces it after chunk 0. */
const SECONDS_PER_CHAR = 1 / 15;

/** The refs and setters every speaking path shares. */
interface SpeechKit {
  genRef: { current: number };
  activeRef: { current: string | null };
  playbackRef: { current: PcmPlayback | null };
  setActiveKey: (key: string | null) => void;
  setLoadingKey: (key: string | null) => void;
}

/** The OS voice: sentence-bounded utterances, queued natively. */
function speakSystemUtterances(k: SpeechKit, key: string, clean: string, lang?: string): void {
  const { genRef, activeRef, setActiveKey } = k;
  const synth = window.speechSynthesis;
  if (!synth) return;
  // Queue sentence-bounded utterances: Chromium cuts very long ones silently.
  const chunks = splitForTts(clean, SYSTEM_CHUNK);
  if (chunks.length === 0) return;
  const gen = ++genRef.current;
  const voice = lang ? synth.getVoices().find(v => v.lang.toLowerCase().startsWith(lang.toLowerCase())) : undefined;
  let remaining = chunks.length;
  const done = () => {
    if (genRef.current !== gen) return; // superseded (also fires on cancel())
    remaining -= 1;
    if (remaining <= 0) { activeRef.current = null; setActiveKey(null); }
  };
  activeRef.current = key;
  setActiveKey(key);
  for (const chunk of chunks) {
    const u = new SpeechSynthesisUtterance(speakableChunk(chunk));
    u.volume = readTtsVolume();
    if (lang) {
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? lang;
    }
    u.onend = done; u.onerror = done;
    synth.speak(u);
  }
}

/**
 * Play text chunks GAPLESS while a sequential synthesis chain runs up to
 * SYNTH_LOOKAHEAD chunks ahead: each decoded chunk is scheduled on the
 * shared AudioContext clock at the exact sample where the previous one ends
 * (src.start(prevEnd)) — zero seam mechanics; the natural breath between
 * sentences lives in the trimmed margins of the audio itself. If synthesis
 * ever falls behind, the chunk simply starts as soon as it resolves. On a
 * failed chunk, the already-scheduled audio drains, then the fallback voice
 * speaks the unspoken remainder.
 */
async function playPcmChunks(
  k: SpeechKit,
  stop: () => void,
  key: string,
  chunks: string[],
  synthesize: Synthesize,
  fallback: (rest: string) => void,
  lookahead: number,
): Promise<void> {
  const { genRef, activeRef, playbackRef, setActiveKey, setLoadingKey } = k;
  if (chunks.length === 0) return;
  const gen = ++genRef.current;
  activeRef.current = key;
  setLoadingKey(key);
  const pipe = createGaplessPipeline({
    ctx: freshAudioCtx(), // a new turn: rebuilt if the output device changed
    isCurrent: () => genRef.current === gen,
    getText: (i) => chunks[i],
    synthesize,
    label: 'chunk',
    onFirstAudio: () => { setLoadingKey(null); setActiveKey(key); },
    breathMs: readBreathMs(),
  });
  playbackRef.current = { stop: pipe.stopAll };

  // ── Build a lead, if and only if this engine is slower than speech ──
  // Chunk 0 is what measures the engine; everything after it is decided from
  // that measurement rather than from a constant.
  const lead = await buildReadAloudLead(pipe, chunks, lookahead, () => genRef.current === gen);
  if (lead === null) return;
  // The scheduled-ahead bound must cover the lead, or the capacity wait below
  // would stall synthesis the moment the buffered chunks are queued — undoing
  // the very lead that was just built.
  const capacity = Math.max(lookahead, lead + lookahead);

  for (let i = 0; i < chunks.length; i++) {
    for (let k = i; k <= i + capacity; k++) pipe.enqueue(k);
    const cur = await pipe.get(i);
    if (genRef.current !== gen) return;               // superseded/stopped
    if (!cur) {
      await pipe.drain();                              // let scheduled audio finish
      if (genRef.current !== gen) return;
      stop();
      fallback(chunks.slice(i).join(' '));
      return;
    }
    pipe.schedule(cur);
    await pipe.waitForCapacity(capacity);
    if (genRef.current !== gen) return;
  }
  await pipe.drain();                                  // wait for the tail to play out
  if (genRef.current !== gen) return;
  playbackRef.current = null;
  activeRef.current = null;
  setActiveKey(null);
}

/** ── System voice: speechSynthesis queues utterances natively ── */
function systemStream(k: SpeechKit, key: string, gen: number, lang: string | undefined): SpeechStream {
  const { genRef, activeRef, setActiveKey, setLoadingKey } = k;
  let pending = 0;
  let closed = false;
  let started = false;
  const maybeFinish = () => {
    if (!closed || pending > 0 || genRef.current !== gen) return;
    activeRef.current = null; setActiveKey(null); setLoadingKey(null);
  };
  return {
    push: (text, onStart) => {
      if (genRef.current !== gen || closed) return;
      const synth = window.speechSynthesis;
      const clean = applyLexicon(stripMarkdown(text));
      if (!synth || !clean) { onStart?.(); return; }
      const voice = lang ? synth.getVoices().find(v => v.lang.toLowerCase().startsWith(lang.toLowerCase())) : undefined;
      let revealed = false;
      for (const chunk of splitForTts(clean, SYSTEM_CHUNK)) {
        const u = new SpeechSynthesisUtterance(speakableChunk(chunk));
        u.volume = readTtsVolume();
        if (lang) {
          if (voice) u.voice = voice;
          u.lang = voice?.lang ?? lang;
        }
        pending += 1;
        u.onstart = () => {
          if (genRef.current !== gen) return;
          if (!started) { started = true; setLoadingKey(null); setActiveKey(key); }
          if (!revealed) { revealed = true; onStart?.(); }
        };
        const done = () => { if (genRef.current !== gen) return; pending -= 1; maybeFinish(); };
        u.onend = done; u.onerror = done;
        synth.speak(u);
      }
    },
    end: () => { if (genRef.current !== gen) return; closed = true; maybeFinish(); },
  };
}

/** ── PCM engines (ElevenLabs / local): growable gapless pipeline ── */
function pcmStream(
  k: SpeechKit, key: string, gen: number, lang: string | undefined,
  gov: { protectedVaults?: string[] } | undefined, engine: string,
): SpeechStream {
  const { genRef, activeRef, playbackRef, setActiveKey, setLoadingKey } = k;
  let cap = ELEVEN_CHUNK;
  let lookahead = ELEVEN_LOOKAHEAD;
  let synthesize: Synthesize;
  const notifyFallback = onceFallbackNotifier();       // surfaces the reason on failure
  // Which local engine speaks this turn (null for ElevenLabs).
  let localEngine: string | null = null;
  if (engine === 'local') {
    // The conversation may run a faster engine than read-aloud — see
    // readVoiceEngine. Unset, this IS readLocalEngine.
    const local = makeLocalSynth(notifyFallback, speakingLocalEngine(readVoiceEngine()), lang);
    localEngine = local.engine;
    cap = localChunkChars(local.engine);
    lookahead = LOCAL_LOOKAHEAD;
    synthesize = local.synth;
  } else {
    synthesize = makeElevenSynth(notifyFallback, () => gov?.protectedVaults);
  }

  const items: Array<{ text: string; onStart?: () => void }> = [];
  let closed = false;
  const streamStart = performance.now();
  // How many pushes have gone out this turn — the budget ramps over the first
  // few, then settles at the engine's own.
  let pushCount = 0;
  const pipe = createGaplessPipeline({
    ctx: freshAudioCtx(), // a new turn: rebuilt if the output device changed
    isCurrent: () => genRef.current === gen,
    getText: (i) => items[i]?.text,
    synthesize,
    label: 'stream',
    onFirstAudio: () => { setLoadingKey(null); setActiveKey(key); },
    breathMs: readBreathMs(),
    // [DOC-31 §12.7.1] A chunk may start while the engine still generates its
    // end: the first one, and any later one that would otherwise leave a
    // silence behind the audio in hand.
    // 🚨 Only the engine whose main branch READS the flag: Qwen3's resident
    // server (doc 31 §13.5; XTTS, the other one, is retired, §13.6). On
    // Chatterbox or Piper the ask went out, was written to the journal, and
    // nothing answered it. Found at the cold review of 2026-10-27: Qwen3 was
    // buffering whole sentences because this line still said XTTS alone.
    streamWhenBehind: localEngine === 'qwen3',
  });
  // Hold audio until enough is in hand that the reply can run without holes —
  // the same trade read-aloud makes. The hold only ever happens on an engine
  // MEASURED slower than speech, so every faster engine pays nothing.
  const leadPolicy = readStreamLead();
  let leadDone = leadPolicy === 'fast';
  // 🚨 [DOC-31 §12.7.5] B, the default since 15/10 (Tony: « c tellement rapide
  // que l'attente ne serait pas perceptible, on peut tester B et voir ? »): the
  // first chunk out is never held, so a turn always opens on its first
  // sentence; the lead may still hold the chunks after it, on the same 9 s
  // clock. 'smooth' keeps A, the hold on chunk 0 decided on 20/08. Replayed on
  // 13-15/10, B removes the 5 waits left (20 s) for 15 s more of holes, and the
  // same end of reply.
  let firstGoesOut = leadPolicy !== 'smooth';
  let firstOut = false;                                // B sent its first chunk unheld
  // Each held chunk carries its own reveal and index: the clock can release
  // the lead while the loop waits on a later chunk, and a failed chunk in the
  // middle breaks any arithmetic on the loop's index.
  const held: Array<{ chunk: DecodedChunk; onStart?: () => void; index: number }> = [];
  // When the first held chunk was in hand: what the hold really costs the
  // listener is counted from here, not from the turn's start (doc 31 §12.7.2).
  let heldSince = 0;
  // 🪤 The scheduled-ahead bound has to grow with the lead, exactly as it does
  // in read-aloud: releasing five buffered chunks against a bound of four would
  // stall the synthesis chain on the spot and undo the lead just built.
  let capacity = lookahead;
  // 🚨 [DOC-31 §12.7.4] STREAM_LEAD_MAX_MS is kept on the CLOCK. Checked only
  // when a chunk arrived, the ceiling waited for the next chunk: live on 15/10
  // at 22:39, chunk 1 took 9 s on a slow XTTS and the first sound came 14 s
  // into the turn, 5 s past the 9 s it promises.
  let leadTimer: ReturnType<typeof setTimeout> | null = null;
  const clearLeadTimer = () => { if (leadTimer !== null) { clearTimeout(leadTimer); leadTimer = null; } };
  playbackRef.current = { stop: () => { clearLeadTimer(); pipe.stopAll(); } };

  /** What the lead needs right now, read from the turn as it stands. */
  const leadReading = () => {
    const m = pipe.measured();
    const haveSec = held.reduce((n, h) => n + h.chunk.samples.length / h.chunk.sampleRate, 0);
    const spentMs = performance.now() - streamStart;
    // How much lead THIS reply needs, not a flat number.
    //
    // 🚨 The estimate is possible at all because the model finishes writing
    // long before the engine finishes speaking: by the time chunk 0 is
    // synthesized the rest of the reply is usually already pushed, so
    // `items` holds the whole text. It is recomputed every iteration, so a
    // reply still streaming simply raises the target as it grows.
    //
    // Counted from the first held chunk: under B chunk 0 is already playing.
    // ⚠️ What chunk 0 has left to play is not counted in hand, so B holds a
    // little longer than it needs to, never shorter.
    const chars = items.slice(held[0]?.index ?? 0).reduce((n, it) => n + it.text.length, 0);
    const totalAudio = chars * (m?.secPerChar ?? SECONDS_PER_CHAR);
    const needSec = leadSecondsFor(totalAudio, m?.factor ?? 1);
    return { m, haveSec, spentMs, totalAudio, needSec };
  };

  /** Lets every held chunk go, in order, and never holds again this turn. */
  const releaseLead = (why: string, r: ReturnType<typeof leadReading>) => {
    leadDone = true;
    clearLeadTimer();
    capacity = Math.max(lookahead, held.length + lookahead);
    // 🪤 The wait is counted from the first held chunk, never from the
    // turn's start: that figure included chunk 0's own synthesis, and read
    // as « 51 turns held 3 s or more » where 10 had waited that long.
    // Under B the first sound is already out, so the line names the chunk that
    // waited instead (and the replay tool reads which rule ran from it).
    const waitedMs = Math.round(performance.now() - heldSince);
    const waited = firstOut ? `chunk ${held[0]?.index ?? 0} waited ${waitedMs}ms`
      : `first sound waited ${waitedMs}ms past chunk ${held[0]?.index ?? 0}`;
    ttsNote(`[tts] stream lead: ${(r.m?.factor ?? 0).toFixed(2)}× realtime over ${r.m?.chars ?? 0}ch`
      + ` → ${why}: ${waited}, ${Math.round(r.spentMs)}ms into the turn, ${r.haveSec.toFixed(1)}s in hand`
      + ` (needed ${r.needSec.toFixed(1)}s of ${r.totalAudio.toFixed(0)}s) across ${held.length} chunk(s)`);
    for (const h of held) pipe.schedule(h.chunk, h.onStart);
    held.length = 0;
  };


  /** Holds a chunk while the lead is built, or lets the whole lead go. */
  const holdOrRelease = (cur: DecodedPart, item: (typeof items)[number] | undefined, i: number): void => {
    if (held.length === 0) heldSince = performance.now();
    held.push({ chunk: cur, onStart: item?.onStart, index: i });
    const r = leadReading();
    const { m, haveSec, spentMs } = r;
    // No engine deficit, or the lead is built, or the budget is spent, or
    // the turn is over → release everything and never hold again this turn.
    //
    // 🚨 [DOC-31 §12.7.1] A streamed head releases it too. The sidecar
    // streams only at 0.8× realtime or better, measured at THIS chunk's
    // first yield, so a head is a fresher reading than `measured()`, which
    // counts a streamed chunk only at its last part. Live on 15/10: chunk 0
    // « D'accord. » (9 characters) measured 1.34× and held the first sound
    // 5.3 s, until chunk 1 was whole and chunk 2's head had arrived, while
    // chunk 1 was streaming at 0.67×.
    //
    // 🚨 [DOC-31 §12.7.2] So does a measure too thin to trust
    // (LEAD_MIN_MEASURED_CHARS): it reads the engine's cost per call.
    const release = !m ? 'nothing measured'
      : !engineNeedsLead(m.factor) ? 'faster than speech'
      : m.chars < LEAD_MIN_MEASURED_CHARS ? `measured on ${m.chars}ch, under ${LEAD_MIN_MEASURED_CHARS}`
      : cur.next !== undefined ? `chunk ${i} streamed`
      : haveSec >= r.needSec ? 'lead built'
      : spentMs >= STREAM_LEAD_MAX_MS ? 'budget spent'
      : closed && i + 1 >= items.length ? 'turn over'
      : null;
    if (release !== null) releaseLead(release, r);
    else if (leadTimer === null) {
      // The rest of the budget runs on the clock from here, whatever the
      // next chunk costs.
      leadTimer = setTimeout(() => {
        leadTimer = null;
        if (genRef.current !== gen || leadDone || held.length === 0) return;
        releaseLead('budget spent (clock)', leadReading());
      }, STREAM_LEAD_MAX_MS - spentMs);
    }
  };

  const runTurn = async (): Promise<void> => {
    for (let i = 0; ; i++) {
      while (genRef.current === gen && i >= items.length && !closed) await pipe.untilWoken();
      if (genRef.current !== gen) return;
      if (i >= items.length && closed) break;
      for (let k = i; k <= i + capacity && k < items.length; k++) pipe.enqueue(k);
      const item = items[i];
      const cur = await pipe.get(i);
      if (genRef.current !== gen) return;
      if (!cur) { item?.onStart?.(); continue; }     // failed sentence → reveal, skip its audio
      // ── B: the first chunk out is never held (doc 31 §12.7.5) ──
      if (!leadDone && firstGoesOut) {
        firstGoesOut = false;
        firstOut = true;
        pipe.schedule(cur, item?.onStart);
        await pipe.waitForCapacity(capacity);
        if (genRef.current !== gen) return;
        continue;
      }
      // ── Hold, while the deficit is still bigger than what is in hand ──
      // 🪤 The reveal callbacks must NOT fire while holding: they light up the
      // text as its audio starts, and firing them early would show a sentence
      // the listener has not heard yet. They ride with `held` and go out in
      // order when the lead is released.
      if (!leadDone) {
        holdOrRelease(cur, item, i);
        if (!leadDone) continue;                     // still building — do not schedule yet
        await pipe.waitForCapacity(capacity);
        if (genRef.current !== gen) return;
        continue;
      }
      pipe.schedule(cur, item?.onStart);
      await pipe.waitForCapacity(capacity);
      if (genRef.current !== gen) return;
    }
    await pipe.drain();
    if (genRef.current !== gen) return;
    playbackRef.current = null;
    activeRef.current = null;
    setActiveKey(null);
    setLoadingKey(null);
  };
  void runTurn();

  return {
    push: (text, onStart) => {
      if (genRef.current !== gen || closed) return;
      const clean = applyLexicon(stripMarkdown(text));
      // 🚨 Cutting only the FIRST push was half a fix, and the journal named the
      // other half: `stream 0: 28ch → 2088ms audio` followed by
      // `stream 1: 205ch → 14587ms synth`. Two seconds of speech, then twelve
      // seconds of nothing. A tiny opener bought a fast start and handed back a
      // void immediately behind it.
      //
      // So the budget RAMPS. On an engine slower than speech the wait after a
      // chunk is proportional to that chunk's own length, so small early chunks
      // spread the same total silence into short hesitations instead of one
      // hole — and by the time the budget is full, audio has been running long
      // enough for a longer chunk to read better.
      const target = STREAM_RAMP[Math.min(pushCount, STREAM_RAMP.length - 1)] ?? cap;
      // 🚨 splitAtClauses, NOT splitForTts: a small budget there falls through to
      // WORD cuts, and a mid-clause fragment makes this engine ramble — 84
      // characters produced 34 seconds of audio and a 50-second synthesis that
      // read as the app being frozen. The seam must land where the writer put
      // punctuation. splitForTts still guards the far end, in case a single
      // clause exceeds what the engine accepts at all.
      const parts = clean
        ? splitAtClauses(clean, Math.min(target, cap)).flatMap(c => splitForTts(c, cap))
        : [];
      if (parts.length === 0) { onStart?.(); return; } // unspeakable → still reveal
      pushCount += 1;
      parts.forEach((part, j) => items.push({ text: part, onStart: j === 0 ? onStart : undefined }));
      pipe.wakeUp();
    },
    end: () => {
      if (genRef.current !== gen) return;
      closed = true;
      pipe.wakeUp();
    },
  };
}

/** Opens one spoken turn: supersedes what plays, picks the engine, hands the turn to it. */
function openStream(
  k: SpeechKit, clearAudio: () => void, key: string, lang?: string, gov?: { protectedVaults?: string[] },
): SpeechStream {
  const { genRef, activeRef, setLoadingKey } = k;
  // The lazy warm, of the engine this stream speaks with (readVoiceEngine
  // below), not read-aloud's: with a split they differ (doc 31 §13.3).
  warmLocalIfConfigured(readVoiceEngine());
  const gen = ++genRef.current;             // supersede anything playing
  window.speechSynthesis?.cancel();
  clearAudio();
  activeRef.current = key;
  setLoadingKey(key);

  // [VAULT-GOV] Same rule as `speak`, and this is the path the VOICE ASSISTANT
  // uses — the one place where a spoken answer is the whole product. Protected
  // memory in the reply means the cloud voice is skipped and a local one speaks;
  // the user still hears the answer, it just never leaves the machine.
  const keepLocal = !!gov?.protectedVaults?.length;
  // The voice of the avatar the shown desktop wears, or the app's (doc 181 §3).
  const family = speakingFamily();
  lang = speakingLang(lang);
  const engine = keepLocal && family === 'elevenlabs' ? 'system' : family;
  if (keepLocal && family === 'elevenlabs') {
    console.warn(`[TTS] [VAULT-GOV] cloud voice skipped for the stream — grounded in: ${gov?.protectedVaults?.join(' | ')}`);
  }

  // ── System voice: speechSynthesis queues utterances natively ──
  if (engine === 'system' || (engine === 'elevenlabs' && !speakingElevenVoice())) {
    return systemStream(k, key, gen, lang);
  }

  return pcmStream(k, key, gen, lang, gov, engine);
}

export function useTextToSpeech() {
  const [hasSystemVoices, setHasSystemVoices] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null); // synthesis fetch in flight
  const activeRef = useRef<string | null>(null);
  const playbackRef = useRef<PcmPlayback | null>(null);  // Web Audio PCM playback
  // Generation counter: every speak/stop bumps it, so an in-flight chunk chain
  // (or a stale utterance callback) can tell it has been superseded — key
  // equality alone can't, because the same message may be re-spoken.
  const genRef = useRef(0);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) { setHasSystemVoices(false); return; }
    const check = () => setHasSystemVoices(synth.getVoices().length > 0);
    check();
    synth.addEventListener?.('voiceschanged', check);
    return () => {
      synth.removeEventListener?.('voiceschanged', check);
      synth.cancel();
    };
  }, []);

  const clearAudio = useCallback(() => {
    if (playbackRef.current) { playbackRef.current.stop(); playbackRef.current = null; }
  }, []);

  const stop = useCallback(() => {
    genRef.current += 1; // invalidate any in-flight chunk chain
    window.speechSynthesis?.cancel();
    clearAudio();
    activeRef.current = null;
    setActiveKey(null);
    setLoadingKey(null);
  }, [clearAudio]);

  useEffect(() => () => { genRef.current += 1; window.speechSynthesis?.cancel(); clearAudio(); }, [clearAudio]);

  const speakSystem = useCallback((key: string, clean: string, lang?: string) => {
    speakSystemUtterances({ genRef, activeRef, playbackRef, setActiveKey, setLoadingKey }, key, clean, lang);
  }, []);

  const speakPcmChunks = useCallback((
    key: string,
    chunks: string[],
    synthesize: Synthesize,
    fallback: (rest: string) => void,
    lookahead: number,
  ): Promise<void> => playPcmChunks({ genRef, activeRef, playbackRef, setActiveKey, setLoadingKey }, stop, key, chunks, synthesize, fallback, lookahead), [stop]);

  /**
   * How a whole message is cut for read-aloud.
   *
   * 🚨 Packed by default, and that is a reversal. Read-aloud moved to
   * one-sentence chunks in July 2026 to make the end-of-sentence breath land
   * after every sentence — but on an engine that carries prosody across a
   * paragraph, that hands it one isolated sentence at a time: an independent
   * contour and an independent restart for each, which is exactly what "the
   * sentences are read one by one" describes. Packing gives the model the
   * transitions back and lets OUR fixed pause fall three to five times less
   * often. FIRST_CHUNK keeps the audio starting as fast as before.
   */
  const chunkMessage = useCallback((clean: string, cap: number): string[] => (
    readChunking() === 'sentence'
      ? splitSentencesForTts(clean, cap)
      : splitForTts(clean, cap, FIRST_CHUNK)
  ), []);

  const speakEleven = useCallback((key: string, clean: string) => {
    void speakPcmChunks(
      key,
      chunkMessage(clean, ELEVEN_CHUNK),
      makeElevenSynth(onceFallbackNotifier()),          // surfaces the reason on failure
      (rest) => speakSystem(key, rest),                 // fallback to offline voice
      ELEVEN_LOOKAHEAD,
    );
  }, [speakPcmChunks, speakSystem, chunkMessage]);

  const speakLocal = useCallback((key: string, clean: string, lang?: string) => {
    warmLocalIfConfigured(); // first audio act of the session — the lazy warm
    // The avatar's engine when it has one (doc 181 §3); unset, makeLocalSynth reads the app's.
    const local = makeLocalSynth(onceFallbackNotifier(), speakingLocalEngine(''), lang); // surfaces the reason on failure
    void speakPcmChunks(
      key,
      chunkMessage(clean, localChunkChars(local.engine)),
      local.synth,
      (rest) => speakSystem(key, rest, lang),
      LOCAL_LOOKAHEAD,
    );
  }, [speakPcmChunks, speakSystem, chunkMessage]);

  /**
   * Streaming speech for the voice assistant: ONE growable gapless pipeline
   * per spoken turn. Sentences pushed while earlier ones play are synthesized
   * ahead (bounded lookahead) and scheduled back-to-back on the shared audio
   * clock — no more full-synthesis hole between sentences. busy
   * (loadingKey → activeKey) spans the whole turn and clears once the last
   * audio finishes after end().
   */
  const speakStream = useCallback((key: string, lang?: string, gov?: { protectedVaults?: string[] }): SpeechStream => openStream(
    { genRef, activeRef, playbackRef, setActiveKey, setLoadingKey }, clearAudio, key, lang, gov,
  ), [clearAudio]);

  /**
   * Speaks a reply.
   *
   * [VAULT-GOV] `protectedVaults` names the vaults the text is grounded in. When it
   * is non-empty the ElevenLabs engine is skipped and a local voice speaks instead —
   * the answer the route guard kept on this machine was otherwise POSTed to a cloud
   * voice in full, which is the same exfiltration through a different door.
   *
   * Downgraded rather than refused, unlike the embedding case, and the difference is
   * real: a local voice is a complete substitute (different quality, same function),
   * whereas a locally-embedded protected vault would land in a different vector space
   * and silently corrupt its own retrieval. Here the user still HEARS the answer.
   */
  const speak = useCallback((key: string, text: string, lang?: string, gov?: { protectedVaults?: string[] }) => {
    genRef.current += 1; // supersede any in-flight chunk chain before starting
    window.speechSynthesis?.cancel();
    clearAudio();
    const clean = applyLexicon(stripMarkdown(text)); // custom pronunciations, all engines
    if (!clean) return;
    // The voice and language of the avatar the shown desktop wears, or the app's (doc 181 §3).
    const engine = speakingFamily();
    lang = speakingLang(lang);
    const keepLocal = !!gov?.protectedVaults?.length;
    if (keepLocal && engine === 'elevenlabs') {
      console.warn(`[TTS] [VAULT-GOV] cloud voice skipped — grounded in: ${gov?.protectedVaults?.join(' | ')}`);
    }
    if (engine === 'elevenlabs' && speakingElevenVoice() && !keepLocal) speakEleven(key, clean);
    else if (engine === 'local') speakLocal(key, clean, lang);
    else speakSystem(key, clean, lang);
  }, [clearAudio, speakEleven, speakLocal, speakSystem]);

  /** Toggle: stop if this key is playing/loading, else speak it. */
  const toggle = useCallback((key: string, text: string, lang?: string, gov?: { protectedVaults?: string[] }) => {
    if (activeRef.current === key) stop();
    else speak(key, text, lang, gov);
  }, [speak, stop]);

  // Available if any engine can speak: system voices, ElevenLabs, or a local engine.
  const family = speakingFamily();
  const available = hasSystemVoices || family === 'local' || (family === 'elevenlabs' && !!speakingElevenVoice());

  return { available, activeKey, loadingKey, speak, speakStream, stop, toggle };
}
