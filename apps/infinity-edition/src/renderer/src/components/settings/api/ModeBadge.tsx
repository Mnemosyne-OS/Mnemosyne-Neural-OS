// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/** ModeBadge — displays the active model mode (cloud / local / hybrid). */
import type { ModelMode } from '../../../types/model';
import { useI18n } from '../../../i18n/useI18n';
import { GlyphBolt, GlyphChip, GlyphCloud } from '../../ui/Glyphs';

export function ModeBadge({ mode }: { mode: ModelMode }) {
  const { t } = useI18n();
  const cfg = {
    cloud:  { icon: <GlyphCloud size={11} />, label: t('api.modes.cloud'),  bg: 'var(--accent-info-bg)',     border: 'var(--accent-info-border)',     color: 'var(--accent-info-text)' },
    local:  { icon: <GlyphChip size={11} />,  label: t('api.modes.local'),  bg: 'var(--accent-success-bg)',  border: 'var(--accent-success-border)',  color: 'var(--accent-success-text)' },
    hybrid: { icon: <GlyphBolt size={11} />,  label: t('api.modes.hybrid'), bg: 'var(--accent-warning-bg)',  border: 'var(--accent-warning-border)',  color: 'var(--accent-warning-text)' },
  }[mode];

  return (
    <span style={{
      padding: '4px 10px', borderRadius: '20px', fontSize: '12px',
      background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color,
      display: 'inline-flex', alignItems: 'center', gap: '6px',
    }}>
      {cfg.icon}
      {cfg.label}
    </span>
  );
}
