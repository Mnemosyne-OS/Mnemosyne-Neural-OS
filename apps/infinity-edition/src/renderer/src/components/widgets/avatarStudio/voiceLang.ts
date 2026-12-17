// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceLang — the avatar's language and its voice kept in step (doc 181 §13.2).
 * A local voice picked by hand reads in its own language and wins over the
 * avatar's, so the two choices move together: choosing a language drops a
 * hand-picked voice of another language, and choosing a voice gives the avatar
 * that voice's language. Values only, no component.
 *
 * @module widgets/avatarStudio/voiceLang
 */
import { LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import type { Avatar, AvatarVoice } from '../../../theme/useAvatars';
import { localVoiceLang } from '../chat/avatarVoice';

const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);

/** What choosing a language changes: the language, and a hand-picked local voice of another language goes. */
export function langChoice(avatar: Avatar, lang: LangCode | null): { lang: LangCode | null; voice?: AvatarVoice } {
  const v = avatar.voice;
  if (!lang || v?.family !== 'local' || !v.localEngine || !v.localVoice) return { lang };
  const own = localVoiceLang(v.localEngine, v.localVoice);
  if (own === null || own === lang) return { lang };
  const voice: AvatarVoice = { ...v };
  delete voice.localVoice;
  return { lang, voice };
}

/** What choosing a voice changes: the voice, and the avatar takes the language of a hand-picked local one. */
export function voiceChoice(voice: AvatarVoice): { voice: AvatarVoice; lang?: LangCode } {
  const own = voice.family === 'local' && voice.localEngine && voice.localVoice ? localVoiceLang(voice.localEngine, voice.localVoice) : null;
  return own && isUiLang(own) ? { voice, lang: own } : { voice };
}
