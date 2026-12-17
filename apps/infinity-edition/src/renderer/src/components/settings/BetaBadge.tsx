// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BetaBadge — the one pill that says "this is not finished".
 *
 * It existed once, inline, in the language picker. This is the second place
 * that needs it, and two hand-copied pills drift: the day one changes colour
 * the app says a thing is beta in two different voices.
 *
 * Exports ONLY a component: a module that exports both a component and a value
 * is the pair React Fast Refresh refuses, and every save above it would reload
 * the whole Settings tree (see docs/architecture/59 and the vault-tile lesson).
 *
 * @module settings/BetaBadge
 */
import { useI18n } from '../../i18n/useI18n';

export function BetaBadge({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <span
      style={{
        fontSize: '8px',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        padding: '2px 5px',
        borderRadius: 4,
        // Rule 12: variables, never a hex that ignores the theme.
        color: 'var(--accent-violet, #7c4dff)',
        background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)',
        boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)',
        whiteSpace: 'nowrap',
        verticalAlign: 'middle',
      }}
    >
      {label ?? t('common.beta')}
    </span>
  );
}
