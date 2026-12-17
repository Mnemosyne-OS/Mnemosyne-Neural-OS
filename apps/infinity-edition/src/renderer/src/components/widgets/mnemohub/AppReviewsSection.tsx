// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppReviewsSection — « Ratings & reviews » on an app's page: the average, the
 * count, and the reviews people wrote (gate: GET /api/feedback/ratings?app=).
 *
 * The average and count are the store's aggregate (every vote); the cards are
 * the votes that carry TEXT, which is a subset. Nothing here mixes the two: no
 * per-star bar chart is drawn, because the gate keeps no per-star count, and a
 * chart computed from the written reviews alone would misstate the votes.
 * Review text is rendered as text, never HTML (the gate stores it verbatim).
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { AppItem } from './appCatalog';
import { formatAverage, relativeDate } from './appPageModel';

/** Cards shown before « show all ». */
const FIRST_REVIEWS = 6;
const CALL_TIMEOUT_MS = 20_000;

type Review = { id: string; author: string; alias?: string; stars: number; text: string; updatedAt: string };
type ReviewsState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; reviews: Review[] };

/** Five stars, `value` of them filled (rounded to the nearest half is not worth the glyphs). */
export function Stars({ value, size = '0.9rem' }: { value: number; size?: string }) {
  const full = Math.round(value);
  return (
    <span aria-hidden="true" style={{ fontSize: size, letterSpacing: '1px', whiteSpace: 'nowrap' }}>
      <span style={{ color: 'var(--hub-amber)' }}>{'★'.repeat(Math.max(0, Math.min(5, full)))}</span>
      <span style={{ color: 'var(--border-subtle)' }}>{'★'.repeat(Math.max(0, 5 - full))}</span>
    </span>
  );
}

interface AppReviewsSectionProps {
  app: AppItem;
  /** Opens the rating dialog, with the stars already chosen here when there are some. */
  onRate: (app: AppItem, stars?: number) => void;
}

/**
 * « Be the first »: an app with no vote invites one, with five stars that open
 * the dialog already set. A store page with no rating reads as an app nobody
 * uses; the invitation turns that empty space into the first step.
 */
function FirstRating({ app, onRate }: { app: AppItem; onRate: (app: AppItem, stars?: number) => void }) {
  const { t } = useI18n();
  const [hover, setHover] = useState(0);
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', padding: '18px 20px', marginBottom: '18px',
      borderRadius: '14px', border: '1px dashed color-mix(in srgb, var(--hub-amber) 45%, transparent)',
      background: 'color-mix(in srgb, var(--hub-amber) 7%, transparent)',
    }}>
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
        <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('hub.detail.beFirst', { name: app.displayName })}</div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{t('hub.detail.beFirstHint')}</div>
      </div>
      <div role="group" aria-label={t('hub.detail.beFirst', { name: app.displayName })} onMouseLeave={() => setHover(0)} style={{ display: 'flex', gap: '2px' }}>
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            className="hub-action-btn"
            onClick={() => onRate(app, n)}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            aria-label={t('hub.detail.giveStars', { n })}
            title={t('hub.detail.giveStars', { n })}
            style={{ background: 'transparent', border: 'none', padding: '2px', cursor: 'pointer', outline: 'none', fontSize: '1.9rem', lineHeight: 1, color: n <= hover ? 'var(--hub-amber)' : 'var(--border-focus, var(--text-muted))' }}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );
}

export function AppReviewsSection({ app, onRate }: AppReviewsSectionProps) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<ReviewsState>({ kind: 'loading' });
  const [showAll, setShowAll] = useState(false);

  // Re-read when the app's vote count moves: that is a vote just sent from here.
  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    const timer = setTimeout(() => { if (alive) setState({ kind: 'error', error: 'FETCH_TIMEOUT' }); alive = false; }, CALL_TIMEOUT_MS);
    window.mnemo.feedback.appReviews(app.id)
      .then(res => {
        if (!alive) return;
        setState(res?.success && res.data ? { kind: 'data', reviews: res.data.reviews } : { kind: 'error', error: res?.error ?? 'REVIEWS_FAILED' });
      })
      .catch((err: unknown) => {
        console.warn('[MnemoHub] reviews unreadable:', err);
        if (alive) setState({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => clearTimeout(timer));
    return () => { alive = false; clearTimeout(timer); };
  }, [app.id, app.ratingCount]);

  const rated = typeof app.rating === 'number' && !!app.ratingCount;
  const reviews = state.kind === 'data' ? state.reviews : [];
  const shown = showAll ? reviews : reviews.slice(0, FIRST_REVIEWS);

  return (
    <section aria-label={t('hub.detail.reviewsTitle')} style={{ padding: '8px 32px 28px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', marginBottom: '14px' }}>
        <h3 style={sectionTitle}>{t('hub.detail.reviewsTitle')}</h3>
        <button className="hub-action-btn" onClick={() => onRate(app)} style={{
          background: 'transparent', border: 'none', color: 'var(--hub-accent)', cursor: 'pointer', outline: 'none', fontSize: '0.85rem', fontWeight: 500,
        }}>
          ✎ {t('hub.detail.writeReview')}
        </button>
      </div>

      {!rated && <FirstRating app={app} onRate={onRate} />}

      {rated && <div style={{ display: 'flex', alignItems: 'center', gap: '18px', marginBottom: '18px' }}>
        <span style={{ fontSize: '3rem', fontWeight: 700, lineHeight: 1, color: 'var(--text-primary)' }}>
          {formatAverage(app.rating as number, lang)}
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <Stars value={app.rating as number} size="1.05rem" />
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {`${t('hub.detail.outOf5')} · ${app.ratingCount === 1 ? t('hub.rate.oneRating') : `${app.ratingCount} ${t('hub.ratings')}`}`}
          </span>
        </div>
      </div>}

      {state.kind === 'loading' && <p style={muted}>{t('hub.detail.reviewsLoading')}</p>}
      {state.kind === 'error' && <p style={muted}>{t('hub.detail.reviewsError', { reason: state.error })}</p>}
      {/* Unrated apps already got the invitation above; a rated one with no text says so. */}
      {state.kind === 'data' && reviews.length === 0 && rated && <p style={muted}>{t('hub.detail.reviewsEmpty')}</p>}

      {shown.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {shown.map(r => (
            <article key={r.id} style={{
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '12px',
              padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span role="img" aria-label={t('hub.detail.starsAria', { n: r.stars })}><Stars value={r.stars} size="0.85rem" /></span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{relativeDate(r.updatedAt, lang) ?? ''}</span>
              </div>
              <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.text}</p>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 'auto' }}>{r.alias || r.author}</span>
            </article>
          ))}
        </div>
      )}

      {reviews.length > FIRST_REVIEWS && (
        <button className="hub-action-btn" onClick={() => setShowAll(s => !s)} style={{
          marginTop: '12px', background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '999px',
          padding: '7px 16px', color: 'var(--text-secondary)', cursor: 'pointer', outline: 'none', fontSize: '0.8rem',
        }}>
          {showAll ? t('hub.detail.showFewer') : t('hub.detail.showAllReviews', { n: reviews.length })}
        </button>
      )}
    </section>
  );
}

const sectionTitle = { margin: 0, fontSize: '1.15rem', fontWeight: 600, color: 'var(--text-primary)' } as const;
const muted = { margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' } as const;
