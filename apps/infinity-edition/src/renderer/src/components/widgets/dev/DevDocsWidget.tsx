// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { useI18n } from '../../../i18n/useI18n';
import DevDocsContent from './DevDocsContent';

export default function DevDocsWidget(props: Omit<WidgetShellProps, 'title' | 'icon' | 'children'>) {
  const { t } = useI18n();
  return (
    <WidgetShell
      {...props}
      icon="▧"
      title={t('devDocs.title')}
      initW={600}
      initH={450}
      minW={400}
      minH={300}
    >
      <div style={{ display: 'flex', width: '100%', height: '100%', background: 'transparent' }}>
        <DevDocsContent />
      </div>
    </WidgetShell>
  );
}
