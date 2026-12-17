// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SourcesPanel — every source of the My Day screen in one list (doc 282 §5.2):
 * its name, its last read and error, a removal, and how often the sources are
 * read. Opened from the header's feed icon.
 *
 * The cold review of 2026-12-01 found that a source could never leave: a feed
 * imported from OPML, or one whose module was removed, stayed read every hour,
 * and at 40 sources every add was refused for good.
 *
 * @module widgets/agenda/myDay/SourcesPanel
 */
import { Trash2 } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { reloadFeeds, type FeedsView } from './myDayClient';

/** The intervals offered, in minutes; main clamps anything else to 30 min – 24 h. */
const INTERVALS = [30, 60, 180, 360, 1440];

export default function SourcesPanel({ feeds, onError }: { feeds: FeedsView; onError: (message: string | null) => void }) {
  const { t, lang } = useI18n();

  const remove = async (id: string) => {
    try {
      const res = await withIpcTimeout(window.mnemo.myDay.feedRemove(id), 'myDay.feedRemove');
      onError(res?.success ? null : t('myDay.feedSources.removeFailed', { error: res?.error ?? 'NO_ANSWER' }));
      await reloadFeeds();
    } catch (err) {
      onError(t('myDay.feedSources.removeFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  const changeInterval = async (min: number) => {
    try {
      const res = await withIpcTimeout(window.mnemo.myDay.feedInterval(min), 'myDay.feedInterval');
      onError(res?.success ? null : t('myDay.feedSources.intervalFailed', { error: res?.error ?? 'NO_ANSWER' }));
      await reloadFeeds();
    } catch (err) {
      onError(t('myDay.feedSources.intervalFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  return (
    <section className="my-day-card my-day-card-full" data-testid="my-day-sources">
      <header className="my-day-card-head">
        <h2 className="my-day-source">{t('myDay.feedSources.title')}</h2>
        <span className="my-day-count">{t('myDay.feedSources.count', { count: feeds.sources.length, max: 40 })}</span>
      </header>
      <div className="my-day-tiles" role="radiogroup" aria-label={t('myDay.feedSources.every')}>
        <span className="my-day-more">{t('myDay.feedSources.every')}</span>
        {INTERVALS.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={feeds.intervalMin === m}
            className={`my-day-tile${feeds.intervalMin === m ? ' chosen' : ''}`} data-testid={`my-day-interval-${m}`}
            onClick={() => { void changeInterval(m); }}>
            {m < 60 ? t('myDay.feedSources.minutes', { count: m }) : t('myDay.feedSources.hours', { count: m / 60 })}
          </button>
        ))}
      </div>
      {feeds.sources.length === 0 && <p className="my-day-note">{t('myDay.noFeeds')}</p>}
      <ul className="my-day-items">
        {feeds.sources.map((s) => {
          const st = feeds.status[s.id];
          return (
            <li key={s.id} className="my-day-row" data-testid="my-day-source-row">
              <span className="my-day-row-title is-plain">{s.label}</span>
              <div className="my-day-row-meta">{s.url}</div>
              <div className="my-day-row-meta">
                {t('myDay.feedSources.lastRead', { when: when(st?.lastOkAt) })}
                {st?.lastError ? ` · ${t('myDay.sourceError', { error: st.lastError })}` : ''}
              </div>
              <div className="my-day-row-gestures">
                <button type="button" className="my-day-icon-btn" aria-label={t('myDay.feedSources.remove')} title={t('myDay.feedSources.remove')}
                  data-testid="my-day-source-remove" onClick={() => { void remove(s.id); }}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
