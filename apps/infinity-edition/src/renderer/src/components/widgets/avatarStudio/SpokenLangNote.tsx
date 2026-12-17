// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpokenLangNote — said in amber when an avatar's local voice reads in another
 * language than the one chosen (doc 181 §13.2). The voice that speaks is
 * computed by the speaking path's own rule (spokenLocalLang), so the note says
 * what she will say. It shows for a voice picked before the two choices moved
 * together, and for an engine with no voice in that language (Piper falls back
 * to English for German). Nothing when they agree.
 *
 * @module widgets/avatarStudio/SpokenLangNote
 */
import { LANGUAGES, useI18n, type LangCode } from '../../../i18n/useI18n';
import type { Avatar } from '../../../theme/useAvatars';
import { spokenLocalLang } from '../chat/avatarVoice';

const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);

export function SpokenLangNote({ avatar }: { avatar: Avatar }) {
  const { t } = useI18n();
  const spoken = spokenLocalLang(avatar);
  if (!avatar.lang || !spoken || spoken === avatar.lang) return null;
  return (
    <span role="note" className="as-spoken-note">
      {t('avatarStudio.spokenIn', { lang: isUiLang(spoken) ? LANGUAGES[spoken].label : spoken })}
    </span>
  );
}
