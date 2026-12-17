// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { useFarView } from '../../../hooks/useFarView';
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { useI18n } from '../../../i18n/useI18n';
import DevLogsContent from './DevLogsContent';
import type { WidgetActivity } from '../../../lib/widgetActivity';

export default function DevLogsWidget(props: Omit<WidgetShellProps, 'title' | 'icon' | 'children'>) {
  const { t } = useI18n();
  /** Red frame while something is failing RIGHT NOW — not for every error the
   *  session ever logged (the distant view keeps that count). */
  const [activity, setActivity] = useState<WidgetActivity>('idle');
  // The window's own answer, handed to the body: one decision per window, not
  // one in the frame and another in what it frames.
  const far = useFarView(props.id);

  return (
    <WidgetShell
      {...props}
      icon=">/"
      title={t('devLogs.widgetTitle')}
      activity={activity}
      // Its body becomes an error readout past the threshold; no glyph over it.
      hasFarView
      // Wide enough for two panels side by side on a first open (towerView:
      // 760 px is where the second one fits). A remembered size still wins.
      initW={820}
      initH={540}
      minW={360}
      minH={240}
    >
      <div style={{ display: 'flex', width: '100%', height: '100%', background: 'transparent' }}>
        <DevLogsContent onActivity={setActivity} far={far} />
      </div>
    </WidgetShell>
  );
}
