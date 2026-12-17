// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevelopersPage — Settings › Developers, always visible in the rail.
 *
 * Hosts developer-facing tools (starting with Personal interface) separately
 * from the hidden QA/simulation panel (`DeveloperPage`).
 */
import { Suspense } from 'react';
import { Code2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { settingsCardGrid } from '../settingsLayout';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { SettingsLoader } from '../SettingsLoader';

const CustomInterfaceSection = lazyWithRetry(() => import('./CustomInterfaceSection'), { name: 'CustomInterfaceSection' });

export default function DevelopersPage(): JSX.Element {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="developers-page">
      <SettingsPageHeader icon={<Code2 size={18} />} title={t('nav.developers')} />
      <div style={settingsCardGrid}>
        <ErrorBoundary fallbackLabel="CustomInterfaceSection" surface="settings:developers:custom-interface">
          <Suspense fallback={<SettingsLoader />}><CustomInterfaceSection /></Suspense>
        </ErrorBoundary>
      </div>
    </div>
  );
}
