// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PSettings — Réglages › P2P (doc 107).
 *
 * The Synaptic P2P card was born on the Governance page (2026-09-14, night),
 * as "a list of what is allowed to reach what". Field, the next morning:
 * "ya pas le menu". A feature you set up WITH another person needs a door
 * you can name over the phone ("Settings, then P2P"), not a card at the
 * bottom of a page about rules. So: its own page, its own sidebar entry.
 *
 * The page owns the header (icon, title, beta badge, the one-line promise);
 * the section renders in `inPage` mode, without its card header, so the
 * title is not painted twice on one screen.
 */
import { Radio } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { BetaBadge } from '../BetaBadge';
import SynapticP2PSection from './SynapticP2PSection';

export default function P2PSettings(): JSX.Element {
  const { t } = useI18n();
  return (
    <div data-testid="settings-p2p" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SettingsPageHeader
        icon={<Radio size={18} />}
        title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          {t('p2p.title')}<BetaBadge />
        </span>}
        subtitle={t('p2p.hint')}
      />
      <SynapticP2PSection inPage cards />
    </div>
  );
}
