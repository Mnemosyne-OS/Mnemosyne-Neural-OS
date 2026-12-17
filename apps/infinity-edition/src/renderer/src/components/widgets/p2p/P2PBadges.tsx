// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PBadges — « BÊTA » on the window, « EXPÉRIMENTAL » on the two halves that
 * write into other people's memory (doc 107; Tony, 2026-09-15: « rajoute bien
 * le badge beta sur le widget, et le partage coffre et multi share mets
 * EXPERIMENTAL »).
 *
 * Two words, two levels. The window as a whole is BETA: it works, it is
 * watched, its shape may still move. Giving a vault (lot 1) and the
 * replicated vault (lot 7) are EXPERIMENTAL: they were built and proven by
 * tests, not yet by two real installs face to face (§8 of the doc says so),
 * and a word on the screen is how that reserve reaches the person about to
 * press the button. The hint under the chip says what the word means; the
 * chip itself stays a word, not a paragraph.
 *
 * Tokens only (doc 59): the warning text colour for EXPERIMENTAL, the accent
 * for BETA — a caution colour on « bêta » would teach the eye the wrong thing.
 */
import type { CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';

const chip: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', padding: '0 6px', borderRadius: 9, border: '1px solid currentColor',
  fontSize: 9, fontWeight: 700, letterSpacing: '0.12em', lineHeight: '14px', whiteSpace: 'nowrap', cursor: 'default',
  fontFamily: 'var(--font-mono, ui-monospace, monospace)',
};

export function BetaBadge(): JSX.Element {
  const { t } = useI18n();
  return (
    <span data-testid="p2p-badge-beta" style={{ ...chip, color: 'var(--accent, #a78bfa)' }} title={t('p2p.badge.betaHint')}>
      {t('p2p.badge.beta')}
    </span>
  );
}

export function ExperimentalBadge(): JSX.Element {
  const { t } = useI18n();
  return (
    <span data-testid="p2p-badge-experimental" style={{ ...chip, color: 'var(--accent-warning-text, #f59e0b)' }} title={t('p2p.badge.experimentalHint')}>
      {t('p2p.badge.experimental')}
    </span>
  );
}
