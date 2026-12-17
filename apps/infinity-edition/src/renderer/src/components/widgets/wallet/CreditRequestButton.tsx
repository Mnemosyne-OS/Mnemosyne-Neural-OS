// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditRequestButton — the manual "ask the founder for cloud credits"
 * affordance, isolated into its own component.
 *
 * Governance: the app ASKS, the human GRANTS (in the Founders Console).
 * Deliberately separate from the "Add credit" purchase flow, because its
 * qualification logic is expected to grow — and it just did: the button now
 * opens a FORM (CreditRequestModal) asking who is writing and why, instead of
 * firing a bare, contentless request.
 *
 * That form is what makes a free grant coexist with a paid rail. A bare button
 * next to a price teaches people to ask rather than buy and hands the founder
 * nothing to judge on; a form is a qualification step.
 *
 * Self-contained: owns its request state + the queued→sent reconciliation (a
 * request queued offline flips to 'sent' once the main-process flush loop lands
 * it), so the widget threads none of this.
 */
import { useState, useEffect } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { CreditRequestModal } from './CreditRequestModal';

type RequestState = 'idle' | 'sending' | 'sent' | 'error' | 'queued' | 'cooldown';

/** "23 h" / "45 min" / "< 1 min" — coarse on purpose; this is a wait, not a timer. */
function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.ceil(minutes / 60)} h`;
}

export function CreditRequestButton() {
  const { t } = useI18n();
  const [requestState, setRequestState] = useState<RequestState>('idle');
  const [retryAfterMs, setRetryAfterMs] = useState(0);
  const [showModal, setShowModal] = useState(false);

  // Reflect the persisted queue: a request queued offline (this session or a
  // prior one) keeps the button disabled until it lands; when the background
  // flush clears the queue, a 'queued' wallet flips to 'sent'.
  const syncRequestStatus = async () => {
    try {
      const res = await window.mnemo.credits.requestStatus();
      if (!res || !res.success || !res.data) return;
      const status = res.data.status;
      setRetryAfterMs(res.data.retryAfterMs ?? 0);
      setRequestState((prev) => {
        if (status === 'queued') return 'queued';
        // The daily cap, read from disk — this is what makes the button survive a
        // widget remount or an app restart. Before it existed, 'sent' lived only
        // in this component's state and closing the wallet re-armed the ask.
        if (status === 'cooldown') return 'cooldown';
        if (prev === 'queued') return 'sent'; // queue drained → it went through
        return prev;
      });
    } catch (err) {
      console.error('[CreditRequestButton] request status check failed:', err);
    }
  };

  useEffect(() => {
    syncRequestStatus();
    // A queued ask is not latency-sensitive; a slow tick just surfaces 'sent'.
    const interval = setInterval(syncRequestStatus, 120_000);
    return () => clearInterval(interval);
  }, []);

  // Sent, queued or capped → the ask is spent; reopening the form would only
  // produce a duplicate the founder has to reconcile, or a refusal from the gate.
  const sentOrQueued = requestState === 'sent' || requestState === 'queued' || requestState === 'cooldown';

  return (
    <>
      <button
        onClick={() => { if (!sentOrQueued) setShowModal(true); }}
        disabled={sentOrQueued}
        title={requestState === 'queued' ? t('wallet.requestQueuedDesc')
          : requestState === 'cooldown' ? t('wallet.requestCooldownDesc')
          : t('wallet.requestCreditsDesc')}
        style={{
          width: '100%', padding: '8px 10px', borderRadius: '8px',
          border: `1px solid ${requestState === 'sent' ? 'rgba(0,255,136,0.4)'
            : requestState === 'queued' ? 'rgba(255,159,10,0.4)' : 'var(--border-subtle)'}`,
          background: requestState === 'sent' ? 'rgba(0,255,136,0.07)'
            : requestState === 'queued' ? 'rgba(255,159,10,0.06)' : 'var(--bg-surface)',
          color: requestState === 'sent' ? 'var(--accent)'
            : requestState === 'queued' ? '#ff9f0a'
            : requestState === 'cooldown' ? 'var(--text-muted)' : 'var(--text-primary)',
          fontSize: '9.5px', fontWeight: 600,
          cursor: sentOrQueued ? 'default' : 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
          boxSizing: 'border-box', transition: 'background 0.2s, border-color 0.2s',
        }}
        onMouseEnter={e => { if (!sentOrQueued) e.currentTarget.style.background = 'var(--nav-btn-hover)'; }}
        onMouseLeave={e => { if (!sentOrQueued) e.currentTarget.style.background = 'var(--bg-surface)'; }}
      >
        {requestState === 'queued' ? `⏳ ${t('wallet.requestQueued')}`
          : requestState === 'sent' ? t('wallet.requestSent')
          : requestState === 'cooldown'
            ? (t('wallet.requestCooldown') || 'Next ask in {wait}').replace('{wait}', formatWait(retryAfterMs))
            : `☁️ ${t('wallet.requestCredits')}`}
      </button>

      {showModal && (
        <CreditRequestModal
          onClose={() => setShowModal(false)}
          onSubmitted={(status, ms) => { setRequestState(status); setRetryAfterMs(ms ?? 0); }}
        />
      )}
    </>
  );
}
