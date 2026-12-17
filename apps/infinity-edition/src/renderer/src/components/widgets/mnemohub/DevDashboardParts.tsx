// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDashboardParts — the two pieces of the creator dashboard that also live
 * on their own on the Dev desktop (doc 131): the headline metrics and the
 * « Your apps » list. `DevDashboard` (the Hub overlay) composes them; the Dev
 * desktop gives each its own window. One rendering, two placements.
 *
 * 🎭 The two counts read over IPC (linked cartridges, activated licenses) are
 * `—` until read and when unreadable, never a 0: « none linked » and « could
 * not ask » are different answers.
 *
 * @module widgets/mnemohub/DevDashboardParts
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SubmissionIcon } from './SubmissionIcon';
import { HUB_ACTION_BTN } from './hubStyles';
import {
  type Submission,
  type DevMetrics,
  SUBMISSION_STATUS_COLOR,
  submissionStatusLabel,
  groupRoles,
  draftsOf,
  localRecordsOf,
  submitErrorText,
} from './submissionShared';

function MetricTile({ label, value, color, dim }: { label: string; value: number | null; color: string; dim?: boolean }) {
  return (
    <div style={{
      flex: '1 1 120px', minWidth: '110px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      borderRadius: '12px', padding: '14px 16px',
    }}>
      <div style={{ fontSize: '1.7rem', fontWeight: 600, lineHeight: 1, color: dim || value === null ? 'var(--text-muted)' : color }}>
        {value ?? '—'}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '6px' }}>{label}</div>
    </div>
  );
}

/** The seven headline counters: five from the submissions, two read here. */
export function DevMetricsRow({ metrics }: { metrics: DevMetrics }) {
  const { t } = useI18n();
  const [linkedCount, setLinkedCount] = useState<number | null>(null);
  const [activated, setActivated] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await window.mnemo.plugins.getLinkedDev();
        if (alive && res.success && res.data) setLinkedCount(res.data.filter(e => e.valid).length);
        // A refusal leaves « — » on screen; it is said here, never skipped (rule 7).
        else if (!res.success) console.warn('[DevDashboard] linked cartridges not counted:', res.error);
      } catch (err) {
        console.error('[DevDashboard] could not count linked cartridges:', err);
      }
      try {
        const sup = await window.mnemo.wallet.licenseSupply();
        if (alive && sup.success && sup.data) setActivated(sup.data.total);
        else if (!sup.success) console.warn('[DevDashboard] license supply not read:', sup.error);
      } catch (err) {
        console.error('[DevDashboard] could not read license supply:', err);
      }
    })();
    return () => { alive = false; };
  }, []);

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
      <MetricTile label={t('hub.dev.metricApps')}    value={metrics.apps}     color="var(--text-primary)" />
      <MetricTile label={t('hub.dev.metricLive')}    value={metrics.live}     color={SUBMISSION_STATUS_COLOR.listed} dim={metrics.live === 0} />
      <MetricTile label={t('hub.dev.metricReview')}  value={metrics.inReview} color={SUBMISSION_STATUS_COLOR.in_review} dim={metrics.inReview === 0} />
      <MetricTile label={t('hub.dev.metricChanges')} value={metrics.changes}  color={SUBMISSION_STATUS_COLOR.changes_requested} dim={metrics.changes === 0} />
      <MetricTile label={t('hub.dev.metricDrafts')}  value={metrics.drafts}   color="var(--text-secondary)" dim={metrics.drafts === 0} />
      <MetricTile label={t('hub.dev.metricLinked')}  value={linkedCount}      color="var(--hub-accent)" dim={linkedCount === 0} />
      <MetricTile label={t('wallet.identity.counterLabel')} value={activated} color="var(--accent)" dim={activated === 0} />
    </div>
  );
}

interface AppsListProps {
  groups: Submission[][];
  resubmittingId: string | null;
  onSendUpdate: (live: Submission) => void;
  onResubmit: (sub: Submission) => void;
  /** Reopens the form on the group's newest local record (a draft or a failed send). */
  onResumeDraft?: (group: Submission[]) => void;
  /** Sends a failed card again, as it was. `resubmittingId` marks it while it goes. */
  onRetry?: (failed: Submission) => void;
  onRemoveGroup: (group: Submission[]) => void;
}

/** One row per app (live entry + in-flight update are one app). */
export function DevAppsList({ groups, resubmittingId, onSendUpdate, onResubmit, onResumeDraft, onRetry, onRemoveGroup }: AppsListProps) {
  const { t } = useI18n();
  if (groups.length === 0) {
    return (
      <div style={{ padding: '18px', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)', border: '1px dashed var(--border-subtle)', borderRadius: '12px' }}>
        {t('hub.dev.crmEmpty')}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {groups.map(group => {
        const { live, secondary, primary, actionable } = groupRoles(group);
        if (!primary || !actionable) return null;
        const locals = localRecordsOf(group);
        const newestLocal = locals[0];
        const failed = newestLocal?.status === 'failed' ? newestLocal : undefined;
        const allDrafts = draftsOf(group).length === group.length;
        return (
          <div key={primary.id} className="hub-app-card" style={{ borderRadius: '12px', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <SubmissionIcon appId={primary.appId} emoji={primary.icon} size={40} fontSize="1.25rem" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {primary.name || primary.appId}
              </div>
              <div style={{ fontSize: '0.72rem', marginTop: '3px', color: SUBMISSION_STATUS_COLOR[primary.status] }}>
                {submissionStatusLabel(primary, t)} · {primary.path === 'submit' ? t('hub.submit.pathSubmit') : t('hub.submit.pathLink')}
              </div>
              {live && secondary && (
                <div style={{ fontSize: '0.72rem', marginTop: '4px', color: SUBMISSION_STATUS_COLOR[secondary.status] }}>
                  ⬆️ {t('hub.submit.updateTag')} : {submissionStatusLabel(secondary, t)}
                </div>
              )}
              {failed && (
                <div style={{ fontSize: '0.72rem', marginTop: '4px', color: SUBMISSION_STATUS_COLOR.failed, wordBreak: 'break-word' }}>
                  ⚠️ {submitErrorText(failed.error, t) || t('hub.submit.statusFailed')}
                </div>
              )}
              {(secondary?.note ?? primary.note) && (
                <div style={{ fontSize: '0.72rem', marginTop: '4px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  💬 {secondary?.note ?? primary.note}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              {primary.repoUrl && (
                <button
                  onClick={() => {
                    window.mnemo.openExternal(primary.repoUrl).catch((err: unknown) => console.error('[DevDashboard] could not open the repo:', err));
                  }}
                  className="hub-action-btn" style={HUB_ACTION_BTN}
                >
                  🔗 {t('hub.devlink.repoLink')}
                </button>
              )}
              {actionable.status === 'changes_requested' && actionable.serverId && (
                <button onClick={() => onResubmit(actionable)} disabled={resubmittingId === actionable.id} className="hub-action-btn" style={HUB_ACTION_BTN}>
                  {resubmittingId === actionable.id ? t('hub.submit.resubmitting') : `↻ ${t('hub.submit.resubmit')}`}
                </button>
              )}
              {live && !secondary && (
                <button onClick={() => onSendUpdate(live)} className="hub-action-btn" style={HUB_ACTION_BTN}>
                  📤 {t('hub.submit.sendUpdate')}
                </button>
              )}
              {failed && onRetry && (
                <button onClick={() => onRetry(failed)} disabled={resubmittingId === failed.id} className="hub-action-btn" style={HUB_ACTION_BTN}>
                  {resubmittingId === failed.id ? t('hub.submit.resubmitting') : `↻ ${t('hub.submit.retrySend')}`}
                </button>
              )}
              {newestLocal && onResumeDraft && (
                <button onClick={() => onResumeDraft(group)} className="hub-action-btn" style={HUB_ACTION_BTN}>
                  ✎ {t(failed ? 'hub.submit.editAndResend' : 'hub.submit.resumeDraft')}
                </button>
              )}
              {/* The local records go alone: the gate records stay. An
                  all-draft group keeps its own × below. */}
              {locals.length > 0 && !allDrafts && (
                <button onClick={() => onRemoveGroup(locals)} className="hub-action-btn" style={HUB_ACTION_BTN}>
                  {t(locals.some(s => s.status === 'draft') ? 'hub.submit.discardDraft' : 'hub.submit.discardFailed')}
                </button>
              )}
              {/* Removal exists for LOCAL drafts only. A published app is
                  permanent — its card never offers a way to disappear (a
                  mis-click here once vanished a live app's card). */}
              {group.every((s) => s.status === 'draft') && (
                <button onClick={() => onRemoveGroup(group)} title={t('hub.myApps.remove.title')} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem', padding: '0 4px', outline: 'none' }}>×</button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
