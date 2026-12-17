// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * madeVoice — what an avatar wears when it takes a voice the studio made
 * (doc 181 §10.3). Its own module: a component file exporting it would break
 * Fast Refresh.
 *
 * @module widgets/avatarStudio/madeVoice
 */
import { LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import type { AvatarVoice } from '../../../theme/useAvatars';
import { LOCAL_TTS_ENGINES, engineRunsHere } from '../chat/localTtsEngines';

const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);

/** Qwen3 with the voice's clone name, in the language it was made in when the app speaks it (§3). */
export function madeVoicePatch(v: Pick<DesignedVoice, 'name' | 'lang'>): { voice: AvatarVoice; lang?: LangCode } {
  return { voice: { family: 'local', localEngine: 'qwen3', clone: v.name }, ...(isUiLang(v.lang) ? { lang: v.lang } : {}) };
}

/**
 * Whether voices can be made and spoken here: the studio designs with Qwen3,
 * which installs on Windows only (doc 31 §13.6). Elsewhere the Voice node
 * offers no studio and the Voices screen says why (§13.3).
 */
export function canDesignVoices(): boolean {
  const qwen3 = LOCAL_TTS_ENGINES.find(e => e.id === 'qwen3');
  return !!qwen3 && engineRunsHere(qwen3);
}
