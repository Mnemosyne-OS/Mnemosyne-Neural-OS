// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localTtsEngines — catalogue of offline neural TTS engines the user can
 * download & pick (Settings → Voice). Piper runs as its own process; the others
 * are Python sidecars. Every engine but Piper clones the user's voice from ONE
 * shared recorded sample, so it is recorded once and serves them all.
 */
import { currentLang } from '../../../i18n/useI18n';
import { RETIRED_VOICE_ENGINES } from '../../../../../shared/models/retiredVoiceEngines';
export interface LocalTtsVoice { id: string; label: string }
/** One offline engine as Settings › Voice shows it, and the facts the speaking
 *  path reads from it (chunk budget, which knobs reach it, the weights floor). */
export interface LocalTtsEngine {
  id: string;
  /** Product name — a proper noun, never translated. */
  name: string;
  /** i18n key for the one-line description; `desc` is the fallback. */
  descKey: string;
  desc: string;
  size: string;
  /**
   * Weights that have to become resident when this engine runs, GB — a numeric
   * floor for the memory gate in front of the orb, which now spawns this engine
   * at session open rather than on the first sentence.
   *
   * Its own field and not a parse of `size`: that one is a display string, and
   * it is already written three different ways in this very file ("~5 GB",
   * "~4,5 GB"). A gate reading prose is a gate that moves when someone edits a
   * label. Piper carries none — it holds nothing between utterances, so there
   * is no residency to warn about.
   */
  weightsGb?: number;
  available: boolean;     // false = "coming soon", greyed out
  /**
   * The operating systems this engine installs on (`process.platform` values),
   * or absent for every one. The card says so on the others instead of offering
   * a download that main refuses by name (doc 31 §13.6).
   */
  platforms?: readonly string[];
  voices: LocalTtsVoice[];
  /** True when a voice id IS the language code ('fr'), as opposed to naming a
   *  downloaded voice file the way Piper's 'fr_FR-siwis-medium' does. Drives
   *  which language the test phrase is written in. */
  voiceIsLanguage: boolean;
  /** Speaks with the user's own recorded sample. The sample is SHARED across
   *  engines (main keeps one), so recording it on any card serves them all. */
  canClone: boolean;
  /**
   * The Speed slider actually REACHES this engine.
   *
   * 🚨 It used to be drawn under Piper's card only, while `readLocalSpeed()` was
   * sent on EVERY local synthesis — so slowing Piper down silently lowered
   * Chatterbox's cfg_weight, from a control the Chatterbox card did not show.
   * A knob that acts on an engine must be visible on that engine.
   *
   * Piper: `length_scale`. Chatterbox: `cfg_weight`. Zonos: `speaking_rate`.
   * Qwen3 is false because its server takes no pacing argument at all —
   * showing the slider there would be a control that does nothing.
   */
  hasSpeed: boolean;
  /**
   * The range the Speed control actually REACHES on this engine — null when it
   * reaches nothing, so no control is drawn at all.
   *
   * 🚨 `hasSpeed` says "a knob exists"; this says "and here is where it does
   * something". They are not the same, and the gap was a lie on screen: on
   * Chatterbox the pace rides `cfg_weight`, and `chatterboxCfgWeight` reads
   * `speed < 1 ? CFG_DEFAULT * speed : CFG_DEFAULT` — so 1×, 1.5× and 2× are
   * byte-identical and only SLOWING does anything. The reader was showing 2×
   * and promising an effect the engine cannot produce.
   */
  speedRange: { min: number; max: number } | null;
  /**
   * Global expressivity (Chatterbox's `exaggeration`).
   *
   * 🚨 NOT a per-sentence knob: it is baked into the voice conditioning
   * (`prepare_conditionals(audio_prompt_path, exaggeration=…)`), so each change
   * re-prepares the clone ONCE — the card says so. The per-sentence modulation
   * rides cfg_weight instead (see expressivityForChunk).
   *
   * Zonos is false on purpose: its expressivity is an 8-slot emotion VECTOR, a
   * different control that deserves its own UI rather than a fake slider.
   */
  hasExpressivity: boolean;
  /**
   * Longest chunk handed to this engine, in characters.
   *
   * 🪤 This used to be `engine === 'xtts' ? XTTS_CHUNK : PIPER_CHUNK`, so every
   * engine that was not XTTS inherited PIPER's budget — Chatterbox, a 0.5B
   * neural model, was being handed the allowance of a per-sentence C++ process.
   * Same hardcoded-pair shape as the resolver bug: the registry decides.
   */
  chunkChars: number;
}

/**
 * The registry — the ONE place an engine is declared. Every reader below
 * resolves an id through it, so an engine unknown here is unknown everywhere.
 * An entry with `available: false` is shown greyed and never selected.
 */
export const LOCAL_TTS_ENGINES: LocalTtsEngine[] = [
  {
    id: 'piper', name: 'Piper', size: '~290 MB', available: true, voiceIsLanguage: false, canClone: false, chunkChars: 600,
    // `length_scale` is a true tempo: the whole range is real, both ways.
    hasSpeed: true, speedRange: { min: 0.5, max: 2 }, hasExpressivity: false,
    descKey: 'voice.engPiper', desc: 'Natural French, Spanish & English · offline',
    voices: [
      { id: 'fr_FR-siwis-medium', label: 'Siwis · Français ♀' },
      { id: 'es_MX-claude-high', label: 'Claude · Español (Méx.) ★ HQ' },
      { id: 'es_ES-sharvard-medium', label: 'Sharvard · Español (Esp.)' },
      { id: 'en_US-amy-medium', label: 'Amy · English ♀' },
    ],
  },
  {
    // Qwen3-TTS 12Hz 1.7B Base (Alibaba, Apache-2.0, model included). No
    // Python, no torch. Two ways to speak (doc 31 §13.5): the RESIDENT server
    // (qwentts.cpp `tts-server`, GGML on CUDA or Vulkan, talker Q4_K_M + codec,
    // 1.5 GB of GGUF, ~2.3 GB resident) is the conversation engine — first
    // chunk ~200 ms, 0.3× realtime measured in the orb on 2026-10-27; the
    // one-shot `llama-tts` of the pinned llama.cpp release is the fallback
    // when no server is built, and reloads the model before every sentence.
    //
    // The 7 voices are the app's UI locales that the model declares (it speaks
    // zh en de it pt es ja ko fr ru, read from the PR that merged it); an id
    // outside that list is refused by name in main (speakQwen3), never mapped.
    //
    // 🚨 chunkChars is DERIVED. The model emits 12.5 codec frames per second of
    // audio inside a llama.cpp context the speak path sizes from the text
    // (qwen3ContextFor: 768 + 1.5 × chars, clamped 1024–4096). 300 characters
    // measured ~17 s of French (doc 31 §13) = 215 frames, far inside the
    // 1 280-token context that length gets, and under the 40 s the sentence
    // packer was tuned for on Chatterbox.
    //
    // 🚨 weightsGb is what the card must hold while Qwen3 speaks: the resident
    // server measured 2.3 GB (Q4_K_M) plus its buffers, and the one-shot CLI
    // +3.3 to +4.7 GB per call (doc 31 §13.3). The gate in front of the orb
    // reads it as the envelope, so it gets the larger of the two.
    // 🚨 Windows x64 only: the server is our own Vulkan build (doc 31 §13.6),
    // and there is no Metal or Linux build yet. Chatterbox clones there.
    id: 'qwen3', name: 'Qwen3-TTS', size: '~1,5 GB', weightsGb: 4, available: true, platforms: ['win32'], voiceIsLanguage: true, canClone: true, chunkChars: 300,
    // llama-tts has no tempo argument — no control, not a disabled one.
    hasSpeed: false, speedRange: null, hasExpressivity: false,
    descKey: 'voice.engQwen3', desc: 'Voice cloning · 10 languages · GPU · resident server, loaded once',
    voices: [
      { id: 'fr', label: 'Français' },
      { id: 'es', label: 'Español' },
      { id: 'en', label: 'English' },
      { id: 'de', label: 'Deutsch' },
      { id: 'pt', label: 'Português' },
      { id: 'ru', label: 'Русский' },
      { id: 'zh', label: '中文' },
    ],
  },
  {
    // Chatterbox Multilingual v3 — 0.5B, MIT. Clones and speaks 23 languages,
    // in Python on CUDA or Apple's MPS (the cloning engine of Mac and Linux
    // until Qwen3 is built there, doc 31 §13.6), and it takes an expressivity number
    // per utterance. ⚠️ Every generated file carries an inaudible PerTh
    // watermark, embedded locally — see doc 31.
    //
    // The 7 voices below are the app's OWN UI locales, not an arbitrary subset:
    // each one also has a test sentence written in it (voiceShared), so the
    // Test button exercises the language it names instead of speaking English
    // with a foreign language_id. The model itself declares 23 — ar da de el en
    // es fi fr he hi it ja ko ms nl no pl pt ru sv sw tr zh, read from the
    // installed package's SUPPORTED_LANGUAGES on 2026-08-19 — and rejects
    // anything else by name, so adding one here is a label + a test sentence.
    // 🚨 chunkChars is DERIVED, not chosen. Chatterbox generates speech tokens
    // autoregressively at S3_TOKEN_RATE = 25 per second of audio, and
    // mtl_tts.generate hardcodes max_new_tokens = 1000 — a HARD ceiling of 40
    // seconds of audio per utterance. Approach it and the model loses alignment:
    // its own analyser starts forcing EOS and reporting token repetition, and
    // what comes out is a growl. One chunk of 500 characters measured 26 s of
    // audio (2026-08-20) — 65% of the ceiling — and produced exactly that.
    // 280 characters is ~19 s — comfortably under half the ceiling rather than
    // exactly on it — and still carries two or three sentences, which is what the
    // packing was for.
    id: 'chatterbox', name: 'Chatterbox', size: '~4,5 GB', weightsGb: 4.5, available: true, voiceIsLanguage: true, canClone: true, chunkChars: 280,
    // 🚨 SLOWING ONLY. cfg_weight tightens the model onto its conditioning;
    // lowering it loosens and slows, raising it past the default does not speed
    // speech up, so chatterboxCfgWeight ignores anything at or above 1.
    hasSpeed: true, speedRange: { min: 0.5, max: 1 }, hasExpressivity: true,
    descKey: 'voice.engChatterbox', desc: 'Expressive · 23 languages · clones your voice · GPU · needs Python',
    voices: [
      { id: 'fr', label: 'Français' },
      { id: 'es', label: 'Español' },
      { id: 'en', label: 'English' },
      { id: 'de', label: 'Deutsch' },
      { id: 'pt', label: 'Português' },
      { id: 'ru', label: 'Русский' },
      { id: 'zh', label: '中文' },
    ],
  },
  {
    // Zonos-v0.1 transformer — 1.6B, Apache 2.0. The expressive ceiling of the
    // local options: emotion is a VECTOR, not a knob. Its eSpeak-NG backend now
    // ships as a wheel (espeakng-loader), so nothing has to be installed by
    // hand. ⚠️ 6 GB of VRAM is a MINIMUM, not a recommendation.
    // ⛔ available: false — PARKED 2026-08-19. Everything installs and the model
    // loads on the GPU, but every synthesis dies in Zonos's own
    // SpeakerEmbeddingLDA constructor ("cuda:0 and cpu"), three frames deep in
    // __init__. Each piece reproduces GREEN in isolation on the same machine —
    // in a context, out of one, nested, and the mel transform alone — so the
    // fault needs the full sidecar state and could not be cornered from here.
    // Seven distinct failures were found and fixed on the way; this is the
    // eighth and it stays open. The code and the doc are kept: doc 31 §4bis.
    id: 'zonos', name: 'Zonos-v0.1', size: '~5,5 GB', weightsGb: 5.5, available: false, voiceIsLanguage: true, canClone: true, chunkChars: 500,
    // `speaking_rate` is an explicit tempo — real in both directions.
    hasSpeed: true, speedRange: { min: 0.5, max: 2 }, hasExpressivity: false,
    descKey: 'voice.engZonos', desc: 'Emotion vector · FR/ES/EN/DE/ZH/JA · 6 GB VRAM · needs Python',
    voices: [
      { id: 'fr', label: 'Français' },
      { id: 'es', label: 'Español' },
      { id: 'en', label: 'English' },
      { id: 'de', label: 'Deutsch' },
      { id: 'zh', label: '中文' },
      { id: 'ja', label: '日本語' },
    ],
  },
];

/** The OS this window runs on, as the preload reports it; undefined when unknown (tests). */
function currentPlatform(): string | undefined {
  try { return window.mnemo?.window?.platform; } catch { return undefined; }
}

/**
 * Whether an engine installs on this machine. An unknown platform answers
 * yes: hiding a card on a guess would be worse than main's named refusal.
 */
export function engineRunsHere(e: Pick<LocalTtsEngine, 'platforms'>, platform: string | undefined = currentPlatform()): boolean {
  return !e.platforms || platform === undefined || e.platforms.includes(platform);
}

/**
 * Engines that left this registry: main's own list (retiredVoiceEngines), so
 * the two halves cannot disagree. A stored choice naming one is moved at boot
 * (migrateRetiredEngines); main refuses it by name (`ENGINE_RETIRED`). The
 * recorded voice was never an engine's own: every cloning engine speaks the
 * same sample, which stays.
 */
export const RETIRED_LOCAL_ENGINES: readonly string[] = RETIRED_VOICE_ENGINES;

/**
 * Set when a retired engine's choice found no installed cloning engine to go
 * to: Settings › Voice says what happened until one is picked.
 */
export const RETIRED_NOTICE_KEY = 'mnemo:tts_retired_engine';

/** The retired engine Settings must speak about, or null. */
export function readRetiredNotice(): string | null {
  try { return localStorage.getItem(RETIRED_NOTICE_KEY); } catch { return null; }
}
/** Clears the notice once a cloning engine is picked. */
export function clearRetiredNotice(): void {
  try { localStorage.removeItem(RETIRED_NOTICE_KEY); } catch { /* ignore */ }
}

/** The stored choices (global, conversation, long read) that name a retired engine. */
export function retiredChoices(): string[] {
  const keys = [LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY, READER_ENGINE_KEY];
  try {
    return keys.filter(k => RETIRED_LOCAL_ENGINES.includes(localStorage.getItem(k) ?? ''));
  } catch { return []; }
}

/**
 * Move every stored choice off a retired engine (doc 31 §13.6).
 *
 * 🚨 Without this, `readLocalEngine` reads the retired id as unavailable and
 * answers 'piper': the person's cloned voice becomes a stock one, the two
 * splits follow it, the mirror tells main so, and the assistant's voice
 * messages change too. Nothing anywhere would have said a word.
 *
 * The first INSTALLED cloning engine that runs on this OS takes the place
 * (Qwen3, then Chatterbox), and inherits the language the retired one spoke
 * when it has no choice of its own: the person keeps their own voice. With
 * none installed, each key is cleared (the global choice speaks Piper the way
 * any unavailable engine does, a split follows read-aloud again) and
 * RETIRED_NOTICE_KEY records the engine, so Settings › Voice says it.
 *
 * Deterministic given `installed` and the stored keys; `installed` is what the
 * caller asked of main, and it must hold MEASURED
 * answers only: an engine whose status is unknown is a reason to try again at
 * the next boot, never a "not installed" (runRetiredEngineMigration).
 */
export function migrateRetiredEngines(
  installed: ReadonlySet<string>,
  platform?: string,
): { from: string; to: string | null; keys: string[] } | null {
  const keys = retiredChoices();
  if (keys.length === 0) return null;
  const to = LOCAL_TTS_ENGINES.find(e => e.available && e.canClone && engineRunsHere(e, platform) && installed.has(e.id))?.id ?? null;
  let from = '';
  try {
    for (const k of keys) {
      from = localStorage.getItem(k) ?? from;
      if (to) localStorage.setItem(k, to);
      else localStorage.removeItem(k);
    }
    if (to) {
      const spoke = localStorage.getItem(`mnemo:tts_local_voice_${from}`);
      const target = LOCAL_TTS_ENGINES.find(e => e.id === to);
      if (spoke && !localStorage.getItem(`mnemo:tts_local_voice_${to}`) && target?.voices.some(v => v.id === spoke)) {
        localStorage.setItem(`mnemo:tts_local_voice_${to}`, spoke);
      }
    } else {
      localStorage.setItem(RETIRED_NOTICE_KEY, from);
    }
  } catch (err) {
    console.warn('[tts] could not move the stored voice choice off a retired engine:', err);
    return null;
  }
  return { from, to, keys };
}

/** Piper's installed voices by language (piperLocal's PIPER_DEFAULT_VOICES). */
const PIPER_VOICE_BY_LANG: Record<string, string> = { fr: 'fr_FR-siwis-medium', es: 'es_ES-sharvard-medium', en: 'en_US-amy-medium' };

/**
 * The voice an engine speaks with before anyone chose one: the app's language
 * when the engine has it, English otherwise. Field 2026-10-21: the default was
 * French for every engine, so an English answer was read by a French voice.
 */
export function defaultLocalVoice(engine: string, lang: string = currentLang()): string {
  const base = lang.slice(0, 2).toLowerCase();
  if (engine === 'piper') return PIPER_VOICE_BY_LANG[base] ?? 'en_US-amy-medium';
  const e = LOCAL_TTS_ENGINES.find(x => x.id === engine);
  if (!e?.voiceIsLanguage) return '';
  if (e.voices.some(v => v.id === base)) return base;
  return e.voices.some(v => v.id === 'en') ? 'en' : (e.voices[0]?.id ?? '');
}

/** localStorage key of the engine read-aloud uses (the global local choice). */
export const LOCAL_ENGINE_KEY = 'mnemo:tts_local_engine';
/** The declared weights floor for an engine id, or null when it declares none. */
export function localTtsWeightsGb(id: string): number | null {
  return LOCAL_TTS_ENGINES.find(e => e.id === id)?.weightsGb ?? null;
}

/** The chosen local engine. 🚨 An id missing from the registry, or marked
 *  unavailable, reads as 'piper' — never an engine nothing can synthesize with. */
export function readLocalEngine(): string {
  try {
    const e = localStorage.getItem(LOCAL_ENGINE_KEY);
    return e && LOCAL_TTS_ENGINES.some(x => x.id === e && x.available) ? e : 'piper';
  } catch { return 'piper'; }
}
/** Stores the choice as given; `readLocalEngine` is what refuses an unknown id. */
export function writeLocalEngine(e: string): void {
  try { localStorage.setItem(LOCAL_ENGINE_KEY, e); } catch { /* ignore */ }
}

/** Playback-rate multiplier for local voices (1 = natural, <1 slower, >1 faster).
 *  Applied to Piper via length_scale. Clamped to a sane range. */
export const LOCAL_SPEED_KEY = 'mnemo:tts_local_speed';
/** The stored speed, or 1 when it is unset, unreadable or outside 0.5–1.5. */
export function readLocalSpeed(): number {
  try {
    const v = Number(localStorage.getItem(LOCAL_SPEED_KEY));
    if (Number.isFinite(v) && v >= 0.5 && v <= 1.5) return v;
  } catch { /* ignore */ }
  return 1;
}
/** Stores the speed as given; the reader is what clamps it. */
export function writeLocalSpeed(v: number): void {
  try { localStorage.setItem(LOCAL_SPEED_KEY, String(v)); } catch { /* ignore */ }
}

/**
 * Global expressivity for the engines that take one (Chatterbox `exaggeration`).
 * 0.5 is the model's own default; the range stops well short of the 2.0 the API
 * accepts, where the voice stops being the user's.
 *
 * 🚨 Baked into the voice conditioning, so a change costs ONE re-preparation of
 * the clone (tens of seconds) on the next sentence — which is why it is a
 * settings knob and not something the sentence analyser drives. Per-sentence
 * modulation rides cfg_weight instead (expressivityForChunk in ttsChunking).
 */
export const LOCAL_EXAGGERATION_KEY = 'mnemo:tts_local_exaggeration';
/** Bounds and default of the expressivity knob (see the key above). */
export const EXAGGERATION_MIN = 0.3;
export const EXAGGERATION_MAX = 0.8;
export const EXAGGERATION_DEFAULT = 0.5;
/** The stored expressivity, or the default when unset or outside the bounds. */
export function readLocalExaggeration(): number {
  try {
    const v = Number(localStorage.getItem(LOCAL_EXAGGERATION_KEY));
    if (Number.isFinite(v) && v >= EXAGGERATION_MIN && v <= EXAGGERATION_MAX) return v;
  } catch { /* ignore */ }
  return EXAGGERATION_DEFAULT;
}
/** Stores the value as given; the reader is what enforces the bounds. */
export function writeLocalExaggeration(v: number): void {
  try { localStorage.setItem(LOCAL_EXAGGERATION_KEY, String(v)); } catch { /* ignore */ }
}

/**
 * The engine the ∞ CONVERSATION speaks with, when it differs from read-aloud.
 *
 * 🚨 The two surfaces have opposite constraints, and one engine cannot satisfy
 * both on modest hardware. Measured 2026-08-19 on an RTX 4050 Laptop: XTTS runs
 * below 1× realtime and its seams are inaudible; Chatterbox measured 1.65× and
 * opens a hole after sentences, because synthesis slower than speech falls behind
 * playback cumulatively and no pre-buffer recovers it — covering the deficit of a
 * 20 s reply would mean 13 s of silence before the first word.
 *
 * A conversation cannot wait; a read-aloud can. So the choice is per surface
 * rather than per app. Both cloning engines speak the SAME recorded sample, so
 * splitting them costs the timbre of one surface, never the clone itself.
 *
 * Empty (the default) means "whatever read-aloud uses" — an explicit value is a
 * deliberate split, and nothing changes for anyone who never makes one.
 *
 * 🚨 A SPLIT KEEPS TWO MODELS RESIDENT, and that is the cost nobody sees coming.
 * Measured 2026-08-19 on the same 6 GB card: one engine alone runs 1.4–1.9×
 * realtime; XTTS and Chatterbox resident together, with the card at 5869/6141
 * MiB, ran 5.8× to 11.6× — one synthesis took 62 s for 11 s of audio. CUDA does
 * not raise on saturation, it just crawls, which reads as "the engine got worse".
 *
 * ⚠️ So this is only worth declaring on a card that can hold both. On 6 GB it is
 * a trap, and the honest configuration there is ONE engine everywhere plus the
 * Unload button. The sidecar now prints free VRAM on start so the state is
 * visible instead of inferred.
 */
export const VOICE_ENGINE_KEY = 'mnemo:tts_voice_engine';
/** The conversation's engine: the declared split when it names an available
 *  engine, otherwise whatever `readLocalEngine` answers. */
export function readVoiceEngine(): string {
  try {
    const e = localStorage.getItem(VOICE_ENGINE_KEY);
    if (e && LOCAL_TTS_ENGINES.some(x => x.id === e && x.available)) return e;
  } catch { /* ignore */ }
  return readLocalEngine();   // no split declared → one engine everywhere
}
/** Declares the conversation split; '' removes it so the conversation
 *  follows read-aloud again. */
export function writeVoiceEngine(e: string): void {
  try {
    // '' clears the split rather than storing a second copy of the global choice:
    // a stored duplicate would silently stop following it.
    if (e) localStorage.setItem(VOICE_ENGINE_KEY, e);
    else localStorage.removeItem(VOICE_ENGINE_KEY);
  } catch { /* ignore */ }
}
/** The raw stored split, for a UI that must show "same as read-aloud". */
export function readVoiceEngineRaw(): string {
  try { return localStorage.getItem(VOICE_ENGINE_KEY) || ''; } catch { return ''; }
}

/**
 * The engine a LONG READ speaks with (MnemoReader), when it differs from
 * read-aloud.
 *
 * The third surface, and the one with the most room: a book is not waited on the
 * way a reply is. Where the conversation needs an engine faster than speech, a
 * reader can spend as long as it likes per sentence — so this is where the engine
 * that sounds best belongs, even when the chat cannot afford it.
 *
 * 🚨 The same VRAM trap as the conversation split, and worth repeating because a
 * reader runs for an hour rather than a turn: two engines resident on a 6 GB card
 * measured 5.8× to 11.6× realtime against 1.4–1.9× for one alone. CUDA does not
 * raise on saturation, it crawls. A split is only honest on a card that holds
 * both — otherwise one engine everywhere plus Unload.
 *
 * Empty (the default) means "whatever read-aloud uses", so nothing changes for
 * anyone who never declares a split.
 */
export const READER_ENGINE_KEY = 'mnemo:tts_reader_engine';
/** The long-read engine: the declared split when it names an available
 *  engine, otherwise whatever `readLocalEngine` answers. */
export function readReaderEngine(): string {
  try {
    const e = localStorage.getItem(READER_ENGINE_KEY);
    if (e && LOCAL_TTS_ENGINES.some(x => x.id === e && x.available)) return e;
  } catch { /* ignore */ }
  return readLocalEngine();   // no split declared → one engine everywhere
}
/** Declares the long-read split; '' removes it so the reader follows
 *  read-aloud again. */
export function writeReaderEngine(e: string): void {
  try {
    // '' clears the split rather than storing a second copy of the global choice:
    // a stored duplicate would silently stop following it.
    if (e) localStorage.setItem(READER_ENGINE_KEY, e);
    else localStorage.removeItem(READER_ENGINE_KEY);
  } catch { /* ignore */ }
}
/** The raw stored split, for a UI that must show "same as read-aloud". */
export function readReaderEngineRaw(): string {
  try { return localStorage.getItem(READER_ENGINE_KEY) || ''; } catch { return ''; }
}

/** Chunk budget for an engine, from the registry. Unknown ids get Piper's. */
export function localChunkChars(engine: string): number {
  return LOCAL_TTS_ENGINES.find(e => e.id === engine)?.chunkChars ?? 600;
}

/** Selected voice for a given local engine (each engine keeps its own choice). */
export function readLocalVoice(engine: string): string {
  try { return localStorage.getItem(`mnemo:tts_local_voice_${engine}`) || defaultLocalVoice(engine); }
  catch { return defaultLocalVoice(engine); }
}
/** Stores the voice for ONE engine; the others keep their own. */
export function writeLocalVoice(engine: string, v: string): void {
  try { localStorage.setItem(`mnemo:tts_local_voice_${engine}`, v); } catch { /* ignore */ }
}
