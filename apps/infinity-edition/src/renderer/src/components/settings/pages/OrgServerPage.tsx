// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrgServerPage — Settings › Organisation server, a page of its own in the rail
 * (doc 271 §5; Tony 2026-11-30: « its own page, not a tab under Vaults »).
 *
 * The content is OrgServerSection, unchanged: connect with the address and the
 * personal token, the account and its spaces, a search and a question.
 */
import { Server } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { settingsCardGrid } from '../settingsLayout';
import OrgServerSection from './OrgServerSection';

export default function OrgServerPage(): JSX.Element {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="org-server-page">
      <SettingsPageHeader icon={<Server size={18} />} title={t('orgServer.title')} />
      <div style={settingsCardGrid}>
        <OrgServerSection />
      </div>
    </div>
  );
}
