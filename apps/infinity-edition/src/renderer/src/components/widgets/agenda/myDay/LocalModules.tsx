// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModules — two modules of the My Day screen that read the person's own
 * things (doc 282 §4.2, §5.4):
 *   - `films`: the films with a planned publication day (set in the Films
 *     window, doc 200), soonest first, with their stage; a film already
 *     published is left out;
 *   - `newsletter`: the newest letters of one sender, envelopes only, through
 *     the mail door (read-only, nothing marked as read).
 *
 * Three states each: reading, refused (the reason said), the list.
 *
 * @module widgets/agenda/myDay/LocalModules
 */
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { FrozenModule, KeptItem, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import ItemRow from './ItemRow';
import ModuleFrame, { type FrameActions } from './ModuleFrame';
import type { Gestures } from './WatchModule';

type Load<D> = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; data: D };

/** The mail door's IMAP deadline is 15 s; this only guards a bridge that never answers. */
const MAIL_TIMEOUT_MS = 25_000;

interface FilmRow { id: string; title: string; publishAt?: string; stage: string | null; present: boolean }

/** A film that has a publication day. */
type DatedFilm = FilmRow & { publishAt: string };
/** Films with a day, not yet published, soonest first. Pure. */
export function filmsToPublish(rows: readonly FilmRow[]): DatedFilm[] {
  return rows
    .filter((r): r is DatedFilm => Boolean(r.publishAt) && r.stage !== 'published')
    .sort((a, b) => a.publishAt.localeCompare(b.publishAt));
}

export function FilmsModule({ module, frame, first, last, report }: {
  module: MyDayModule; frame: FrameActions; first: boolean; last: boolean; report: (f: FrozenModule) => void;
}) {
  const { t, lang } = useI18n();
  const [load, setLoad] = useState<Load<DatedFilm[]>>({ state: 'reading' });
  const title = t('myDay.mod.films');

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.filmProject.list(), 'filmProject.list')
      .then((res) => {
        if (!alive) return;
        if (res?.success && res.data) setLoad({ state: 'ready', data: filmsToPublish(res.data as FilmRow[]) });
        else setLoad({ state: 'error', error: res?.error ?? 'NO_ANSWER' });
      })
      .catch((err: unknown) => {
        console.warn('[MY-DAY] films not read:', err instanceof Error ? err.message : err);
        if (alive) setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, []);

  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' });
  const stage = (s: string | null) => (s ? t(`films.step.${s}`) : t('myDay.films.noStage'));

  useEffect(() => {
    if (load.state !== 'ready') return;
    report({ id: module.id, type: module.type, title, lines: load.data.map((f) => ({ text: f.title, note: `${day(f.publishAt)} · ${stage(f.stage)}` })) });
  // `day` and `stage` only read `lang` and `t`, both in the list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, module.id, module.type, title, report, lang, t]);

  return (
    <ModuleFrame module={module} title={title} count={load.state === 'ready' && load.data.length ? String(load.data.length) : null} frame={frame} first={first} last={last}>
      {load.state === 'reading' && <p className="my-day-note">{t('myDay.reading')}</p>}
      {load.state === 'error' && <p className="my-day-error" data-testid="my-day-films-error">{t('myDay.films.error', { error: load.error })}</p>}
      {load.state === 'ready' && load.data.length === 0 && <p className="my-day-note" data-testid="my-day-films-empty">{t('myDay.films.empty')}</p>}
      {load.state === 'ready' && load.data.length > 0 && (
        <ul className="my-day-items">
          {load.data.map((f) => (
            <li key={f.id} className="my-day-row" data-testid="my-day-film">
              <span className="my-day-row-title is-plain">{f.title}</span>
              <div className="my-day-row-meta">{day(f.publishAt)} · {stage(f.stage)}{f.present ? '' : ` · ${t('myDay.films.missing')}`}</div>
            </li>
          ))}
        </ul>
      )}
    </ModuleFrame>
  );
}

interface Letter { uid: number; subject: string; date: string | null }

export function NewsletterModule({ module, frame, first, last, report, gestures }: {
  module: MyDayModule; frame: FrameActions; first: boolean; last: boolean; report: (f: FrozenModule) => void; gestures: Gestures;
}) {
  const { t } = useI18n();
  const from = module.config.from ?? '';
  const [load, setLoad] = useState<Load<Letter[]>>({ state: 'reading' });
  const title = t('myDay.mod.newsletterTitle', { from });

  const read = useCallback(() => {
    let alive = true;
    setLoad({ state: 'reading' });
    withIpcTimeout(window.mnemo.mail.newsletterPeek({ from }), 'mail.newsletterPeek', MAIL_TIMEOUT_MS)
      .then((res) => {
        if (!alive) return;
        if (res?.success && res.data) setLoad({ state: 'ready', data: res.data });
        else setLoad({ state: 'error', error: res?.error ?? 'NO_ANSWER' });
      })
      .catch((err: unknown) => {
        console.warn('[MY-DAY] letters not read:', err instanceof Error ? err.message : err);
        if (alive) setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, [from]);

  useEffect(() => read(), [read]);

  useEffect(() => {
    if (load.state !== 'ready') return;
    report({ id: module.id, type: module.type, title, lines: load.data.map((l) => ({ text: l.subject || t('briefing.item.mailNoSubject'), key: `mail:${from}|${l.uid}` })) });
  }, [load, module.id, module.type, title, report, from, t]);

  const kept = (l: Letter): Omit<KeptItem, 'at'> => ({
    key: `mail:${from}|${l.uid}`, title: l.subject || t('briefing.item.mailNoSubject'), source: from,
    ...(l.date ? { published: l.date } : {}),
  });

  return (
    <ModuleFrame module={module} title={title} count={load.state === 'ready' && load.data.length ? String(load.data.length) : null}
      frame={frame} first={first} last={last}
      actions={(
        <button type="button" className="my-day-icon-btn" aria-label={t('myDay.refresh')} title={t('myDay.refresh')} onClick={() => { read(); }}>
          <RefreshCw size={16} aria-hidden="true" />
        </button>
      )}>
      {load.state === 'reading' && <p className="my-day-note">{t('myDay.reading')}</p>}
      {load.state === 'error' && (
        <p className="my-day-error" data-testid="my-day-letters-error">
          {load.error === 'NOT_CONFIGURED' || load.error === 'NO_PASSWORD' ? t('myDay.letters.noMail') : t('myDay.letters.error', { error: load.error })}
        </p>
      )}
      {load.state === 'ready' && load.data.length === 0 && <p className="my-day-note" data-testid="my-day-letters-empty">{t('myDay.letters.empty')}</p>}
      {load.state === 'ready' && load.data.length > 0 && (
        <ul className="my-day-items">
          {load.data.map((l) => {
            const k = kept(l);
            return (
              <ItemRow key={l.uid} itemKey={k.key} title={k.title} when={l.date ?? undefined}
                starred={gestures.starred.has(k.key)} onStar={() => gestures.star(k, !gestures.starred.has(k.key))} />
            );
          })}
        </ul>
      )}
    </ModuleFrame>
  );
}
