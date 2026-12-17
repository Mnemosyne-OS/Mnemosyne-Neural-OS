// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceRenameField — a made voice's label being typed (doc 181 §10.4): Enter
 * or leaving the field keeps it, Escape keeps the old one, an empty label
 * changes nothing. Only the label: the clone name avatars wear never changes.
 *
 * @module widgets/avatarStudio/VoiceRenameField
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

interface VoiceRenameFieldProps {
  initial: string;
  /** The new label, or null when nothing is to change. Called once. */
  onDone: (label: string | null) => void;
}

export function VoiceRenameField({ initial, onDone }: VoiceRenameFieldProps) {
  const { t } = useI18n();
  const [label, setLabel] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  // Set once Enter or Escape ended the rename: Chromium fires blur on the input as it leaves, with
  // the handler of the render before, which would save after an Escape and save twice after an Enter.
  const ended = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const end = (keep: boolean) => {
    if (ended.current) return;
    ended.current = true;
    onDone(keep && label.trim() ? label : null);
  };
  return (
    <input
      ref={ref} className="as-made-rename" value={label} maxLength={48}
      aria-label={t('avatarStudio.forge.rename')}
      onChange={e => setLabel(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }}
      onBlur={() => end(true)}
    />
  );
}
