// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceSharedValues — the VALUES the Voice settings sections share:
 *   ✦ sectionLabel — the section caption style
 *   ✦ voiceTestText — a full test sentence in the right language
 *
 * Split from voiceShared.tsx (which keeps the `Toggle` component) because a
 * component file that also exports values is a Fast Refresh boundary: every
 * save in a Voice section reloaded the whole Settings tree
 * ([[fast-refresh-mixed-exports]], sweep G16).
 *
 * @module settings/pages/voice/voiceSharedValues
 */
import type { CSSProperties } from 'react';

/**
 * 2026-11-14 (voix-texte-10px): the section captions were 10 px grey capitals,
 * the smallest titles of Settings. They take the vault page's title values
 * (930da2dad): 13 px, weight 600, normal case, primary text. Harness reads
 * this same value, so its captions follow.
 */
export const sectionLabel: CSSProperties = {
  fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px',
};

/**
 * The tabs of Settings › Voice (2026-10-22, Tony: « c'est le bazar, trop de
 * bruit »). Listening (what comes in), Reading (what goes out), Orb (how the
 * assistant looks and behaves), and My voice (the enrolled voice the recorder
 * and the orb recognise, 2026-10-23: it was buried in the recorder and under
 * Reading). The first is the default.
 */
export const VOICE_TABS = ['listen', 'speak', 'orb', 'voiceprint'] as const;
export type VoiceTab = (typeof VOICE_TABS)[number];

/** The tab last opened, a per-viewer convenience: lost storage opens the first. */
export const VOICE_TAB_KEY = 'mnemo:voice_settings_tab';

export function readVoiceTab(): VoiceTab {
  try {
    const v = localStorage.getItem(VOICE_TAB_KEY);
    return (VOICE_TABS as readonly string[]).includes(v ?? '') ? (v as VoiceTab) : 'listen';
  } catch (err) {
    console.warn('[voice settings] could not read the last tab:', err);
    return 'listen';
  }
}

export function writeVoiceTab(tab: VoiceTab): void {
  try { localStorage.setItem(VOICE_TAB_KEY, tab); }
  catch (err) { console.warn('[voice settings] could not remember the tab:', err); }
}

// A full test sentence per language — so a voice test actually exercises the voice
// in the right language (Spanish voice → Spanish, etc.), not just "Bonjour !".
//
// 🚨 One entry per language ANY engine card offers. With only fr/es/en here, the
// four other Chatterbox voices fell through to the English sentence while the
// engine was told `language_id: 'de'` — a German voice test that says English
// words. The test then proves nothing about the language it names, which is
// worse than not offering it: it looks like it works.
const VOICE_TEST_SENTENCES: Record<string, string> = {
  fr: 'Bonjour, je suis ton assistant vocal Mnemosyne. Voici à quoi ressemble ma voix dans cette langue.',
  es: 'Hola, soy tu asistente de voz Mnemosyne. Así es como suena mi voz en este idioma.',
  en: 'Hello, I am your Mnemosyne voice assistant. This is what my voice sounds like in this language.',
  de: 'Hallo, ich bin dein Mnemosyne-Sprachassistent. So klingt meine Stimme in dieser Sprache.',
  pt: 'Olá, sou o teu assistente de voz Mnemosyne. É assim que soa a minha voz nesta língua.',
  ru: 'Здравствуйте, я ваш голосовой помощник Mnemosyne. Вот как звучит мой голос на этом языке.',
  zh: '你好，我是你的 Mnemosyne 语音助手。这就是我的声音在这门语言里的样子。',
  ja: 'こんにちは、私はあなたの Mnemosyne 音声アシスタントです。この言語では私の声はこう聞こえます。',
};

export const voiceTestText = (langCode?: string): string =>
  VOICE_TEST_SENTENCES[(langCode || 'en').slice(0, 2)] ?? VOICE_TEST_SENTENCES.en ?? 'Hello.';
