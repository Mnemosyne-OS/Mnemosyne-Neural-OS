// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FilmProjectsWidget — the Films window (doc 200): every registered film
 * folder, and for the one chosen, where each piece stands.
 *
 *  - The list and the board are read from main (`filmProject:list` / `get`),
 *    every call under a 15 s deadline; each has its three states (rule 11).
 *  - A film is added with the folder picker main opens: the path never comes
 *    from this window.
 *  - The board refreshes on demand: a film is made in a terminal, there is no
 *    event to follow, and a poll would hash pictures for nothing.
 *
 * @module widgets/FilmProjectsWidget
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withDeadline } from './review/reviewPanelModel';
import { FilmBoard } from './films/FilmBoard';
import './films/films.css';
import type { FilmProjectRow as FilmProjectListRow } from '../../../../shared/filmProject/filmStatus';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; list: FilmProjectListRow[] };

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The Films window of the board. */
export default function FilmProjectsWidget(props: Props) {
  const { t } = useI18n();
  const [load, setLoad] = useState<Load>({ state: 'reading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const refresh = useCallback(async () => {
    try {
      const res = await withDeadline(window.mnemo.filmProject.list());
      if (!res.success || !res.data) setLoad({ state: 'error', error: res.error ?? 'UNKNOWN' });
      else setLoad({ state: 'ready', list: res.data });
    } catch (err) {
      setLoad({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const list = useMemo(() => (load.state === 'ready' ? load.list : []), [load]);
  useEffect(() => {
    if (selected === null && list[0]) setSelected(list[0].id);
  }, [selected, list]);

  // No deadline on the picker: it stays open as long as the person is choosing.
  const add = async () => {
    setAdding({ busy: true, error: null });
    try {
      const res = await window.mnemo.filmProject.add();
      if (res.success && res.data) {
        setSelected(res.data.project.id);
        await refresh();
        setAdding({ busy: false, error: null });
      } else setAdding({ busy: false, error: res.error === 'CANCELLED' ? null : res.error ?? 'UNKNOWN' });
    } catch (err) {
      setAdding({ busy: false, error: errorOf(err) });
    }
  };

  const current = list.find((p) => p.id === selected) ?? null;

  return (
    <WidgetShell {...props} icon="🎞" title={t('films.title').toUpperCase()} initW={1240} initH={800} minW={460} minH={420} canMaximize>
      <div className="fp-root">
        <header className="fp-top">
          <button className="primary" disabled={adding.busy} onClick={() => void add()}>{adding.busy ? t('films.adding') : t('films.add')}</button>
          {adding.error && (
            <span className="fp-error" role="alert">
              {adding.error === 'NOT_A_FILM' ? t('films.notAFilm') : t('films.addFailed', { error: adding.error })}
            </span>
          )}
        </header>

        {load.state === 'reading' && <p className="lab fp-pad">{t('films.loading')}</p>}
        {load.state === 'error' && (
          <p className="fp-pad fp-error" role="alert">{t('films.error', { error: load.error })}
            <button onClick={() => void refresh()}>{t('films.retry')}</button>
          </p>
        )}
        {load.state === 'ready' && list.length === 0 && <p className="fp-pad fp-muted">{t('films.empty')}</p>}

        {load.state === 'ready' && list.length > 0 && (
          <div className="fp-body">
            <nav className="fp-list" aria-label={t('films.listLabel')}>
              {list.map((p) => (
                <button key={p.id} className={`fp-item hud${p.id === current?.id ? ' chosen' : ''}`} onClick={() => setSelected(p.id)}>
                  <span className="fp-item-title">{p.title}</span>
                  {!p.present && <span className="lab fp-fault">{t('films.missingDir')}</span>}
                  {p.present && p.stage && <span className="lab">{t(`films.step.${p.stage}`)}</span>}
                  {p.faults > 0 && <span className="lab fp-fault">{t('films.faults', { count: p.faults })}</span>}
                </button>
              ))}
            </nav>
            {current && <FilmBoard key={current.id} project={current} t={t} onChanged={() => void refresh()} />}
          </div>
        )}
      </div>
    </WidgetShell>
  );
}
