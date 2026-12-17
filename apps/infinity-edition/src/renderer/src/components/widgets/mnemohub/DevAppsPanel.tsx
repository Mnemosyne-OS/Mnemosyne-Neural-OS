// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevAppsPanel — the "My dev apps" segment of the creator flow.
 *
 * The creator's private workbench: linked local cartridges (sideload +
 * update dry-run) and a small kanban of notes/tasks per app. Everything
 * here is local tooling — nothing is published or sent anywhere.
 *
 * @module widgets/mnemohub/DevAppsPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { OrphanMaintenanceSection } from './OrphanMaintenanceSection';
import { DevBoard } from './DevBoard';

export function DevAppsPanel() {
  const { t } = useI18n();

  return (
    <div style={{ marginTop: '4px' }}>
      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)' }}>
        🧪 {t('hub.devapps.toolsTitle')}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', margin: '4px 0 6px' }}>
        {t('hub.devapps.subtitle')}
      </div>

      <OrphanMaintenanceSection />
      <DevBoard />
    </div>
  );
}
