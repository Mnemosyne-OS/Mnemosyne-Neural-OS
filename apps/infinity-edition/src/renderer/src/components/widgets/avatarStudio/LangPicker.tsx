// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LangPicker — the language an avatar's voice reads in (doc 181 §3, §13.2):
 * the app's own, or one of the seven, by its flag. The Voice node shows the
 * flag and the name; the catalogue's selection (`compact`) the flag alone, the
 * name in its label.
 *
 * @module widgets/avatarStudio/LangPicker
 */
import { LANGUAGES, useI18n, type LangCode } from '../../../i18n/useI18n';
import { LangFlag } from '../../ui/LangFlag';
import { GlyphGlobe } from '../../ui/Glyphs';

interface LangPickerProps {
  value: LangCode | null;
  onPick: (lang: LangCode | null) => void;
  /** Flags only. */
  compact?: boolean;
}

export function LangPicker({ value, onPick, compact = false }: LangPickerProps) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t('avatarStudio.lang')} className={compact ? 'as-lang-chips' : 'as-tiles'} style={compact ? undefined : { gap: 6 }}>
      <button
        className="as-tile" role="radio" aria-checked={value === null} onClick={() => onPick(null)}
        title={t('avatarStudio.appLang')} aria-label={compact ? t('avatarStudio.appLang') : undefined}
        style={{ flexDirection: 'row', gap: 6 }}
      >
        {compact ? <GlyphGlobe size={14} /> : t('avatarStudio.appLang')}
      </button>
      {(Object.keys(LANGUAGES) as LangCode[]).map(code => (
        <button
          key={code} className="as-tile" role="radio" aria-checked={value === code} onClick={() => onPick(code)}
          title={LANGUAGES[code].label} aria-label={compact ? LANGUAGES[code].label : undefined}
          style={{ flexDirection: 'row', gap: 6 }}
        >
          <LangFlag code={code} size={compact ? 22 : 18} />
          {!compact && LANGUAGES[code].label}
        </button>
      ))}
    </div>
  );
}
