// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNoteReadAloud — read one note aloud with a CHOSEN engine.
 *
 * The panel offers what is actually speakable on this machine: the OS voice,
 * plus every local engine whose sidecar reports ready (probed, never assumed).
 * Local synthesis rides the reader bridge (synthesizeUnit): the same lexicon,
 * clause-safe cuts, quote handling and breaths as every other speaking surface
 * — nothing here is a second implementation, only a second caller.
 *
 * Playback is unit-by-unit with one unit synthesized ahead. The chosen engine
 * is persisted; the voice/speed/expressivity knobs stay the Settings → Voice
 * ones, exactly like the chat.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LOCAL_TTS_ENGINES, readLocalSpeed, readLocalVoice } from '../chat/localTtsEngines';
import { splitForTts, speakableChunk, stripMarkdown, SYSTEM_CHUNK } from '../chat/ttsChunking';
import { applyLexicon, readTtsVolume } from '../chat/ttsPreferences';
import { freshAudioCtx, decodePcm, ttsOutput } from '../chat/ttsAudio';
import { synthesizeUnit } from '../../../hooks/pluginBridge/readerSpeech';
import { detectNoteLanguage } from './noteLanguage';

export interface ReadAloudEngine {
  id: string;
  /** Product name; 'system' is labeled by the caller (it is translatable). */
  name: string;
}

export type ReadAloudState = 'idle' | 'loading' | 'playing';

const ENGINE_CHOICE_KEY = 'mnemo:notes_read_engine';

/** What a read touches: the generation counter, the playing source, the exposed state. */
interface ReadKit {
  genRef: React.MutableRefObject<number>;
  srcRef: React.MutableRefObject<AudioBufferSourceNode | null>;
  setState: (s: ReadAloudState) => void;
  setProgress: (p: { done: number; total: number } | null) => void;
  setError: (e: string | null) => void;
  setLangFallback: (l: string | null) => void;
}

// What can actually speak here — the OS voice, plus every sidecar that
// reports ready. A downloaded-but-broken engine never reaches the list.
async function probeEngines(
  isAlive: () => boolean,
  setEngines: (e: ReadAloudEngine[]) => void,
  setProbing: (p: boolean) => void,
): Promise<void> {
  const found: ReadAloudEngine[] = [];
  if (window.speechSynthesis) found.push({ id: 'system', name: 'system' });
  for (const engine of LOCAL_TTS_ENGINES.filter(e => e.available)) {
    try {
      const res = await window.mnemo.tts.localStatus(engine.id);
      if (res.success && res.data?.ready) found.push({ id: engine.id, name: engine.name });
    } catch (err) {
      console.warn('[NotesApp] TTS engine probe failed:', engine.id, err);
    }
  }
  if (!isAlive()) return;
  setEngines(found);
  setProbing(false);
  // The persisted choice warms as soon as it is known ready — the first
  // click should meet a loaded model, not start loading one.
  const chosen = (() => {
    try { return localStorage.getItem(ENGINE_CHOICE_KEY); } catch { return null; }
  })();
  if (chosen && chosen !== 'system' && found.some(e => e.id === chosen)) {
    void window.mnemo.tts.localWarm(chosen).catch(err =>
      console.warn('[NotesApp] TTS warm failed:', chosen, err));
  }
}

/** Remember the chosen engine and warm its sidecar. */
function pickEngine(setEngineId: (id: string) => void, id: string): void {
  setEngineId(id);
  try {
    localStorage.setItem(ENGINE_CHOICE_KEY, id);
  } catch (err) {
    console.warn('[NotesApp] Could not persist the read-aloud engine:', err);
  }
  // Warm the sidecar NOW, while the human is still reading: a cold XTTS
  // loads gigabytes on the first request, and that minute of silence was
  // being paid at the moment they pressed play.
  if (id !== 'system') {
    void window.mnemo.tts.localWarm(id).catch(err =>
      console.warn('[NotesApp] TTS warm failed:', id, err));
  }
}

/** Silence the read under way and return to idle. */
function silence(kit: Pick<ReadKit, 'genRef' | 'srcRef' | 'setState' | 'setProgress'>): void {
  kit.genRef.current += 1;
  window.speechSynthesis?.cancel();
  try { kit.srcRef.current?.stop(); } catch { /* not started or already done */ }
  kit.srcRef.current = null;
  kit.setState('idle');
  kit.setProgress(null);
}

/** ── OS voice: speechSynthesis queues utterances natively ── */
function speakWithSystem(kit: ReadKit, clean: string, lang: string | null, gen: number): void {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const chunks = splitForTts(applyLexicon(clean), SYSTEM_CHUNK);
  if (chunks.length === 0) return;
  const voice = lang
    ? synth.getVoices().find(v => v.lang.toLowerCase().startsWith(lang))
    : undefined;
  if (lang && !voice) kit.setLangFallback(lang);
  kit.setState('playing');
  let remaining = chunks.length;
  for (const chunk of chunks) {
    const u = new SpeechSynthesisUtterance(speakableChunk(chunk));
    u.volume = readTtsVolume();
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    const done = () => {
      if (kit.genRef.current !== gen) return;
      remaining -= 1;
      if (remaining <= 0) kit.setState('idle');
    };
    u.onend = done;
    u.onerror = done;
    synth.speak(u);
  }
}

/** Piper voices are per-language FILES: an installed one that speaks `lang`, if any. */
async function piperVoiceFor(kit: ReadKit, lang: string, voice: string): Promise<string> {
  try {
    const installed = await window.mnemo.tts.piperInstalled();
    const match = installed.success
      ? installed.data?.voices.find(v => v.toLowerCase().startsWith(lang))
      : undefined;
    if (match) voice = match;
    else kit.setLangFallback(lang);
  } catch (err) {
    console.warn('[NotesApp] Piper installed-voices lookup failed:', err);
  }
  return voice;
}

/** Play one synthesized buffer; resolves when it ends. */
function playBuffer(kit: ReadKit, ctx: AudioContext, buffer: AudioBuffer, i: number): Promise<void> {
  return new Promise<void>(resolve => {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = readTtsVolume();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(ttsOutput());
    kit.srcRef.current = src;
    src.onended = () => { gain.disconnect(); resolve(); };
    if (i === 0) kit.setState('playing');
    src.start();
  });
}

/** ── Local engine: paragraph units through the reader bridge, one ahead ── */
async function speakLocally(kit: ReadKit, engineId: string, clean: string, lang: string | null, gen: number): Promise<void> {
  kit.setState('loading');
  const units = clean.split(/\n{2,}/).map(u => u.trim()).filter(u => /[\p{L}\p{N}]/u.test(u));
  if (units.length === 0) { kit.setState('idle'); return; }
  let voice = readLocalVoice(engineId);
  if (lang) {
    const def = LOCAL_TTS_ENGINES.find(e => e.id === engineId);
    if (def?.voiceIsLanguage) {
      // Cloning engines name their voice BY language code (xtts 'fr'…).
      if (def.voices.some(v => v.id === lang)) voice = lang;
      else kit.setLangFallback(lang);
    } else if (engineId === 'piper' && !voice.toLowerCase().startsWith(lang)) {
      // Piper voices are per-language FILES — use an installed one that
      // speaks the note's language, if any was downloaded.
      voice = await piperVoiceFor(kit, lang, voice);
    }
    if (kit.genRef.current !== gen) return;
  }
  const speed = readLocalSpeed();
  const ctx = freshAudioCtx(); // a new read: rebuilt if the output device changed

  const synthAt = (i: number) => synthesizeUnit({
    engine: engineId, text: units[i] ?? '', next: units[i + 1], voice, speed,
  });

  kit.setProgress({ done: 0, total: units.length });
  let ahead = synthAt(0);
  for (let i = 0; i < units.length; i++) {
    const res = await ahead;
    ahead = i + 1 < units.length ? synthAt(i + 1) : ahead;
    if (kit.genRef.current !== gen) return;
    kit.setProgress({ done: i + 1, total: units.length });
    if (!res.success) {
      console.warn('[NotesApp] Read-aloud synthesis failed:', res.error);
      kit.setError(res.error);
      kit.setState('idle');
      kit.setProgress(null);
      return;
    }
    const samples = decodePcm(res.pcmBase64);
    if (samples.length === 0) continue;
    const buffer = ctx.createBuffer(1, samples.length, res.sampleRate);
    buffer.getChannelData(0).set(samples);
    await playBuffer(kit, ctx, buffer, i);
    if (kit.genRef.current !== gen) return;
  }
  kit.setState('idle');
  kit.setProgress(null);
}

/** Read `rawText` with `engineId`, after silencing any read under way. */
async function readAloud(kit: ReadKit, engineId: string, stop: () => void, rawText: string): Promise<void> {
  stop();
  kit.setError(null);
  kit.setLangFallback(null);
  const gen = ++kit.genRef.current;
  const clean = stripMarkdown(rawText).trim();
  if (!clean) return;

  // The note's OWN language drives the voice — notes come in several
  // languages and a French voice reading English is noise. When nothing
  // wins clearly the configured voice stays: a fallback, never a guess.
  const lang = detectNoteLanguage(clean);

  if (engineId === 'system') {
    speakWithSystem(kit, clean, lang, gen);
    return;
  }
  await speakLocally(kit, engineId, clean, lang, gen);
}

export function useNoteReadAloud() {
  const [engines, setEngines] = useState<ReadAloudEngine[]>([]);
  const [probing, setProbing] = useState(true);
  const [state, setState] = useState<ReadAloudState>('idle');
  const [error, setError] = useState<string | null>(null);
  /** Language detected in the note but not speakable by the chosen engine. */
  const [langFallback, setLangFallback] = useState<string | null>(null);
  /** Where the read stands — the silence of a cold sidecar must not be mute. */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [engineId, setEngineId] = useState<string>(() => {
    try {
      return localStorage.getItem(ENGINE_CHOICE_KEY) ?? 'system';
    } catch {
      return 'system';
    }
  });

  const genRef = useRef(0);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    let alive = true;
    void probeEngines(() => alive, setEngines, setProbing);
    return () => { alive = false; };
  }, []);

  const chooseEngine = useCallback((id: string) => {
    pickEngine(setEngineId, id);
  }, []);

  const stop = useCallback(() => {
    silence({ genRef, srcRef, setState, setProgress });
  }, []);

  // Leaving the note (or the app) must silence it — same rule as every listener.
  useEffect(() => () => {
    genRef.current += 1;
    window.speechSynthesis?.cancel();
    try { srcRef.current?.stop(); } catch { /* not started or already done */ }
  }, []);

  const play = useCallback((rawText: string): Promise<void> => readAloud(
    { genRef, srcRef, setState, setProgress, setError, setLangFallback }, engineId, stop, rawText,
  ), [engineId, stop]);

  return { engines, probing, engineId, chooseEngine, state, error, langFallback, progress, play, stop };
}
