// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDeskWidgets — the MnemoHub creator dashboard split into four windows of
 * the Dev desktop (doc 131), so each can be placed, sized and closed alone:
 *
 *  - **Dev stats**: the seven headline counters;
 *  - **Your apps**: the published / in-review apps with their lifecycle
 *    actions (refresh from the gate, send an update, resubmit);
 *  - **Dev apps**: the linked local cartridges and the orphan maintenance;
 *  - **Kanban**: the creator's board.
 *
 * Nothing is copied: each window renders the same piece the Hub overlay
 * renders, over the one shared submissions list (`submissionsStore`), so a
 * refresh here shows in the Hub and the other way round.
 *
 * @module widgets/dev/DevDeskWidgets
 */
import { useMemo, type ReactNode } from 'react';
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useI18n } from '../../../i18n/useI18n';
import { DevMetricsRow, DevAppsList } from '../mnemohub/DevDashboardParts';
import { DevCartridgesSection } from '../mnemohub/DevCartridgesSection';
import { OrphanMaintenanceSection } from '../mnemohub/OrphanMaintenanceSection';
import { DevBoard } from '../mnemohub/DevBoard';
import { HUB_STYLES, HUB_ACTION_BTN } from '../mnemohub/hubStyles';
import { useHubLicense } from '../mnemohub/useHubLicense';
import { computeDevMetrics } from '../mnemohub/submissionShared';
import { useSubmissions, groupSubmissions } from '../mnemohub/submissionsStore';
import { useSubmissionActions } from './useSubmissionActions';

type ShellProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

function Body({ label, children, overlay }: { label: string; children: ReactNode; overlay?: ReactNode }) {
  return (
    <ErrorBoundary fallbackLabel={label}>
      <div style={{ position: 'relative', height: '100%', overflow: 'hidden' }}>
        <style>{HUB_STYLES}</style>
        <div style={{ height: '100%', overflowY: 'auto', padding: '10px 14px 14px', boxSizing: 'border-box' }}>
          {children}
        </div>
        {overlay}
      </div>
    </ErrorBoundary>
  );
}

function useGroups() {
  const submissions = useSubmissions();
  return useMemo(() => groupSubmissions(submissions), [submissions]);
}

export function DevStatsWidget(props: ShellProps) {
  const { t } = useI18n();
  const groups = useGroups();
  const metrics = useMemo(() => computeDevMetrics(groups), [groups]);
  return (
    <WidgetShell {...props} icon="📊" title={t('devDashboard.stats')} initW={1100} initH={170} minW={320} minH={140} canResize opaque>
      <Body label={t('devDashboard.stats')}>
        <DevMetricsRow metrics={metrics} />
      </Body>
    </WidgetShell>
  );
}

export function DevPublishedAppsWidget(props: ShellProps) {
  const { t } = useI18n();
  const { licensed } = useHubLicense();
  const groups = useGroups();
  const actions = useSubmissionActions({ readCatalog: true });
  return (
    <WidgetShell {...props} icon="📇" title={t('hub.dev.crmTitle')} initW={540} initH={560} minW={360} minH={260} canMaximize canResize opaque>
      <Body label={t('hub.dev.crmTitle')} overlay={actions.overlays}>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginBottom: 10, flexWrap: 'wrap' }}>
          {groups.some((g) => g.some((s) => s.serverId)) && (
            <button onClick={actions.refresh} disabled={actions.refreshing} className="hub-action-btn"
              style={{ ...HUB_ACTION_BTN, opacity: actions.refreshing ? 0.6 : 1 }}>
              {actions.refreshing ? t('hub.submit.refreshingStatuses') : `↻ ${t('hub.submit.refreshStatuses')}`}
            </button>
          )}
          {/* Disabled rather than hidden: a creator has to know the door exists. */}
          <button
            onClick={() => { if (licensed !== false) actions.addApp(); }}
            disabled={licensed === false}
            title={licensed === false ? t('hub.dev.licenseGate.title') : undefined}
            className="hub-action-btn"
            style={{ ...HUB_ACTION_BTN, color: licensed !== false ? 'var(--text-primary)' : 'var(--text-muted)', cursor: licensed !== false ? 'pointer' : 'not-allowed' }}
          >
            {licensed === false ? '🔒' : '＋'} {t('hub.submit.addMyApp')}
          </button>
        </div>
        <DevAppsList
          groups={groups}
          resubmittingId={actions.resubmittingId}
          onSendUpdate={actions.sendUpdate}
          onResubmit={actions.resubmit}
          onResumeDraft={actions.resumeDraft}
          onRetry={actions.retry}
          onRemoveGroup={actions.askRemove}
        />
      </Body>
    </WidgetShell>
  );
}

export function DevWorkAppsWidget(props: ShellProps) {
  const { t } = useI18n();
  const actions = useSubmissionActions({ readCatalog: false });
  return (
    <WidgetShell {...props} icon="🧪" title={t('hub.devapps.title')} initW={540} initH={560} minW={360} minH={260} canMaximize canResize opaque>
      <Body label={t('hub.devapps.title')} overlay={actions.overlays}>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: 6 }}>{t('hub.devapps.subtitle')}</div>
        <DevCartridgesSection onPublish={actions.publishLinked} />
        <OrphanMaintenanceSection />
      </Body>
    </WidgetShell>
  );
}

export function DevKanbanWidget(props: ShellProps) {
  const { t } = useI18n();
  return (
    <WidgetShell {...props} icon="🗂️" title={t('hub.devapps.boardTitle')} initW={1100} initH={380} minW={420} minH={240} canMaximize canResize opaque>
      <Body label={t('hub.devapps.boardTitle')}>
        <DevBoard />
      </Body>
    </WidgetShell>
  );
}
