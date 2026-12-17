// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MyAppDetail — a read-only detail overlay for one of the creator's own apps
 * (a submission group from the "My apps" tab). Shows the full metadata, the
 * lifecycle stage, the reviewer note and the gate submission id, plus the same
 * actions the card offers (send update / resubmit / resume or discard a draft /
 * remove).
 *
 * @module widgets/mnemohub/MyAppDetail
 */
import { useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { type Submission, SUBMISSION_STATUS_COLOR, submissionStatusLabel, groupRoles, draftsOf, localRecordsOf, submitErrorText } from './submissionShared';
import { SubmissionIcon } from './SubmissionIcon';
import { HubDialog } from './HubDialog';
import { HUB_CTA } from './hubStyles';

/** The four visible lifecycle stages, in order. A status maps to how far it got. */
const STAGES = ['draft', 'signed', 'review', 'published'] as const;
function stageIndexFor(status: Submission['status']): number {
  switch (status) {
    case 'draft': return 0;
    case 'submitted': return 1;
    case 'in_review': case 'changes_requested': case 'rejected': case 'failed': return 2;
    case 'approved': case 'published': case 'listed': return 3;
    default: return 0;
  }
}

const rowLabel: CSSProperties = { fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: '2px' };
const rowValue: CSSProperties = { fontSize: '0.8rem', color: 'var(--text-primary)', wordBreak: 'break-word' };

export function MyAppDetail({
  group, canPublish, onClose, onSendUpdate, onResubmit, onResumeDraft, onRetry, onRemove, onPublished,
}: {
  group: Submission[];
  /** Founder-only: show the in-app "Publish now" action on an approved submission. */
  canPublish?: boolean;
  onClose: () => void;
  onSendUpdate: (live: Submission) => void;
  onResubmit: (sub: Submission) => void;
  /** Reopens the form on the group's newest local record (a draft or a failed send). */
  onResumeDraft?: (group: Submission[]) => void;
  /** Sends a failed card again, as it was. */
  onRetry?: (failed: Submission) => void;
  onRemove: (group: Submission[]) => void;
  /** Called after a successful publish so the parent can refresh statuses. */
  onPublished?: () => void;
}) {
  const { t } = useI18n();
  const [publishState, setPublishState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [publishError, setPublishError] = useState<string | null>(null);
  const { live, secondary, primary, actionable } = groupRoles(group);
  const locals = localRecordsOf(group);
  const newestLocal = locals[0];
  const failed = newestLocal?.status === 'failed' ? newestLocal : undefined;
  const allDrafts = draftsOf(group).length === group.length;
  if (!primary || !actionable) return null;

  // Founder-only in-app publish: an approved submission with a gate id can be
  // signed + pushed live without the terminal script.
  const publishable = !!canPublish && actionable.status === 'approved' && !!actionable.serverId;
  const runPublish = async () => {
    if (!actionable.serverId) return;
    setPublishState('running');
    setPublishError(null);
    try {
      const res = await window.mnemo.submissions.publish(actionable.serverId);
      if (res.success) { setPublishState('done'); onPublished?.(); }
      else { setPublishError(res.error ?? 'UNKNOWN'); setPublishState('error'); }
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
      setPublishState('error');
    }
  };
  const stageNow = stageIndexFor(actionable.status);
  const stageLabels = [t('hub.submit.stepDraft'), t('hub.submit.stepSigned'), t('hub.submit.stepReview'), t('hub.submit.stepListed')];

  const openRepo = () => {
    if (!primary.repoUrl) return;
    try { window.mnemo?.openExternal?.(primary.repoUrl); }
    catch (err) { console.error('[MyAppDetail] openExternal failed:', err); }
  };

  return (
    <HubDialog
      label={primary.name || primary.appId}
      onCancel={onClose}
      dismissOnBackdrop
      layer="fixed"
      zIndex={60}
      panelStyle={{ maxWidth: '460px', maxHeight: '85vh', overflowY: 'auto', borderRadius: '14px', gap: '16px' }}
    >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <SubmissionIcon appId={primary.appId} emoji={primary.icon} size={44} fontSize="1.4rem" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{primary.name || primary.appId}</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{primary.appId}</div>
          </div>
          <button onClick={onClose} title={t('hub.submit.close')} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.1rem', padding: '0 4px', outline: 'none' }}>✕</button>
        </div>

        {/* Status pill + tier */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.76rem', fontWeight: 500, color: SUBMISSION_STATUS_COLOR[primary.status], background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '999px', padding: '3px 12px' }}>
            {submissionStatusLabel(primary, t)}
          </span>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '999px', padding: '3px 12px' }}>
            {primary.path === 'submit' ? t('hub.submit.pathSubmit') : t('hub.submit.pathLink')}
          </span>
        </div>

        {/* Lifecycle stepper */}
        <div style={{ display: 'flex', gap: '6px' }}>
          {STAGES.map((s, i) => (
            <div key={s} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ height: '3px', borderRadius: '2px', background: i <= stageNow ? SUBMISSION_STATUS_COLOR[primary.status] : 'var(--border-subtle)' }} />
              <div style={{ fontSize: '0.62rem', color: i <= stageNow ? 'var(--text-secondary)' : 'var(--text-muted)' }}>{stageLabels[i]}</div>
            </div>
          ))}
        </div>

        {/* In-flight update line */}
        {live && secondary && (
          <div style={{ fontSize: '0.74rem', color: SUBMISSION_STATUS_COLOR[secondary.status] }}>
            ⬆️ {t('hub.submit.updateTag')} : {submissionStatusLabel(secondary, t)}
          </div>
        )}

        {/* Why the last send failed, in words */}
        {failed && (
          <div style={{ fontSize: '0.76rem', color: SUBMISSION_STATUS_COLOR.failed, wordBreak: 'break-word' }}>
            ⚠️ {submitErrorText(failed.error, t) || t('hub.submit.statusFailed')}
          </div>
        )}

        {/* Reviewer note */}
        {(secondary?.note ?? primary.note) && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontStyle: 'italic', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '10px 12px' }}>
            💬 {secondary?.note ?? primary.note}
          </div>
        )}

        {/* Metadata rows */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <div style={rowLabel}>{t('hub.submit.category')}</div>
            <div style={rowValue}>{primary.category}</div>
          </div>
          {primary.description && (
            <div>
              <div style={rowLabel}>{t('hub.submit.description')}</div>
              <div style={{ ...rowValue, fontSize: '0.76rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>{primary.description}</div>
            </div>
          )}
          <div>
            <div style={rowLabel}>{t('hub.myApps.detail.repo')}</div>
            {primary.repoUrl
              ? <button onClick={openRepo} style={{ background: 'transparent', border: 'none', color: 'var(--accent-info, #4aa3ff)', fontSize: '0.78rem', cursor: 'pointer', padding: 0, textDecoration: 'underline', textAlign: 'left', wordBreak: 'break-all' }}>{primary.repoUrl} ↗</button>
              : <div style={{ ...rowValue, color: 'var(--text-muted)' }}>—</div>}
          </div>
          {actionable.serverId && (
            <div>
              <div style={rowLabel}>{t('hub.myApps.detail.submissionId')}</div>
              <div style={{ ...rowValue, fontFamily: 'monospace', fontSize: '0.74rem' }}>{actionable.serverId}</div>
            </div>
          )}
          <div>
            <div style={rowLabel}>{t('hub.myApps.detail.created')}</div>
            <div style={{ ...rowValue, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{new Date(primary.createdAt).toLocaleString()}</div>
          </div>
        </div>

        {/* Founder-only in-app publish — sign the catalog + push it live. */}
        {publishable && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '14px' }}>
            {publishState === 'done' ? (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '1.4rem' }}>🎉</div>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--hub-accent-2)' }}>{t('hub.myApps.detail.published')}</div>
              </div>
            ) : (
              <>
                <style>{`@keyframes mnemo-spin { to { transform: rotate(360deg) } }`}</style>
                <button
                  onClick={() => { void runPublish(); }}
                  disabled={publishState === 'running'}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', ...HUB_CTA, border: 'none', borderRadius: '999px', padding: '10px 16px', fontSize: '0.82rem', fontWeight: 600, cursor: publishState === 'running' ? 'default' : 'pointer', outline: 'none', opacity: publishState === 'running' ? 0.85 : 1 }}
                >
                  {publishState === 'running'
                    ? <><span style={{ width: '12px', height: '12px', border: '2px solid rgba(0,0,0,0.3)', borderTopColor: 'var(--hub-on-accent)', borderRadius: '50%', animation: 'mnemo-spin 700ms linear infinite' }} />{t('hub.myApps.detail.publishing')}</>
                    : <>🚀 {t('hub.myApps.detail.publishNow')}</>}
                </button>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '7px', lineHeight: 1.45 }}>{t('hub.myApps.detail.publishHint')}</div>
                {publishState === 'error' && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--hub-red)', marginTop: '6px', wordBreak: 'break-word' }}>⚠️ {publishError}</div>
                )}
              </>
            )}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: '14px' }}>
          {live && !secondary && (
            <button onClick={() => { onSendUpdate(live); onClose(); }} className="hub-action-btn" style={{ background: 'var(--active-bg)', border: '1px solid var(--active-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              📤 {t('hub.submit.sendUpdate')}
            </button>
          )}
          {actionable.status === 'changes_requested' && actionable.serverId && (
            <button onClick={() => { onResubmit(actionable); onClose(); }} className="hub-action-btn" style={{ background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              ↻ {t('hub.submit.resubmit')}
            </button>
          )}
          {failed && onRetry && (
            <button onClick={() => { onRetry(failed); onClose(); }} className="hub-action-btn" style={{ background: 'var(--active-bg)', border: '1px solid var(--active-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              ↻ {t('hub.submit.retrySend')}
            </button>
          )}
          {newestLocal && onResumeDraft && (
            <button onClick={() => { onResumeDraft(group); onClose(); }} className="hub-action-btn" style={{ background: failed ? 'transparent' : 'var(--active-bg)', border: `1px solid ${failed ? 'var(--border-subtle)' : 'var(--active-border)'}`, borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              ✎ {t(failed ? 'hub.submit.editAndResend' : 'hub.submit.resumeDraft')}
            </button>
          )}
          {/* The local records go alone: the gate records stay. An all-draft
              group keeps its own Remove below. */}
          {locals.length > 0 && !allDrafts && (
            <button onClick={() => { onRemove(locals); onClose(); }} className="hub-action-btn" style={{ marginLeft: 'auto', background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-muted)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              {t(locals.some(s => s.status === 'draft') ? 'hub.submit.discardDraft' : 'hub.submit.discardFailed')}
            </button>
          )}
          {/* Removal exists for LOCAL drafts only — a published app is permanent
              and its detail view never offers a way to disappear. */}
          {group.every((s) => s.status === 'draft') && (
            <button onClick={() => { onRemove(group); onClose(); }} className="hub-action-btn" style={{ marginLeft: 'auto', background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-muted)', fontSize: '0.76rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
              {t('hub.myApps.remove.title')}
            </button>
          )}
        </div>
    </HubDialog>
  );
}
