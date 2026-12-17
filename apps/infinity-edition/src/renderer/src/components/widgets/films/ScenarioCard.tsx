// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * films/ScenarioCard — a film's shooting script on its board (doc 200 §14).
 *
 *  - Parts → sequences → shots, read by main from `scenario.json`. Unfiltered,
 *    the totals are main's; under a filter they are summed here from the shots
 *    shown, so « Caméra » says how many camera shots there are and how long.
 *  - The filter by kind IS the shooting list: « Caméra » shows every shot to
 *    film with the camera, in order. No second file to keep in step.
 *  - A length that is not written shows `—`, and the shots without one are
 *    counted apart: never a made-up 0.
 *
 * @module widgets/films/ScenarioCard
 */
import { useState } from 'react';
import { SHOT_KINDS, shotsOfKind, type ScenarioRead, type ScenarioShot, type ScenarioSpan, type ShotKind } from '../../../../../shared/filmProject/scenario';
import { length, lengthSpan } from './filmBoardModel';

type T = (key: string, params?: Record<string, string | number>) => string;
type Filter = 'all' | ShotKind;

const TODO_MARK = { done: '✓', todo: '○', risk: '!' } as const;

/** What the shots shown add up to: the same rule as main, unknown lengths kept apart. */
function spanOf(list: ScenarioShot[]): ScenarioSpan {
  const known = list.filter((x) => x.min !== null);
  return {
    min: known.length ? known.reduce((n, x) => n + (x.min ?? 0), 0) : null,
    max: known.length ? known.reduce((n, x) => n + (x.max ?? 0), 0) : null,
    unknown: list.length - known.length,
    shots: list.length,
  };
}

/** The scenario card, or why its file was refused. */
export function ScenarioCard({ read, t }: { read: ScenarioRead; t: T }) {
  const [filter, setFilter] = useState<Filter>('all');

  if (!read.ok) {
    return (
      <section className="fp-card hud" aria-label={t('films.scenario.label')}>
        <span className="lab">{t('films.scenario.label')}</span>
        <p className="fp-fault" role="alert">
          {read.where ? t('films.scenario.refused', { error: read.error, where: read.where }) : t('films.scenario.refusedAnywhere', { error: read.error })}
        </p>
      </section>
    );
  }

  const s = read.scenario;
  const shown = (kinds: ShotKind[]) => filter === 'all' || kinds.includes(filter);
  const parts = s.parts.map((p) => {
    const seqs = p.sequences.map((q) => {
      const list = q.list.filter((x) => shown(x.kinds));
      return { q, list, span: filter === 'all' ? q : spanOf(list) };
    });
    const span = filter === 'all' ? p : spanOf(seqs.flatMap((x) => x.list));
    return { p, seqs: seqs.filter((x) => x.list.length > 0), span };
  });
  const total = filter === 'all' ? s : spanOf(parts.flatMap((x) => x.seqs.flatMap((q) => q.list)));

  return (
    <section className="fp-card hud fp-sc" aria-label={t('films.scenario.label')}>
      <div className="fp-card-head">
        <span className="lab">{t('films.scenario.title', { count: total.shots, span: lengthSpan(total.min, total.max) })}</span>
        <div className="fp-row" role="group" aria-label={t('films.scenario.filterLabel')}>
          {(['all', ...SHOT_KINDS] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'chosen' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`films.scenario.kind.${f}`)} · {f === 'all' ? s.shots : shotsOfKind(s, [f]).length}
            </button>
          ))}
        </div>
      </div>
      {total.unknown > 0 && <p className="fp-muted">{t('films.scenario.unknown', { count: total.unknown })}</p>}
      {total.shots === 0 && filter !== 'all' && <p className="fp-muted">{t('films.scenario.none')}</p>}

      {parts.map(({ p, seqs, span }) => {
        // Under a filter, a part with nothing of that kind is left out; unfiltered, every part shows.
        if (!seqs.length && filter !== 'all') return null;
        return (
          <details key={p.id} className="fp-sc-part" open>
            <summary>
              <span className="fp-sc-part-title">{p.title}</span>
              <span className="lab">{t('films.scenario.shots', { count: span.shots })} · {lengthSpan(span.min, span.max)}</span>
            </summary>
            {p.note && <p className="fp-muted">{p.note}</p>}
            {!seqs.length && <p className="fp-muted">{t('films.scenario.noShots')}</p>}
            {seqs.map(({ q, list, span: qs }) => (
              <div key={q.title} className="fp-sc-seq">
                <div className="fp-sc-seq-head">
                  <span className="fp-sc-seq-title">{q.title}</span>
                  <span className="lab">{lengthSpan(qs.min, qs.max)}</span>
                </div>
                {q.music && <p className="fp-muted">{t('films.scenario.music', { text: q.music })}</p>}
                {q.note && <p className="fp-muted">{q.note}</p>}
                <ol className="fp-sc-shots">
                  {list.map((x) => (
                    <li key={x.n} className="fp-sc-shot">
                      <span className="fp-tc">{x.n} · {length(x.start)}</span>
                      <span className="fp-sc-kinds">
                        {x.kinds.map((k) => <span key={k} className={`fp-sc-kind fp-sc-${k}`}>{t(`films.scenario.kind.${k}`)}</span>)}
                        <span className="lab">{lengthSpan(x.min, x.max)}</span>
                      </span>
                      <div className="fp-line-body">
                        {x.image && <p className="fp-line-text">{x.image}</p>}
                        {x.lines.map((l, i) => (
                          <p key={i} className="fp-sc-say"><strong>{t('films.scenario.sayer', { who: l.who })}</strong> {l.text}</p>
                        ))}
                        {x.note && <p className="fp-muted">{x.note}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </details>
        );
      })}

      {s.todo.length > 0 && (
        <div className="fp-sc-todo">
          <span className="lab">{t('films.scenario.todo')}</span>
          <ul className="fp-checks">
            {s.todo.map((x, i) => (
              <li key={i} className={`fp-check fp-sc-todo-${x.state}`}>
                <span className="fp-mark" aria-hidden>{TODO_MARK[x.state]}</span>
                <span>{x.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
