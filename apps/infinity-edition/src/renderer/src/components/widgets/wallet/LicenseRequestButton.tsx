// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseRequestButton — the wallet affordance that opens the "request a gifted
 * Engramm license" FORM (LicenseRequestModal), isolated into its own component
 * (sibling of CreditRequestButton).
 *
 * Governance: the app ASKS, the human GRANTS (in the Founders Console). Rendered
 * only for an UNLICENSED wallet (a holder has nothing to ask for). The button
 * itself only reflects/opens; the modal collects the form and sends it. It still
 * reconciles the offline queue: a request queued offline (this or a prior session)
 * keeps the button in a 'queued' state until the main-process flush loop lands it.
 */
import { useState, useEffect } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { LicenseRequestModal } from './LicenseRequestModal';

type RequestState = 'idle' | 'sent' | 'queued' | 'cooldown';

/** "23 h" / "45 min" / "< 1 min" — coarse on purpose; this is a wait, not a timer. */
function formatWait(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.ceil(minutes / 60)} h`;
}

export function LicenseRequestButton() {
  const { t } = useI18n();
  const [requestState, setRequestState] = useState<RequestState>('idle');
  const [retryAfterMs, setRetryAfterMs] = useState(0);
  const [showModal, setShowModal] = useState(false);

  // Reflect the persisted offline queue: a queued ask keeps the button in its
  // 'queued' state until the background flush drains it (then it flips to 'sent').
  const syncRequestStatus = async () => {
    try {
      const res = await window.mnemo.licenseRequest.requestStatus();
      if (!res || !res.success || !res.data) return;
      const status = res.data.status;
      setRetryAfterMs(res.data.retryAfterMs ?? 0);
      setRequestState((prev) => {
        if (status === 'queued') return 'queued';
        // The daily cap, read from disk — this is what makes the button survive a
        // widget remount or an app restart.
        if (status === 'cooldown') return 'cooldown';
        if (prev === 'queued') return 'sent'; // queue drained → it went through
        return prev;
      });
    } catch (err) {
      console.error('[LicenseRequestButton] request status check failed:', err);
    }
  };

  useEffect(() => {
    syncRequestStatus();
    const interval = setInterval(syncRequestStatus, 120_000);
    return () => clearInterval(interval);
  }, []);

  // Sent, queued or capped → the ask is spent for now.
  const sentOrQueued = requestState === 'sent' || requestState === 'queued' || requestState === 'cooldown';

  return (
    <>
      <button
        onClick={() => { if (!sentOrQueued) setShowModal(true); }}
        disabled={sentOrQueued}
        title={requestState === 'queued' ? t('wallet.licenseRequest.queuedDesc')
          : requestState === 'cooldown' ? t('wallet.licenseRequest.cooldownDesc')
          : t('wallet.licenseRequest.desc')}
        style={{
          width: '100%', padding: '7px 10px', borderRadius: '8px',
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
          transition: 'background 0.2s, border-color 0.2s',
        }}
        onMouseEnter={e => { if (!sentOrQueued) e.currentTarget.style.background = 'var(--nav-btn-hover)'; }}
        onMouseLeave={e => { if (!sentOrQueued) e.currentTarget.style.background = 'var(--bg-surface)'; }}
      >
        {requestState === 'queued' ? `⏳ ${t('wallet.licenseRequest.queued')}`
          : requestState === 'sent' ? t('wallet.licenseRequest.sent')
          : requestState === 'cooldown'
            ? (t('wallet.licenseRequest.cooldown') || 'Next ask in {wait}').replace('{wait}', formatWait(retryAfterMs))
            : `🪪 ${t('wallet.licenseRequest.button')}`}
      </button>

      {showModal && (
        <LicenseRequestModal
          onClose={() => setShowModal(false)}
          onSubmitted={(status) => setRequestState(status)}
        />
      )}
    </>
  );
}
