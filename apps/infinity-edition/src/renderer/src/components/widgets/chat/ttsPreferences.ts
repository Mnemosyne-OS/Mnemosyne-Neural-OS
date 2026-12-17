// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chat/ttsPreferences.ts — everything read-aloud remembers between sessions.
 *
 * The localStorage keys, their readers, the pronunciation lexicon, and the event
 * that announces a neural voice falling back to the system one.
 *
 * Every reader is total: a missing or corrupt value returns the default rather
 * than throwing, because these run during render. The one that matters is the
 * volume — it defaults to 50%, not 100%, so the first read-aloud of a session
 * never blasts someone wearing headphones.
 *
 * The lexicon applies to ALL engines. A word the user taught the system to
 * pronounce must not depend on which voice happens to be selected.
 *
 * @module chat/ttsPreferences
 */
/** Persisted read-aloud volume (0..1). Default 50% to avoid blasting the user. */
/**
 * Whether the ∞ CONVERSATION builds a lead before speaking, the way read-aloud
 * does — trading a later first word for fewer holes inside the reply.
 *
 * 🎭 This shipped as 'fast' by default, on my assumption that a conversation is
 * judged on how fast it answers. Tested, the assumption was wrong: read-aloud —
 * which sizes its lead from the MEASURED deficit — was called "vraiment bien",
 * and the question that came back was why the conversation did not do the same.
 * The two surfaces were only ever different because I guessed at a preference
 * instead of asking for it.
 *
 *   'auto'   (default) — B since 15/10 (doc 31 §12.7.5): the first chunk always
 *                        goes out at once; the chunks after it may be held, ONLY
 *                        on an engine measured slower than speech. Piper, XTTS on
 *                        a free card and every cloud voice outrun speech and never
 *                        hold.
 *   'fast'             — never hold. The old default, kept for whoever wants the
 *                        first word as early as possible and will take the holes.
 *   'smooth'           — A, the 20/08 choice: chunk 0 itself may be held, so the
 *                        reply starts later and runs with fewer holes.
 *
 * ⚠️ On an engine slower than speech the deficit ACCUMULATES — measured
 * 2026-08-20, Chatterbox takes 0.73 s plus 1.28x the audio it produces — so
 * nothing removes the holes except starting with audio already in hand.
 *
 *   localStorage.setItem('mnemo:tts_stream_lead', 'fast')   // no wait, holes
 *   localStorage.setItem('mnemo:tts_stream_lead', 'smooth') // A: chunk 0 may wait
 *   localStorage.removeItem('mnemo:tts_stream_lead')        // back to 'auto' (B)
 */
export const TTS_STREAM_LEAD_KEY = 'mnemo:tts_stream_lead';
/** The conversation's lead policy; anything but 'fast' or 'smooth' reads as 'auto'. */
export function readStreamLead(): 'auto' | 'fast' | 'smooth' {
  try {
    const v = localStorage.getItem(TTS_STREAM_LEAD_KEY);
    return v === 'fast' || v === 'smooth' ? v : 'auto';
  } catch { return 'auto'; }
}

/** How replies are cut for synthesis: several sentences per chunk, or one. */
export type TtsChunking = 'packed' | 'sentence';
/** localStorage key of the chunking choice. */
export const TTS_CHUNKING_KEY = 'mnemo:tts_chunking';
/** The chunking choice; only an explicit 'sentence' leaves the 'packed' default. */
export function readChunking(): TtsChunking {
  try {
    return localStorage.getItem(TTS_CHUNKING_KEY) === 'sentence' ? 'sentence' : 'packed';
  } catch { return 'packed'; }
}

/**
 * Ear-session override for the sentence breath, in ms (the base the punctuation
 * scales multiply). Unset — the normal case — the chunker keeps the value that
 * ships, so this changes nothing for anyone who has not asked for it.
 *
 * It exists because the breath constants were calibrated on Piper and XTTS and
 * have never been re-heard on Chatterbox, and because finding the right number
 * by rebuilding between takes is not something anyone does twice. From the
 * renderer console:
 *
 *   localStorage.setItem('mnemo:tts_breath_ms', '90')   // then read a reply aloud
 *   localStorage.removeItem('mnemo:tts_breath_ms')      // back to the shipped value
 *
 * 🚨 Read once per spoken turn, not per chunk: a value that changed mid-read
 * would make the rhythm drift inside one reply, which is exactly the thing being
 * judged. 0 is allowed and means "no added silence at all" — the reading that
 * tells you whether the engine's own tail is doing the work.
 */
export const TTS_BREATH_KEY = 'mnemo:tts_breath_ms';
/** The breath override in ms (0–1000), or undefined when unset or unreadable —
 *  undefined means "keep the shipped value", never "no breath". */
export function readBreathMs(): number | undefined {
  try {
    const raw = localStorage.getItem(TTS_BREATH_KEY);
    // `Number(null)` is 0, and 0 is a LEGAL value here — so the absent case must
    // be caught before coercing, or "unset" would silently mean "no breath".
    if (raw === null || raw.trim() === '') return undefined;
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0 && v <= 1000) return v;
  } catch { /* ignore */ }
  return undefined;
}

/** localStorage key of the read-aloud volume (0..1). */
export const TTS_VOLUME_KEY = 'mnemo:tts_volume';
/** The read-aloud volume. 🚨 Unset, unreadable or out of range reads as 0.5,
 *  never 0 (a silent voice) and never 1 (a blast in headphones). */
export function readTtsVolume(): number {
  try {
    const raw = localStorage.getItem(TTS_VOLUME_KEY);
    // The absent case has to be caught BEFORE coercing: `Number(null)` is 0, and
    // 0 passes finite / >= 0 / <= 1, so the 0.5 below was unreachable for anyone
    // who had never touched the slider. Their replies were spoken at volume zero
    // — the utterance runs, no error, no sound. `Number('')` is 0 too.
    if (raw === null || raw.trim() === '') return 0.5;
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  } catch { /* ignore */ }
  return 0.5;
}

// ── Voice output engine ────────────────────────────────────────────────────────
export type TtsEngine = 'system' | 'elevenlabs' | 'local';
/** localStorage key of the voice family (system / ElevenLabs / local). */
export const TTS_ENGINE_KEY = 'mnemo:tts_engine';
/** ElevenLabs keys. 🪤 `ELEVEN_KEY` is legacy: the API key now lives in
 *  keys.enc main-side, and this one is only read for its one-time migration. */
export const ELEVEN_KEY = 'mnemo:tts_eleven_key';
export const ELEVEN_VOICE_KEY = 'mnemo:tts_eleven_voice';
export const ELEVEN_MODEL_KEY = 'mnemo:tts_eleven_model';

/** ElevenLabs model: 'eleven_multilingual_v2' (quality) | 'eleven_flash_v2_5' (eco + fast). */
export type ElevenModel = 'eleven_multilingual_v2' | 'eleven_flash_v2_5';
/** The ElevenLabs model; only an explicit flash choice leaves the quality default. */
export function readElevenModel(): ElevenModel {
  try { return localStorage.getItem(ELEVEN_MODEL_KEY) === 'eleven_flash_v2_5' ? 'eleven_flash_v2_5' : 'eleven_multilingual_v2'; } catch { return 'eleven_multilingual_v2'; }
}

// ── Pronunciation lexicon (word → spoken form, applied to all engines) ──────────
export const TTS_LEXICON_KEY = 'mnemo:tts_lexicon';
/** The word → spoken-form map; missing or corrupt JSON reads as an empty lexicon. */
export function readLexicon(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(TTS_LEXICON_KEY) || '{}') as Record<string, string>; } catch { return {}; }
}
/** Stores the lexicon and mirrors it to main, which voices the agents'
 *  renders and cannot read localStorage. */
export function writeLexicon(map: Record<string, string>): void {
  try { localStorage.setItem(TTS_LEXICON_KEY, JSON.stringify(map)); } catch { /* ignore */ }
  // main renders the agents' voice-overs and cannot read localStorage.
  mirrorVoicePrefs();
}
/** Replace each lexicon word (whole-word, case-insensitive) with its spoken form. */
export function applyLexicon(text: string): string {
  return applyLexiconMap(text, readLexicon());
}

/** The voice family; anything but 'elevenlabs' or 'local' reads as 'system'. */
export function readTtsEngine(): TtsEngine {
  try {
    const e = localStorage.getItem(TTS_ENGINE_KEY);
    return e === 'elevenlabs' || e === 'local' ? e : 'system';
  } catch { return 'system'; }
}
/**
 * 🚨 These used to be a SECOND implementation, and it read
 * `e === 'xtts' ? e : 'piper'` — every engine outside that pair silently became
 * Piper. Settings resolved the choice through the registry and showed
 * "Chatterbox ● active"; read-aloud resolved it here and spoke Piper. Two
 * screens, both honest, permanently contradicting each other, for hours.
 *
 * The registry is the one source of truth. Re-exported rather than reimplemented
 * so a new engine can never be known to one half of the app and not the other.
 */
export { readLocalEngine, readLocalVoice } from './localTtsEngines';
import {
  readLocalEngine as readLocalEngineForMirror, readLocalVoice as readLocalVoiceForMirror, readLocalSpeed,
  LOCAL_TTS_ENGINES, retiredChoices, migrateRetiredEngines,
} from './localTtsEngines';
import { currentLang } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { applyLexiconMap } from '../../../../../shared/models/voiceLexicon';

/** The prefs this window last mirrored with success (JSON), or null. */
let lastMirrored: string | null = null;

/** Tests only: forget the last write, as a fresh window would. */
export function resetVoicePrefsMirrorForTests(): void { lastMirrored = null; }

/** The keys whose presence means a voice was chosen in this store. */
const VOICE_CHOICE_KEYS = [
  TTS_ENGINE_KEY, ELEVEN_VOICE_KEY, ELEVEN_MODEL_KEY, TTS_LEXICON_KEY,
  'mnemo:tts_local_engine', 'mnemo:tts_local_speed', 'mnemo:chat_companion_voice',
];
const LOCAL_VOICE_PREFIX = 'mnemo:tts_local_voice_';

/**
 * Whether this window's store holds any voice choice. An unreadable store
 * counts as holding none, so it sends nothing.
 */
function hasStoredVoicePrefs(): boolean {
  try {
    if (VOICE_CHOICE_KEYS.some((key) => localStorage.getItem(key) !== null)) return true;
    for (let i = 0; i < localStorage.length; i++) {
      if (localStorage.key(i)?.startsWith(LOCAL_VOICE_PREFIX)) return true;
    }
    return false;
  } catch (err) {
    console.warn('[tts] could not read the store, voice prefs not mirrored:', err);
    return false;
  }
}

/**
 * The mirror for boot and chat mount: sent only when this store holds a voice
 * choice. An empty store (a personal interface on another origin, a store
 * Chromium recreated) would otherwise replace main's copy of the person's
 * voice with the defaults (open interface prep, lot 6). A change in
 * Settings › Voice still mirrors through `mirrorVoicePrefs`.
 */
export function mirrorStoredVoicePrefs(): void {
  if (!hasStoredVoicePrefs()) return;
  mirrorVoicePrefs();
}

/**
 * Mirror the chosen voice to main (`voice-prefs.json`, doc 123, 2026-09-23),
 * so the assistant that answers on a messaging channel speaks in it. Called
 * on every change in Settings › Voice, and through `mirrorStoredVoicePrefs` at
 * boot and on each chat mount — main cannot read localStorage, and its own
 * default is "whatever engine is warm". Fire-and-forget: a failed mirror is
 * logged, never shown.
 *
 * Sent only when the prefs CHANGED since this window's last successful write:
 * every chat mount called it (170 identical writes on 2026-09-30). A failed
 * write forgets what was sent, so the next call tries again.
 */
export function mirrorVoicePrefs(): void {
  // 🚨 A stored choice of a retired engine (XTTS, doc 31 §13.6) reads as Piper
  // here until the boot migration moves it. Mirrored now, main and the
  // assistant's voice messages would speak Piper for the whole session if the
  // migration has to wait. Main keeps its last prefs until the move is made.
  if (retiredChoices().length > 0) return;
  try {
    const localEngine = readLocalEngineForMirror();
    const prefs = {
      family: readTtsEngine(),
      localEngine,
      localVoice: readLocalVoiceForMirror(localEngine),
      companionVoice: localStorage.getItem('mnemo:chat_companion_voice') !== '0',
      language: currentLang(),
      speed: readLocalSpeed(),
      lexicon: readLexicon(),
      // The ElevenLabs voice and model, so the assistant can answer in them too
      // (2026-09-24). The id only: the key stays in keys.enc, main-side.
      ...(readElevenVoice() ? { elevenVoiceId: readElevenVoice() } : {}),
      elevenModel: readElevenModel(),
    };
    const api = window.mnemo?.voicePrefs;
    if (!api) return; // an older preload: nothing to mirror into
    const key = JSON.stringify(prefs);
    if (key === lastMirrored) return;
    lastMirrored = key;
    void api.set(prefs).then((r) => {
      if (!r?.success) { if (lastMirrored === key) lastMirrored = null; console.warn('[tts] voice prefs not mirrored:', r?.error); }
    }).catch((err: unknown) => { if (lastMirrored === key) lastMirrored = null; console.warn('[tts] voice prefs mirror failed:', err); });
  } catch (err) {
    console.warn('[tts] voice prefs mirror failed:', err);
  }
}
/**
 * Move the stored voice choice off a retired engine, once, at boot (doc 31
 * §13.6). Costs nothing for everyone who never chose one: no key names a
 * retired engine, so no question is asked of main.
 *
 * 🚨 Only MEASURED answers count. A status call that fails at boot (main not
 * up yet) is an unknown, and an unknown must not become "nothing installed":
 * that would clear the choice of someone whose Qwen3 is right there. The
 * migration answers 'waiting' and the caller tries again (App.tsx); until it
 * runs, mirrorVoicePrefs tells main nothing.
 *
 * When no cloning engine is installed and the person speaks with the local
 * family, the toast says so once: Piper reads in their place, and Settings ›
 * Voice installs the engines that clone the recorded voice.
 */
export async function runRetiredEngineMigration(): Promise<'none' | 'moved' | 'waiting'> {
  if (retiredChoices().length === 0) return 'none';
  const installed = new Set<string>();
  for (const e of LOCAL_TTS_ENGINES.filter(x => x.available && x.canClone)) {
    try {
      const r = await withIpcTimeout(window.mnemo.tts.localStatus(e.id), 'tts.localStatus');
      if (!r?.data) { console.warn(`[tts] ${e.id} status unknown at boot — the retired engine migration waits`); return 'waiting'; }
      if (r.data.ready) installed.add(e.id);
    } catch (err) {
      console.warn(`[tts] ${e.id} status unavailable at boot — the retired engine migration waits`, err);
      return 'waiting';
    }
  }
  const moved = migrateRetiredEngines(installed);
  if (!moved) return 'none';
  const line = `[tts] retired engine ${moved.from} → ${moved.to ?? 'no cloning engine installed'} (${moved.keys.join(', ')})`;
  try { window.mnemo.logs?.note(line); } catch { console.info(line); }
  mirrorVoicePrefs();
  if (!moved.to && readTtsEngine() === 'local') emitTtsFallback(moved.from, `ENGINE_RETIRED:${moved.from}`);
  return 'moved';
}

/** The legacy localStorage copy of the ElevenLabs key, for its migration only; '' when absent. */
export function readElevenKey(): string { try { return localStorage.getItem(ELEVEN_KEY) ?? ''; } catch { return ''; } }
/** The chosen ElevenLabs voice id; '' when none was picked. */
export function readElevenVoice(): string { try { return localStorage.getItem(ELEVEN_VOICE_KEY) ?? ''; } catch { return ''; } }
/**
 * B5: the key lives in keys.enc, main-side — the renderer only knows a VOICE
 * was chosen. `readElevenKey` survives for the one-time migration of the copy
 * this used to keep in localStorage; a call without a key lets main resolve it.
 */
export function elevenReady(): boolean { return !!readElevenVoice(); }

/**
 * Fired when a neural TTS engine (local Piper/XTTS or ElevenLabs) fails and
 * read-aloud falls back to the system voice. App renders a toast on this event
 * so the fallback is NEVER silent — the user finally sees WHY the neural voice
 * didn't play (license, RAM, a Piper/XTTS error…). `detail.reason` is the raw
 * main-process error; the toast maps it to a friendly, translated message.
 */
export const TTS_FALLBACK_EVENT = 'mnemo:tts-fallback';

/**
 * Where a Piper voice that cannot be spoken stands, read from a fallback
 * reason; null for every other reason. Main fetches again a voice whose file
 * its engine cannot read, and answers one of three codes meanwhile:
 * - `VOICE_UPDATING:<percent>`        the files are coming down now;
 * - `VOICE_UPDATE_WAITING`            the last attempt failed, the next is in a minute;
 * - `VOICE_FORMAT_UNSUPPORTED:<id>`   there is no file of that voice the engine reads.
 * The first two are a wait, not a fault, and the card says so. Searched
 * anywhere in the reason: one caller wraps the error.
 */
export type TtsVoiceWait = { kind: 'updating'; pct: number } | { kind: 'waiting' } | { kind: 'unsupported' };
export function ttsVoiceWait(reason: string): TtsVoiceWait | null {
  const m = /VOICE_UPDATING:(\d{1,3})\b/.exec(reason);
  // Never 100: a voice still refused is not finished.
  if (m) return { kind: 'updating', pct: Math.max(0, Math.min(99, Number(m[1]))) };
  if (reason.includes('VOICE_UPDATE_WAITING')) return { kind: 'waiting' };
  if (reason.includes('VOICE_FORMAT_UNSUPPORTED')) return { kind: 'unsupported' };
  return null;
}

/** What the fallback card shows for a reason: which title, whether the
 *  « system voice » line, and the worded reason (null = show the raw reason). */
export interface TtsFallbackCard { titleKey: string; showToSystem: boolean; reasonKey: string | null; pct: number | null; calm: boolean }
export function ttsFallbackCard(reason: string): TtsFallbackCard | null {
  const wait = ttsVoiceWait(reason);
  if (!wait) return null;
  if (wait.kind === 'updating') return { titleKey: 'tts.fallback.updatingTitle', showToSystem: false, reasonKey: 'tts.fallback.updating', pct: wait.pct, calm: true };
  if (wait.kind === 'waiting') return { titleKey: 'tts.fallback.updatingTitle', showToSystem: false, reasonKey: 'tts.fallback.updateWaiting', pct: null, calm: true };
  return { titleKey: 'tts.fallback.title', showToSystem: true, reasonKey: 'tts.fallback.formatUnsupported', pct: null, calm: false };
}
/** Announces a fallback to the system voice. Without a window (tests) it
 *  sends nothing; the caller's console.warn is the record. */
export function emitTtsFallback(engine: string, reason: string): void {
  try {
    window.dispatchEvent(new CustomEvent(TTS_FALLBACK_EVENT, { detail: { engine, reason } }));
  } catch { /* no window (tests) — the console.warn already recorded it */ }
}
