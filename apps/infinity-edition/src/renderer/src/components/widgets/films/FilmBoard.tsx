// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * films/FilmBoard — one film's board (doc 200): the steps, each piece with its
 * state and the checks behind it, the lines with their timing and their take,
 * the soundtrack, the pictures with their origin and cost, the stills, and
 * the shooting script when the folder has a `scenario.json` (doc 200 §14).
 *
 *  - Pictures and sounds play through `mnemo-media://` with the session key;
 *    main serves only files inside a registered film folder.
 *  - A check that did not run says so (`?`), never ✓ nor ✗.
 *  - The reviews are the ones opened with this film's `project` (doc 200 §9).
 *  - Whisper runs on the GPU: only when the person presses its button, which says so.
 *  - Where a picture comes from is the person's to say (own, licensed), written
 *    in the film's project.json; a generated one is found by main, not stated.
 *
 * @module widgets/films/FilmBoard
 */
import { useCallback, useEffect, useState } from 'react';
import { mediaUrl, thumbUrl } from '../explorer/explorerView';
import { mediaKey, withDeadline } from '../review/reviewPanelModel';
import { baseName, checkKey, clock, scenarioOnly, stepStates, usd } from './filmBoardModel';
import { ScenarioCard } from './ScenarioCard';
import { MATCH_THRESHOLD } from '../../../../../shared/filmProject/filmStatus';
import type { FilmStatus as FilmStatusView } from '../../../../../shared/filmProject/filmStatus';
import type { FilmProjectRow as FilmProjectListRow } from '../../../../../shared/filmProject/filmStatus';
import type { UnlinkedReview } from '../../../../../shared/types/filmProject/filmProjectData';

type T = (key: string, params?: Record<string, string | number>) => string;
type Load = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; status: FilmStatusView; unlinked: UnlinkedReview[] };

const MARK = { true: '✓', false: '✗', null: '?' } as const;

/** One film's board. */
export function FilmBoard({ project, t, onChanged }: { project: FilmProjectListRow; t: T; onChanged: () => void }) {
  const [load, setLoad] = useState<Load>({ state: 'reading' });
  const [mkey, setMkey] = useState<string | null>(null);
  const [voice, setVoice] = useState<{ busy: boolean; error: string | null; failed: string[] }>({ busy: false, error: null, failed: [] });
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Doc 282 §12.2: the planned publication day, shown by « Mes films à publier » on the My Day screen.
  const setPublishDay = async (day: string) => {
    setPublishError(null);
    try {
      const res = await withDeadline(window.mnemo.filmProject.setPublishAt({ id: project.id, day: day || null }));
      if (!res.success) setPublishError(res.error ?? 'UNKNOWN');
      else onChanged();
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
    }
  };

  const read = useCallback(async () => {
    setLoad({ state: 'reading' });
    try {
      const res = await withDeadline(window.mnemo.filmProject.get({ id: project.id }));
      if (!res.success || !res.data) setLoad({ state: 'error', error: res.error ?? 'UNKNOWN' });
      else setLoad({ state: 'ready', status: res.data.status, unlinked: res.data.unlinked ?? [] });
    } catch (err) {
      setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, [project.id]);

  useEffect(() => {
    let live = true;
    void read();
    void mediaKey().then((k) => { if (live) setMkey(k); });
    return () => { live = false; };
  }, [read]);

  // Whisper on every take: no deadline under the time a long film takes (8 takes ≈ a minute), 10 min at most.
  const checkVoice = async () => {
    setVoice({ busy: true, error: null, failed: [] });
    try {
      const res = await withDeadline(window.mnemo.filmProject.checkVoice({ id: project.id }), 600_000);
      if (res.success && res.data) {
        const status = res.data.status;
        setLoad((cur) => ({ state: 'ready', status, unlinked: cur.state === 'ready' ? cur.unlinked : [] }));
        setVoice({ busy: false, error: null, failed: res.data.failed });
        onChanged();
      } else setVoice({ busy: false, error: res.error ?? 'UNKNOWN', failed: [] });
    } catch (err) {
      setVoice({ busy: false, error: err instanceof Error ? err.message : String(err), failed: [] });
    }
  };

  const setSource = async (rel: string, source: 'own' | 'licensed' | null) => {
    setSourceError(null);
    try {
      const res = await withDeadline(window.mnemo.filmProject.setSource({ id: project.id, rel, source }));
      if (res.success && res.data) {
        const status = res.data;
        setLoad((cur) => ({ state: 'ready', status, unlinked: cur.state === 'ready' ? cur.unlinked : [] }));
        onChanged();
      } else setSourceError(res.error ?? 'UNKNOWN');
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : String(err));
    }
  };

  const [linkError, setLinkError] = useState<string | null>(null);
  const link = async (reviewId: string) => {
    setLinkError(null);
    try {
      const res = await withDeadline(window.mnemo.filmProject.linkReview({ id: project.id, reviewId }));
      if (!res.success) setLinkError(res.error ?? 'UNKNOWN');
      else {
        await read();
        onChanged();
      }
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : String(err));
    }
  };

  if (load.state === 'reading') return <section className="fp-board"><p className="lab fp-pad">{t('films.reading')}</p></section>;
  if (load.state === 'error') {
    return (
      <section className="fp-board">
        <p className="fp-pad fp-error" role="alert">
          {load.error === 'MISSING_DIR' ? t('films.missingDirLong', { dir: project.dir }) : t('films.error', { error: load.error })}
          <button onClick={() => void read()}>{t('films.retry')}</button>
        </p>
      </section>
    );
  }

  const s = load.status;
  // A camera film: its scenario stands in for the avatar pipeline's pieces.
  const camera = scenarioOnly(s);
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en';
  // The mtime rides in the URL: a regenerated picture is never shown its old thumbnail.
  const thumb = (p: string, mtime: number | null) => (mkey ? thumbUrl(p, mkey, 240, mtime) : undefined);

  return (
    <section className="fp-board" aria-label={project.title}>
      <div className="fp-head">
        {/* The registry's title, the one the list shows beside it. */}
        <h2 className="fp-title">{project.title}</h2>
        <span className="lab fp-dir" title={s.dir}>{s.dir}</span>
        <button onClick={() => { void read(); onChanged(); }}>{t('films.refresh')}</button>
        <label className="lab fp-publish">
          {t('films.publishAt')}
          <input type="date" data-testid="fp-publish-at" value={project.publishAt ?? ''}
            onChange={(e) => { void setPublishDay(e.target.value); }} />
        </label>
        {publishError && <span className="lab" role="alert">{t('films.publishAtError', { error: publishError })}</span>}
      </div>

      {!camera && (<>
      <ol className="fp-steps" aria-label={t('films.stepsLabel')}>
        {stepStates(s.stage).map(({ step, at }) => (
          <li key={step} className={`fp-step fp-step-${at}`} aria-current={at === 'now' ? 'step' : undefined}>{t(`films.step.${step}`)}</li>
        ))}
      </ol>

      <div className="fp-pieces">
        {s.pieces.map((p) => (
          <article key={p.kind} className={`fp-piece hud fp-st-${p.state}`}>
            <header className="fp-piece-head">
              <span className="lab">{t(`films.piece.${p.kind}`)}</span>
              <span className={`fp-badge fp-st-${p.state}`}>{t(`films.state.${p.state}`)}</span>
            </header>
            {p.kind === 'reviews' && p.checks.length === 0 && <p className="fp-check fp-muted">{t('films.reviewsNone')}</p>}
            {p.checks.length > 0 && (
              <ul className="fp-checks">
                {p.checks.map((c) => (
                  <li key={c.code} className={`fp-check fp-ok-${String(c.ok)}`}>
                    <span className="fp-mark" aria-hidden>{MARK[String(c.ok) as keyof typeof MARK]}</span>
                    <span>{t(checkKey(c), c.params)}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
      </>)}

      {s.scenario && <ScenarioCard read={s.scenario} t={t} />}

      {!camera && (<>
      <div className="fp-two">
        <section className="fp-card hud" aria-label={t('films.soundtrack')}>
          <span className="lab">{t('films.soundtrack')}</span>
          {s.soundtrack ? (
            <>
              <p className="fp-line-text">{baseName(s.soundtrack.path)} · {clock(s.soundtrack.seconds)}</p>
              {mkey && <audio controls preload="none" src={mediaUrl(s.soundtrack.path, mkey)} />}
            </>
          ) : <p className="fp-muted">{t('films.state.missing')}</p>}
        </section>

        <section className="fp-card hud" aria-label={t('films.cost.title')}>
          <span className="lab">{t('films.cost.title')}</span>
          <p className="fp-cost">
            {s.cost.knownUsd === null ? t('films.cost.noneKnown') : t('films.cost.known', { usd: usd(s.cost.knownUsd, locale) })}
          </p>
          {s.cost.unknown > 0 && <p className="fp-muted">{t('films.cost.unknown', { count: s.cost.unknown })}</p>}
          {s.cost.voiceEngine && (
            <p className="fp-muted">
              {s.cost.voiceLocal ? t('films.cost.voiceLocal', { engine: s.cost.voiceEngine }) : t('films.cost.voiceUnknown', { engine: s.cost.voiceEngine })}
            </p>
          )}
          <p className="lab">{t('films.cost.keptOnly')}</p>
        </section>
      </div>

      <section className="fp-card hud" aria-label={t('films.lines.title', { count: s.lines.length })}>
        <div className="fp-card-head">
          <span className="lab">{t('films.lines.title', { count: s.lines.length })}</span>
          {s.lines.some((l) => l.take) && (
            <button disabled={voice.busy} onClick={() => void checkVoice()} title={t('films.voice.gpu')}>
              {voice.busy ? t('films.voice.busy') : t('films.voice.check')}
            </button>
          )}
        </div>
        {voice.error && (
          <p className="fp-error" role="alert">
            {voice.error === 'NO_MODEL' ? t('films.voice.noModel') : voice.error === 'BUSY' ? t('films.voice.alreadyBusy') : t('films.voice.failed', { error: voice.error })}
          </p>
        )}
        {voice.failed.length > 0 && <p className="fp-fault">{t('films.voice.someFailed', { ids: voice.failed.join(', ') })}</p>}
        {s.lines.length === 0 ? <p className="fp-muted">{t('films.lines.none')}</p> : (
          <ol className="fp-lines">
            {s.lines.map((l) => (
              <li key={l.id} className="fp-line">
                <span className="fp-tc">{l.id} · {clock(l.at)} → {clock(l.end)}</span>
                <div className="fp-line-body">
                  <p className="fp-line-text">{l.text}</p>
                  {l.say && <p className="fp-muted">{t('films.lines.say', { say: l.say })}</p>}
                  {l.heard && (
                    <p className={l.heard.match >= MATCH_THRESHOLD ? 'fp-ok-true' : 'fp-fault'}>
                      {t('films.lines.heard', { text: l.heard.text, pct: Math.round(l.heard.match * 100) })}
                    </p>
                  )}
                </div>
                <div className="fp-take">
                  {l.take ? (
                    <>
                      <span className="lab">{t('films.lines.take', { seconds: clock(l.takeSeconds) })}</span>
                      {mkey && <audio controls preload="none" src={mediaUrl(l.take, mkey)} aria-label={t('films.lines.play', { id: l.id })} />}
                    </>
                  ) : <span className="lab fp-fault">{t('films.lines.noTake')}</span>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      </>)}

      <section className="fp-card hud" aria-label={t('films.reviews.title', { count: s.reviews.length })}>
        <span className="lab">{t('films.reviews.title', { count: s.reviews.length })}</span>
        {s.reviews.length === 0 ? <p className="fp-muted">{t('films.reviews.none', { id: project.id })}</p> : (
          <ol className="fp-reviews">
            {[...s.reviews].reverse().map((r) => (
              <li key={r.id} className="fp-review">
                <div className="fp-row">
                  <span className={`fp-badge fp-rv-${r.state}`}>{t(`films.reviews.state.${r.state}`)}</span>
                  <span className="fp-line-text">V{r.version} · {r.title}</span>
                  <span className="lab">{new Date(r.createdAt).toLocaleString(locale)}</span>
                  {r.published && <span className="fp-badge fp-rv-approved">{t(`films.reviews.published.${r.published}`)}</span>}
                </div>
                {r.answers.length > 0 && (
                  <ul className="fp-answers">
                    {r.answers.map((a) => (
                      <li key={a.at}>
                        <span className="lab">{a.from === 'telegram' ? '📱' : '🖥️'} {a.verdict ? t(`films.reviews.verdict.${a.verdict}`) : t('films.reviews.comment')}</span>
                        {a.text && <span> {a.text}</span>}
                        {a.notes > 0 && <span className="fp-muted"> {t('films.reviews.notes', { count: a.notes })}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
        {linkError && <p className="fp-error" role="alert">{t('films.reviews.linkFailed', { error: linkError })}</p>}
        {load.unlinked.length > 0 && (
          <details className="fp-unlinked">
            <summary className="lab">{t('films.reviews.unlinked', { count: load.unlinked.length })}</summary>
            <ul className="fp-answers">
              {load.unlinked.map((r) => (
                <li key={r.id} className="fp-row">
                  <span className={`fp-badge fp-rv-${r.state}`}>{t(`films.reviews.state.${r.state}`)}</span>
                  <span>V{r.version} · {r.title}</span>
                  <span className="lab">{new Date(r.createdAt).toLocaleString(locale)}</span>
                  <button onClick={() => void link(r.id)}>{t('films.reviews.link')}</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {s.images.length > 0 && (
        <section className="fp-card hud" aria-label={t('films.images.title', { count: s.images.length })}>
          <span className="lab">{t('films.images.title', { count: s.images.length })}</span>
          {sourceError && <p className="fp-error" role="alert">{t('films.images.sourceFailed', { error: sourceError })}</p>}
          <div className="fp-thumbs">
            {s.images.map((i) => (
              <figure key={i.path} className="fp-thumb">
                {i.exists && thumb(i.path, i.mtime) ? <img src={thumb(i.path, i.mtime)} alt={i.label ?? i.rel} loading="lazy" /> : <div className="fp-placeholder">{t('films.images.toMake')}</div>}
                <figcaption>
                  <span className="fp-line-text">{i.label ?? i.rel}</span>
                  <span className="lab">{clock(i.at)} → {clock(i.end)}</span>
                  {i.exists && (
                    <span className={i.source === 'unknown' ? 'fp-fault' : 'fp-ok-true'}>
                      {t(`films.images.source.${i.source}`)}{i.note ? ` · ${i.note}` : ''}
                    </span>
                  )}
                  {i.exists && i.source !== 'generated' && (
                    <span className="fp-row" role="group" aria-label={t('films.images.sayOrigin')}>
                      <button className={i.source === 'own' ? 'chosen' : ''} aria-pressed={i.source === 'own'} onClick={() => void setSource(i.rel, i.source === 'own' ? null : 'own')}>{t('films.images.mine')}</button>
                      <button className={i.source === 'licensed' ? 'chosen' : ''} aria-pressed={i.source === 'licensed'} onClick={() => void setSource(i.rel, i.source === 'licensed' ? null : 'licensed')}>{t('films.images.licensed')}</button>
                    </span>
                  )}
                  {i.exists && i.source === 'generated' && (
                    <span className="lab">{i.usd === null ? t('films.images.costUnknown') : usd(i.usd, locale)}{i.model ? ` · ${i.model}` : ''}</span>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {s.stills.length > 0 && (
        <section className="fp-card hud" aria-label={t('films.stills', { count: s.stills.length })}>
          <span className="lab">{t('films.stills', { count: s.stills.length })}</span>
          <div className="fp-thumbs fp-stills">
            {s.stills.map((p) => (
              <figure key={p.path} className="fp-thumb">
                {thumb(p.path, p.mtime) && <img src={thumb(p.path, p.mtime)} alt={baseName(p.path)} loading="lazy" />}
                <figcaption className="lab">{baseName(p.path)}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
