// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PersonalityPanel — the avatar's personality (doc 181 §13.7): the chat's
 * cognitive lens, one of the sixteen MBTI archetypes or none. It shapes how
 * the avatar sounds when it answers on its desktops; memory retrieval never
 * moves with it (mbtiLens). The chat's quick rail sets the same lens on the
 * avatar the shown desktop wears.
 *
 * The four rows are the four temperaments, in the chat picker's order. Under
 * them, how the lens picked sounds, in the chat's own words.
 *
 * @module widgets/avatarStudio/PersonalityPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { MBTI_TYPES, type MbtiLens } from '../chat/mbtiLens';

interface PersonalityPanelProps {
  value: MbtiLens;
  onPick: (lens: MbtiLens) => void;
}

export function PersonalityPanel({ value, onPick }: PersonalityPanelProps) {
  const { t } = useI18n();
  return (
    <div className="as-stack">
      <span className="as-label">{t('chat.lensTitle')}</span>
      <div role="radiogroup" aria-label={t('chat.lensTitle')} className="as-lens-grid">
        <button className="as-tile as-lens-off" role="radio" aria-checked={value === 'off'} onClick={() => onPick('off')} title={t('chat.lensOffTip')}>
          {t('chat.lensOff')}
        </button>
        {MBTI_TYPES.map(type => (
          <button key={type} className="as-tile" role="radio" aria-checked={value === type} onClick={() => onPick(type)} title={t(`chat.lensTone.${type}`)}>
            {type}
          </button>
        ))}
      </div>
      <p className="as-lens-tone" aria-live="polite">{value === 'off' ? t('chat.lensOffTip') : t(`chat.lensTone.${value}`)}</p>
    </div>
  );
}
