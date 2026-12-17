// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceActions — the three buttons a made voice carries (doc 181 §13.6):
 * ▶ hear its take, ★ put it first, the red bin to remove it after a second
 * press. The same buttons on the Voices screen's tiles, in its selection and
 * in the Voice node's list, all driven by one useMadeVoices.
 *
 * @module widgets/avatarStudio/VoiceActions
 */
import { useI18n } from '../../../i18n/useI18n';
import { GlyphTrash } from '../../ui/Glyphs';
import type { MadeVoices } from './useMadeVoices';

interface VoiceActionProps {
  made: MadeVoices;
  v: DesignedVoice;
  className?: string;
}

/** ▶ plays the voice's take, ❚❚ stops it. */
export function PlayButton({ made, v, className = '' }: VoiceActionProps) {
  const { t } = useI18n();
  const label = t(made.playing === v.name ? 'avatarStudio.forge.stop' : 'avatarStudio.forge.play');
  return (
    <button type="button" className={`as-icon-btn ${className}`.trim()} onClick={() => made.hear(v.name)} aria-label={label} title={label}>
      {made.playing === v.name ? '❚❚' : '▶'}
    </button>
  );
}

/** ☆ puts the voice first, ★ takes it back. */
export function StarButton({ made, v, className = '' }: VoiceActionProps) {
  const { t } = useI18n();
  const label = t(v.favorite ? 'avatarStudio.forge.unfavorite' : 'avatarStudio.forge.favorite');
  return (
    <button
      type="button" className={`as-icon-btn${v.favorite ? ' as-made-star' : ''} ${className}`.trim()} aria-pressed={v.favorite}
      onClick={() => made.favorite(v)} aria-label={label} title={label}
    >
      {v.favorite ? '★' : '☆'}
    </button>
  );
}

/** The red bin: a first press asks (filled red), a second removes, leaving it takes the question back. */
export function TrashButton({ made, v, className = '' }: VoiceActionProps) {
  const { t } = useI18n();
  const asking = made.confirm === v.name;
  const label = t(asking ? 'avatarStudio.forge.removeConfirm' : 'avatarStudio.forge.remove');
  return (
    <button
      type="button" className={`as-icon-btn as-trash ${className}`.trim()} data-confirm={asking}
      onClick={() => made.remove(v.name)} onBlur={() => made.cancelRemove(v.name)} aria-label={label} title={label}
    >
      <GlyphTrash size={13} />
    </button>
  );
}
