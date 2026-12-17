// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ItemRow — one element of the watch on the My Day screen (doc 282 §3.3, §8):
 * its picture and two lines of the summary the source gave (doc 282 §19),
 * its title (opened in the capture browser, doc 172), its source and date, a « nouveau »
 * mark, the verdict with its exact quote, and ♡ / ★.
 *
 * @module widgets/agenda/myDay/ItemRow
 */
import { Heart, Star } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { Verdict } from './judgeModel';
import { useFeedImage } from './feedImages';

/**
 * The article's picture in a fixed box, so the list does not jump when it
 * arrives. A picture that did not come takes its box away.
 */
export function FeedThumb({ url }: { url: string }) {
  const data = useFeedImage(url);
  if (data === null) return null;
  return (
    <span className="my-day-thumb" data-testid="my-day-thumb" aria-hidden="true">
      {data && <img src={data} alt="" draggable={false} />}
    </span>
  );
}

/** Opens a link in the capture browser; a failure is said in the log, never thrown at the row. */
export function openLink(url: string): void {
  withIpcTimeout(window.mnemo.capture.browserOpen({ url }), 'capture.browserOpen')
    .then((res) => { if (res && (res as { success?: boolean }).success === false) console.warn('[MY-DAY] link not opened:', (res as { error?: string }).error); })
    .catch((err: unknown) => console.warn('[MY-DAY] link not opened:', err instanceof Error ? err.message : err));
}

export default function ItemRow({ itemKey, title, link, image, summary, meta, when, isNew, verdict, liked, starred, onLike, onStar, extra }: {
  itemKey: string;
  title: string;
  link?: string;
  /** The source's own summary, plain text; cut to two lines on screen, whole in the tooltip. */
  summary?: string;
  /** The article's picture address; its bytes come through main (feedImages). */
  image?: string;
  /** Source, variants, price…: one muted line. */
  meta?: string;
  when?: string;
  isNew?: boolean;
  verdict?: Verdict;
  liked?: boolean;
  starred?: boolean;
  /** Absent on a frozen day for ♡ (a signal of today), present for ★. */
  onLike?: () => void;
  onStar?: () => void;
  extra?: string;
}) {
  const { t, lang } = useI18n();
  const date = when ? new Date(when) : null;
  const dateText = date && Number.isFinite(date.getTime())
    ? date.toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null;
  return (
    <li className={`my-day-row${image ? ' has-thumb' : ''}`} data-testid="my-day-row" data-key={itemKey}>
      {image && <FeedThumb url={image} />}
      <div className="my-day-row-main">
        {link
          ? <button type="button" className="my-day-row-title" onClick={() => openLink(link)} title={link}>{title}</button>
          : <span className="my-day-row-title is-plain">{title}</span>}
        {isNew && <span className="my-day-new" data-testid="my-day-new">{t('myDay.new')}</span>}
      </div>
      {summary && summary !== title && (
        <p className="my-day-row-summary" data-testid="my-day-row-summary" title={summary}>{summary}</p>
      )}
      {(meta || dateText) && (
        <div className="my-day-row-meta">{[meta, dateText].filter(Boolean).join(' · ')}</div>
      )}
      {extra && <div className="my-day-row-meta">{extra}</div>}
      {verdict?.kind === 'touche' && (
        <div className="my-day-verdict" data-testid="my-day-verdict">
          {t('myDay.verdict.touches', { topic: verdict.topic })} « {verdict.quote} »
        </div>
      )}
      {verdict?.kind === 'unverified' && (
        <div className="my-day-row-meta" data-testid="my-day-unverified">{t('myDay.verdict.unverified', { reason: verdict.reason })}</div>
      )}
      <div className="my-day-row-gestures">
        {onLike && (
          <button type="button" className={`my-day-icon-btn${liked ? ' is-on' : ''}`} aria-pressed={!!liked}
            aria-label={t('myDay.like')} title={t('myDay.like')} data-testid="my-day-like" onClick={onLike}>
            <Heart size={14} aria-hidden="true" fill={liked ? 'currentColor' : 'none'} />
          </button>
        )}
        {onStar && (
          <button type="button" className={`my-day-icon-btn${starred ? ' is-on' : ''}`} aria-pressed={!!starred}
            aria-label={t('myDay.star')} title={t('myDay.star')} data-testid="my-day-star" onClick={onStar}>
            <Star size={14} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    </li>
  );
}
