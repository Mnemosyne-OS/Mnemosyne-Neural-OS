// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MySubmissionsSection — the creator half of the My Apps tab, on ONE line: the
 * Dev Dashboard entry with its four counts, and the refresh of the review
 * statuses. The apps themselves are listed by DevCartridgesSection, the one
 * list (2026-10-08), whose header carries « link » and « add my app ».
 *
 * Field, 07/11: the full-width dashboard tile took a whole row to say four
 * numbers, and the tools row above already opens the same dashboard. The
 * numbers stay, as a clickable strip.
 *
 * Extracted from MnemohubWidget; it holds no state, every act is a callback.
 *
 * @module mnemohub/MySubmissionsSection
 */
import { type DevMetrics, SUBMISSION_STATUS_COLOR } from './submissionShared';

interface Props {
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** At least one record is known to the gate (refreshing has something to ask). */
  hasServerRecords: boolean;
  metrics: DevMetrics;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenDashboard: () => void;
}

export function MySubmissionsSection({
  t, hasServerRecords, metrics, refreshing, onRefresh, onOpenDashboard,
}: Props) {
  const chips = [
    { n: metrics.apps, label: t('hub.dev.metricApps'), color: 'var(--text-secondary)' },
    { n: metrics.live, label: t('hub.dev.metricLive'), color: SUBMISSION_STATUS_COLOR.listed },
    { n: metrics.inReview, label: t('hub.dev.metricReview'), color: SUBMISSION_STATUS_COLOR.in_review },
    { n: metrics.changes, label: t('hub.dev.metricChanges'), color: SUBMISSION_STATUS_COLOR.changes_requested },
  ];
  return (
    <div role="group" aria-label={t('hub.myApps.tagline')} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <button
        onClick={onOpenDashboard}
        className="hub-action-btn"
        title={t('hub.dev.tileHint')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
          padding: '5px 10px', cursor: 'pointer', outline: 'none', textAlign: 'left',
        }}
      >
        <span className="hub-dev-inf" aria-hidden>∞</span>
        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('hub.dev.title')}</span>
        {chips.map((chip, i) => (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.72rem', color: chip.n > 0 ? 'var(--text-secondary)' : 'var(--text-muted)', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '999px', padding: '1px 8px' }}>
            <b style={{ color: chip.n > 0 ? chip.color : 'var(--text-muted)', fontWeight: 600 }}>{chip.n}</b> {chip.label}
          </span>
        ))}
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{t('hub.dev.open')} →</span>
      </button>
      {hasServerRecords && (
        <button
          className="hub-action-btn"
          onClick={onRefresh}
          disabled={refreshing}
          style={{ background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.74rem', padding: '5px 10px', cursor: refreshing ? 'default' : 'pointer', outline: 'none' }}
        >
          {refreshing ? t('hub.submit.refreshingStatuses') : `↻ ${t('hub.submit.refreshStatuses')}`}
        </button>
      )}
    </div>
  );
}
