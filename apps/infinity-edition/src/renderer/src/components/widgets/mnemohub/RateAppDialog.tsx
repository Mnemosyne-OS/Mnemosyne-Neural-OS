// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RateAppDialog — rate a store app from 1 to 5 stars, with an optional public
 * review, and read the reviews others left (doc 70).
 *
 * The vote is signed in main by the sovereign wallet; this component only sends
 * what the person chose. One vote per wallet per app: sending again replaces it.
 *
 * The reviews below the form have their three states (loading, error, data).
 * An error says so with its code: an empty list and an unreachable gate are
 * different answers, and showing "no review yet" for the second would be wrong.
 *
 * @module mnemohub/RateAppDialog
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { AppItem } from './appCatalog';
import { HubDialog } from './HubDialog';

const REVIEW_MAX = 600;

interface Review {
  id: string;
  author: string;
  alias?: string;
  stars: number;
  text: string;
  updatedAt: string;
}

interface RateAppDialogProps {
  app: Pick<AppItem, 'id' | 'displayName'>;
  onClose: () => void;
  /**
   * Called after the gate accepted the vote, with the app's average right
   * after it (null when the gate did not say), so the card updates at once.
   */
  onRated: (rating: { avg: number; count: number } | null) => void;
  /** Stars already chosen where the dialog was opened (the page's « be the first » row). */
  initialStars?: number;
}

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; created: boolean; reviewBlocked: boolean }
  | { kind: 'error'; code: string };

type ReviewsState =
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  | { kind: 'data'; reviews: Review[] };

/** Gate and client error codes the person can act on, mapped to their sentence. */
function errorKey(code: string): string {
  if (code === 'WALLET_LOCKED' || code === 'NO_KEY' || code === 'KEY_UNREADABLE') return 'hub.rate.errWallet';
  if (code === 'unknown_app') return 'hub.rate.errUnknownApp';
  // A full review index is permanent for that app: "try again in a minute"
  // would send someone back to a wall.
  if (code === 'index_full') return 'hub.rate.errFull';
  if (code.startsWith('RATE_LIMITED') || code === 'rate_limited') return 'hub.rate.errBusy';
  // A missing route or a server error refused nothing: the server is not
  // answering this request yet.
  if (/_(404|5\d\d)$/.test(code)) return 'hub.rate.errUnavailable';
  if (code.startsWith('RATE_ERROR') || code.startsWith('CHALLENGE')) return 'hub.rate.errOffline';
  return 'hub.rate.errGeneric';
}

export function RateAppDialog({ app, onClose, onRated, initialStars = 0 }: RateAppDialogProps) {
  const { t, lang } = useI18n();
  const [stars, setStars] = useState(() => (Number.isInteger(initialStars) && initialStars >= 1 && initialStars <= 5 ? initialStars : 0));
  const [hover, setHover] = useState(0);
  const [text, setText] = useState('');
  const [send, setSend] = useState<SendState>({ kind: 'idle' });
  const [reviews, setReviews] = useState<ReviewsState>({ kind: 'loading' });
  /**
   * The review this person just sent. The public list is edge-cached for
   * minutes, so re-reading it would not show it yet; the vote the gate
   * returned is shown on top until then.
   */
  const [ownReview, setOwnReview] = useState<{ stars: number; text: string } | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    // Re-armed at the top: a cleanup also runs when React hides and reveals the
    // subtree, and twice under StrictMode.
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const loadReviews = async () => {
    setReviews({ kind: 'loading' });
    try {
      const res = await window.mnemo.feedback.appReviews(app.id);
      if (!alive.current) return;
      if (res.success && res.data) setReviews({ kind: 'data', reviews: res.data.reviews });
      else setReviews({ kind: 'error', code: res.error ?? 'UNKNOWN' });
    } catch (err) {
      console.error('[RateApp] reviews failed:', err);
      if (alive.current) setReviews({ kind: 'error', code: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    void loadReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);


  const submit = async () => {
    if (stars < 1 || send.kind === 'sending') return;
    setSend({ kind: 'sending' });
    try {
      const res = await window.mnemo.feedback.rateApp({ app: app.id, stars, text: text.trim() || undefined });
      if (!alive.current) return;
      if (res.success && res.data) {
        setSend({ kind: 'sent', created: res.data.created, reviewBlocked: res.data.reviewBlocked === true });
        setOwnReview(res.data.vote.text ? { stars: res.data.vote.stars, text: res.data.vote.text } : null);
        onRated(res.data.rating);
        void loadReviews();
      } else {
        setSend({ kind: 'error', code: res.error ?? 'UNKNOWN' });
      }
    } catch (err) {
      console.error('[RateApp] send failed:', err);
      if (alive.current) setSend({ kind: 'error', code: err instanceof Error ? err.message : String(err) });
    }
  };

  const shown = hover || stars;
  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang);
  };

  return (
    <HubDialog
      label={t('hub.rate.title', { app: app.displayName })}
      onCancel={onClose}
      // Escape waits while a vote is in flight: closing then would drop the
      // answer, and the card would never get the new stars.
      canCancel={send.kind !== 'sending'}
      panelStyle={{ maxWidth: '480px', overflowY: 'auto', gap: '14px' }}
    >
        <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          {t('hub.rate.title', { app: app.displayName })}
        </span>

        <div role="radiogroup" aria-label={t('hub.rate.starsLabel')} style={{ display: 'flex', gap: '6px' }} onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={stars === n}
              aria-label={t('hub.rate.starAria', { n })}
              onClick={() => setStars(n)}
              onMouseEnter={() => setHover(n)}
              className="hub-action-btn"
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, outline: 'none',
                fontSize: '1.8rem', lineHeight: 1,
                color: n <= shown ? 'var(--accent-warning-text)' : 'var(--text-muted)',
              }}
            >
              {n <= shown ? '★' : '☆'}
            </button>
          ))}
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          {t('hub.rate.textLabel')}
          <textarea
            value={text}
            maxLength={REVIEW_MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('hub.rate.textPlaceholder')}
            rows={4}
            style={{
              resize: 'vertical', padding: '8px 10px', borderRadius: '8px', fontSize: '0.82rem',
              background: 'var(--bg-surface)', color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)', fontFamily: 'inherit', outline: 'none',
            }}
          />
          <span style={{ alignSelf: 'flex-end', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
            {text.length}/{REVIEW_MAX}
          </span>
        </label>

        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('hub.rate.public')}</span>

        {send.kind === 'sent' && (
          <span role="status" style={{ fontSize: '0.8rem', color: 'var(--accent-success-text)' }}>
            {t(send.created ? 'hub.rate.sent' : 'hub.rate.updated')}
          </span>
        )}
        {send.kind === 'sent' && send.reviewBlocked && (
          <span role="alert" style={{ fontSize: '0.8rem', color: 'var(--accent-warning-text)' }}>
            {t('hub.rate.reviewBlocked')}
          </span>
        )}
        {send.kind === 'error' && (
          <span role="alert" style={{ fontSize: '0.8rem', color: 'var(--accent-danger-text)' }}>
            {t(errorKey(send.code))} <code style={{ opacity: 0.7 }}>{send.code}</code>
          </span>
        )}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            className="hub-action-btn"
            style={{ background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.78rem', padding: '7px 14px', cursor: 'pointer', outline: 'none' }}
          >
            {t('hub.rate.close')}
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={stars < 1 || send.kind === 'sending'}
            className="hub-action-btn"
            style={{
              background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)', borderRadius: '8px',
              color: 'var(--accent-info-text)', fontSize: '0.78rem', padding: '7px 14px',
              cursor: stars < 1 ? 'not-allowed' : 'pointer', opacity: stars < 1 ? 0.5 : 1, outline: 'none',
            }}
          >
            {send.kind === 'sending' ? t('hub.rate.sending') : t('hub.rate.send')}
          </button>
        </div>

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <span style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
            {t('hub.rate.reviews')}
          </span>
          {ownReview && (
            <div data-own-review style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                <span style={{ color: 'var(--accent-warning-text)' }}>{'★'.repeat(ownReview.stars)}{'☆'.repeat(5 - ownReview.stars)}</span>
                {' · '}{t('hub.rate.yourReview')}
              </span>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{ownReview.text}</span>
            </div>
          )}
          {reviews.kind === 'loading' && (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('hub.rate.reviewsLoading')}</span>
          )}
          {reviews.kind === 'error' && (
            <span style={{ fontSize: '0.78rem', color: 'var(--accent-warning-text)' }}>
              {t('hub.rate.reviewsError')} <code style={{ opacity: 0.7 }}>{reviews.code}</code>
            </span>
          )}
          {reviews.kind === 'data' && reviews.reviews.length === 0 && !ownReview && (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('hub.rate.reviewsEmpty')}</span>
          )}
          {reviews.kind === 'data' && reviews.reviews.map((r) => (
            <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                <span style={{ color: 'var(--accent-warning-text)' }}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</span>
                {' · '}{r.alias ?? r.author}{fmtDate(r.updatedAt) ? ` · ${fmtDate(r.updatedAt)}` : ''}
              </span>
              {/* Written by a stranger: rendered as text, never as markup. */}
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{r.text}</span>
            </div>
          ))}
        </div>
    </HubDialog>
  );
}
