// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CatalogPreview — the last articles of a known feed, shown in « + Module »
 * when its tile is clicked, before it is added (doc 282 §19).
 *
 * Read once by main (`myDay:feedPreview`) and kept nowhere but this session's
 * memory; a source already in the store answers from its stored articles.
 * Asked on a click, never on hover. A late answer for a tile clicked before
 * is dropped.
 *
 * @module widgets/agenda/myDay/CatalogPreview
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { FeedPreviewItem } from '../../../../../../shared/types/feeds/feedTypes';
import { FeedThumb, openLink } from './ItemRow';

type View = { status: 'loading' } | { status: 'error'; error: string } | { status: 'data'; items: FeedPreviewItem[] };

/** Previews read this session, by address: a second click asks nothing. */
const seen = new Map<string, FeedPreviewItem[]>();

export function resetCatalogPreviewForTests(): void { seen.clear(); }

export default function CatalogPreview({ url, label }: { url: string; label: string }) {
  const { t, lang } = useI18n();
  const [view, setView] = useState<View>(() => {
    const known = seen.get(url);
    return known ? { status: 'data', items: known } : { status: 'loading' };
  });

  useEffect(() => {
    const known = seen.get(url);
    if (known) { setView({ status: 'data', items: known }); return undefined; }
    let alive = true;
    setView({ status: 'loading' });
    withIpcTimeout(window.mnemo.myDay.feedPreview(url), 'myDay.feedPreview')
      .then((res) => {
        if (!alive) return;
        if (res?.success && res.data) { seen.set(url, res.data.items); setView({ status: 'data', items: res.data.items }); }
        else setView({ status: 'error', error: res?.error ?? 'NO_ANSWER' });
      })
      .catch((err: unknown) => { if (alive) setView({ status: 'error', error: err instanceof Error ? err.message : String(err) }); });
    return () => { alive = false; };
  }, [url]);

  const when = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && Number.isFinite(d.getTime()) ? d.toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  };

  return (
    <div className="my-day-catalog-preview" data-testid="my-day-catalog-preview" aria-live="polite">
      <span className="my-day-source">{t('myDay.catalog.preview', { name: label })}</span>
      {view.status === 'loading' && <p className="my-day-note" data-testid="my-day-preview-loading">{t('myDay.catalog.previewLoading')}</p>}
      {view.status === 'error' && <p className="my-day-error" data-testid="my-day-preview-error">{t('myDay.catalog.previewFailed', { error: view.error })}</p>}
      {view.status === 'data' && view.items.length === 0 && <p className="my-day-note">{t('myDay.catalog.previewEmpty')}</p>}
      {view.status === 'data' && view.items.length > 0 && (
        <ul className="my-day-items">
          {view.items.map((i) => (
            <li key={i.id} className={`my-day-row${i.image ? ' has-thumb' : ''}`} data-testid="my-day-preview-row">
              {i.image && <FeedThumb url={i.image} />}
              <div className="my-day-row-main">
                {i.link
                  ? <button type="button" className="my-day-row-title" onClick={() => { if (i.link) openLink(i.link); }} title={i.link}>{i.title}</button>
                  : <span className="my-day-row-title is-plain">{i.title}</span>}
              </div>
              {i.summary && i.summary !== i.title && <p className="my-day-row-summary" title={i.summary}>{i.summary}</p>}
              {when(i.published) && <div className="my-day-row-meta">{when(i.published)}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
