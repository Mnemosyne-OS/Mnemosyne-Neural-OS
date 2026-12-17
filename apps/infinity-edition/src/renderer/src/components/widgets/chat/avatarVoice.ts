// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * avatarVoice — the voice the app speaks in now (doc 181 §3): the voice of the
 * avatar the shown desktop wears when it has one, the app's own otherwise
 * (Settings › Voice). Read at the moment of speaking, by the read-aloud and the
 * streamed reply; Settings › Voice keeps showing and writing the app's own.
 *
 * The avatar's language is its voice's: which voice an engine picks when none
 * was chosen, and the language a system voice reads in.
 *
 * @module widgets/chat/avatarVoice
 */
import { avatarForDesktop, readAvatarBook, type Avatar } from '../../../theme/useAvatars';
import { getActiveDesktop } from '../../../lib/activeDesktop';
import { LOCAL_TTS_ENGINES, defaultLocalVoice, readLocalVoice } from './localTtsEngines';
import { readElevenVoice, readTtsEngine, type TtsEngine } from './ttsPreferences';
import { legacyChatLens, lensOf, type MbtiLens } from './mbtiLens';

/** An avatar heard in the Studio, for the length of one call to speak (withAvatarVoice). */
let audition: Avatar | null = null;

/**
 * Runs `speak` in an avatar's voice: the Studio lets one hear an avatar that no
 * desktop shows. The speaking path reads the voice synchronously when a speech
 * starts (its synthesizers snapshot engine and voice), so the bracket holds.
 */
export function withAvatarVoice<T>(avatar: Avatar, speak: () => T): T {
  audition = avatar;
  try { return speak(); } finally { audition = null; }
}

/** The avatar speaking now: one heard in the Studio, the shown desktop's, or the default one. */
function speaker(): Avatar | null {
  if (audition) return audition;
  try {
    return avatarForDesktop(readAvatarBook(), getActiveDesktop()?.id ?? null);
  } catch (err) {
    console.warn('[avatarVoice] the avatar could not be read, the app voice speaks:', err);
    return null;
  }
}

/** The voice family: the avatar's, or the app's. */
export function speakingFamily(): TtsEngine {
  return speaker()?.voice?.family ?? readTtsEngine();
}

/** The local engine: the avatar's when it is one the app can run, else `fallback` (the surface's own). */
export function speakingLocalEngine(fallback: string): string {
  const own = speaker()?.voice?.localEngine;
  return own && LOCAL_TTS_ENGINES.some(e => e.id === own && e.available) ? own : fallback;
}

/** An avatar's voice on a local engine: its own for that engine, one in its language, or the app's choice. */
function localVoiceFor(a: Avatar | null, engine: string): string {
  if (a?.voice?.family === 'local' && a.voice.localEngine === engine && a.voice.localVoice) return a.voice.localVoice;
  if (a?.lang) return defaultLocalVoice(engine, a.lang) || readLocalVoice(engine);
  return readLocalVoice(engine);
}

/**
 * The voice of a local engine: the avatar's for its engine, one in its language,
 * or the app's choice. When the text is in another language than that voice
 * reads (`textLang`), the engine's voice for the text's language wins: field
 * 2026-12-09, app in Spanish, Spanish answers read aloud by a French voice in
 * front of 32 people. A cloned timbre is kept: on Qwen3 the clone is a separate
 * argument, the voice only names the language it speaks.
 */
export function speakingLocalVoice(engine: string, textLang?: string): string {
  const chosen = localVoiceFor(speaker(), engine);
  const want = textLang?.slice(0, 2).toLowerCase();
  if (!want || localVoiceLang(engine, chosen) === want) return chosen;
  const alt = defaultLocalVoice(engine, want);
  return localVoiceLang(engine, alt) === want ? alt : chosen;
}

/**
 * The language a local voice reads in (doc 181 §13.2): the voice itself on an
 * engine whose voices are languages, the prefix of its id for Piper
 * (`fr_FR-siwis-medium`), null when the engine says nothing of it.
 */
export function localVoiceLang(engine: string, voiceId: string): string | null {
  if (!voiceId) return null;
  if (LOCAL_TTS_ENGINES.find(e => e.id === engine)?.voiceIsLanguage) return voiceId.slice(0, 2).toLowerCase();
  if (engine === 'piper') return /^([a-z]{2})_/i.exec(voiceId)?.[1]?.toLowerCase() ?? null;
  return null;
}

/**
 * The language an avatar's local voice reads in, by the precedence of the voice
 * that speaks (localVoiceFor): what the Studio shows is what she says. Null when
 * the avatar wears no local voice.
 */
export function spokenLocalLang(avatar: Avatar): string | null {
  const v = avatar.voice;
  if (v?.family !== 'local' || !v.localEngine) return null;
  return localVoiceLang(v.localEngine, localVoiceFor(avatar, v.localEngine));
}

/**
 * The named voice of the library the avatar wears on `engine` (doc 181 §10),
 * or undefined for the recorded sample. Qwen3 is the engine that speaks one;
 * any other engine gets nothing, so a stale name never reaches it.
 */
export function speakingClone(engine: string): string | undefined {
  const v = speaker()?.voice;
  return engine === 'qwen3' && v?.family === 'local' && v.localEngine === engine && v.clone ? v.clone : undefined;
}

/** The ElevenLabs voice: the avatar's, or the app's. */
export function speakingElevenVoice(): string {
  return speaker()?.voice?.elevenVoiceId ?? readElevenVoice();
}

/** Who speaks now and with which personality: the orb's turn reads it and writes it in the journal. */
export interface SpeakingLens {
  lens: MbtiLens;
  /** The avatar it belongs to; null when the book could not be read. */
  avatarId: string | null;
  /** The desktop the board shows; null before it said (the pinned orb window never hears it). */
  desktopId: string | null;
}

/**
 * The personality of the avatar speaking now (doc 181 §13.9): its lens, the
 * chat's of before when it chose none. Read from the same avatar as the voice,
 * so the orb never speaks in one avatar's voice with another's lens.
 */
export function speakingLens(): SpeakingLens {
  const a = speaker();
  return { lens: a ? lensOf(a) : legacyChatLens(), avatarId: a?.id ?? null, desktopId: getActiveDesktop()?.id ?? null };
}

/** The language to read in: the one the caller gave, else the avatar's, else none (the engine's default). */
export function speakingLang(given?: string): string | undefined {
  return given ?? speaker()?.lang ?? undefined;
}
