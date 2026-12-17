// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MadeVoices — the catalogue of the voices made in the studio (doc 181 §10.4),
 * one list for the Voice tab and the forge: one click and the avatar wears a
 * voice, ▶ hears its take again, ★ puts it first, ✎ renames it (its label
 * only: the clone name avatars wear never changes), ✕ asks twice before
 * removing it. Every refusal is said under the list. The list and the actions
 * are useMadeVoices', shared with the Voices view (§13.3).
 *
 * @module widgets/avatarStudio/MadeVoices
 */
import { useState } from 'react';
import { LANGUAGES, useI18n, type LangCode } from '../../../i18n/useI18n';
import { LangFlag } from '../../ui/LangFlag';
import { useMadeVoices } from './useMadeVoices';
import { VoiceRenameField } from './VoiceRenameField';
import { PlayButton, StarButton, TrashButton } from './VoiceActions';

const isUiLang = (v: string): v is LangCode => Object.prototype.hasOwnProperty.call(LANGUAGES, v);

interface MadeVoicesProps {
  /** The clone name the avatar wears now, marked green. */
  worn?: string;
  /** One click on a voice: the avatar wears it. */
  onWear: (v: DesignedVoice) => void;
  /** A voice was removed: whoever wore it goes back to the app's voice. */
  onRemoved: (name: string) => void;
  /** Changes when a voice is kept elsewhere, so the list is read again. */
  version: number;
  /** When given, « ✦ Create a voice » closes the list. */
  onCreate?: () => void;
}

/** The catalogue of made voices; three states (rule 11), favorites first as main lists them. */
export function MadeVoices({ worn, onWear, onRemoved, version, onCreate }: MadeVoicesProps) {
  const { t } = useI18n();
  const made = useMadeVoices({ version, onRemoved });
  const { list } = made;
  const [renaming, setRenaming] = useState<string | null>(null);

  return (
    <div className="as-made-list">
      {list.state === 'loading' && <span role="status" className="as-forge-muted">…</span>}
      {list.state === 'error' && <span role="alert" className="as-forge-error">{t('avatarStudio.forge.listError')}</span>}
      {list.state === 'ready' && list.voices.length === 0 && !onCreate && <span className="as-forge-muted">{t('avatarStudio.forge.noneYet')}</span>}
      <div role="radiogroup" aria-label={t('avatarStudio.forge.made')} className="as-tiles" style={{ gap: 6 }}>
        {list.state === 'ready' && list.voices.map(v => (
          <div key={v.name} className="as-made" data-favorite={v.favorite}>
            {renaming === v.name ? (
              <VoiceRenameField initial={v.label} onDone={label => { setRenaming(null); if (label) made.rename(v.name, label); }} />
            ) : (
              <button className="as-tile as-made-pick" role="radio" aria-checked={worn === v.name} onClick={() => onWear(v)} title={v.instruct}>
                {v.favorite ? '★ ' : ''}{isUiLang(v.lang) && <LangFlag code={v.lang} />} {v.label}
              </button>
            )}
            <PlayButton made={made} v={v} />
            <StarButton made={made} v={v} />
            <button
              type="button" className="as-icon-btn" onClick={() => setRenaming(v.name)}
              aria-label={t('avatarStudio.forge.rename')} title={t('avatarStudio.forge.rename')}
            >
              ✎
            </button>
            <TrashButton made={made} v={v} />
          </div>
        ))}
        {onCreate && <button type="button" className="as-tile as-made-new" onClick={onCreate}>✦ {t('avatarStudio.forge.create')}</button>}
      </div>
      {made.failed && <span role="alert" className="as-forge-error">{t(`avatarStudio.forge.err.${made.failKey}`)}</span>}
    </div>
  );
}
