// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuietIndicator — the discreet line that says « do not disturb » is on, and
 * until when (doc 154 lot 4).
 *
 * Portalled to document.body: the world plane is transformed, and a fixed
 * child of a transformed ancestor would pan and zoom with it (doc 96 §7). Not
 * a button: it says a state; the tooltip says what is silenced and what is
 * not.
 */
import { createPortal } from 'react-dom';
import { BellOff } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { QuietWindow } from './quietModel';

/** The end of the quiet as said on the line: the hour, and the day too when it is not today. */
function untilLabel(until: number, now: number, lang: string): string {
  const end = new Date(until);
  const time = end.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  return end.toDateString() === new Date(now).toDateString()
    ? time
    : `${end.toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * « Ne pas déranger · jusqu'à 11:30 » (« … jusqu'à mar. 15 oct. 01:00 » when
 * the end is not today). The tooltip names the appointment and says what
 * goes quiet and what stays.
 *
 * @param quiet The window in force, from useQuietMode.
 */
export default function QuietIndicator({ quiet }: { quiet: QuietWindow }) {
  const { t, lang } = useI18n();
  if (typeof document === 'undefined') return null;
  const time = untilLabel(quiet.until, Date.now(), lang);
  return createPortal(
    <div
      data-testid="quiet-indicator"
      role="status"
      title={t('quiet.hint', { title: quiet.title })}
      style={{
        position: 'fixed', top: 48, left: '50%', transform: 'translateX(-50%)', zIndex: 9140,
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: '3px 10px', borderRadius: 999, fontSize: 11,
        background: 'var(--bg-surface)', color: 'var(--text-secondary)',
        border: '1px solid var(--border-subtle)', opacity: 0.9, userSelect: 'none',
      }}
    >
      <BellOff size={11} />
      {t('quiet.indicator', { time })}
    </div>,
    document.body,
  );
}
