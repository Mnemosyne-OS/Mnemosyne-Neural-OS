// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FilmPage — one film, opened from the library (doc 244 §7).
 *
 *  - The header: back to the library (Escape too), the film's name, its
 *    collection, its "⋯" menu (pin, favourite, collection, put aside, join
 *    with another film, make the video shown a film of its own, delete).
 *  - One tab per video: flag (or shape, or own title), version, state.
 *  - Three steps for the video shown: Review, Prepare, Publish. The Review
 *    step stays mounted while another shows, so a comment being typed is
 *    never lost by a look at the thumbnail.
 *
 * @module widgets/review/FilmPage
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ReviewDetail } from './ReviewDetail';
import { ReviewDeleteDialog } from './ReviewDeleteDialog';
import { ReviewIcon } from './ReviewIcon';
import { PreparePanel } from './PreparePanel';
import { PublishBox } from './PublishBox';
import { FileShare, FilmMarks, FilmMenu, VideoPill, type FilmPatch, type ShareNote } from './FilmBits';
import type { VideoMarks } from './filmActions';
import { arrangeFilms, type Film, type FilmStep, type FilmVideo } from './reviewFilms';
import type { PanelCategory, PanelReview } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;
const STEPS: readonly FilmStep[] = ['review', 'prepare', 'publish'];

function typingIn(target: EventTarget): boolean {
  const tag = (target as HTMLElement).tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Picks the film this one joins: every other film, found by any of its titles. */
function JoinDialog({ film, films, t, onPick, onCancel }: {
  film: Film; films: readonly Film[]; t: T; onPick: (target: Film) => void; onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const others = arrangeFilms(films.filter((f) => f.key !== film.key), { pile: 'all' }, query)
    .concat(arrangeFilms(films.filter((f) => f.key !== film.key), { pile: 'aside' }, query));
  return (
    <div className="rv-modal-back" onClick={onCancel}>
      <div className="rv-modal hud" role="dialog" aria-modal="true" aria-label={t('review.menu.joinPick', { title: film.name })}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
        <h3 className="rv-title">{t('review.menu.joinPick', { title: film.name })}</h3>
        <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={t('review.list.search')} aria-label={t('review.list.search')} />
        <ul className="rv-join-list">
          {others.map((f) => (
            <li key={f.key}><button className="rv-link" onClick={() => onPick(f)}>{f.name}</button></li>
          ))}
          {others.length === 0 && <li className="lab">{t('review.list.none')}</li>}
        </ul>
        <div className="rv-row">
          <span className="rv-grow" />
          <button onClick={onCancel}>{t('review.cat.cancel')}</button>
        </div>
      </div>
    </div>
  );
}

/** What a film's page needs: the film, the video and step shown, and the calls that mark, join, split and delete. */
export interface FilmPageProps {
  film: Film;
  video: FilmVideo;
  step: FilmStep;
  /** Every film: the ones this film can join. */
  films: readonly Film[];
  categories: PanelCategory[];
  projectTitle: (id: string) => string;
  t: T;
  lang: string;
  onBack: () => void;
  onVideo: (root: string) => void;
  onStep: (step: FilmStep) => void;
  onMark: (film: Film, patch: FilmPatch) => Promise<boolean>;
  onMarkVideo: (video: FilmVideo, marks: VideoMarks) => Promise<boolean>;
  onNewCollection: (film: Film, name: string) => Promise<boolean>;
  onJoin: (film: Film, target: Film) => Promise<boolean>;
  onSplit: (film: Film, video: FilmVideo) => Promise<boolean>;
  onDeleted: (ids: string[]) => void;
  onEncode: (review: PanelReview) => void;
  mkey: string | null;
  /** A root main rewrote (a new thumbnail): the window shows it at once. */
  onUpsert: (review: PanelReview) => void;
  /** What the last mark could not do, already worded. */
  error: string | null;
}

/**
 * One film (doc 244 §7): a tab per video, three steps (review, prepare,
 * publish). The review step stays mounted while hidden, so a half-written
 * note survives a look at another step. Escape goes back to the library.
 */
export function FilmPage(p: FilmPageProps) {
  const { film, video, step, t, lang, categories, projectTitle } = p;
  const [joining, setJoining] = useState(false);
  const [deleting, setDeleting] = useState<'film' | 'video' | null>(null);
  /** What the last share from the header said (copied, or why not). */
  const [share, setShare] = useState<ShareNote>({ ok: null, error: null });
  // Where the shown video is and whether it plays: a tab to another language
  // takes the new one at that moment, playing if it played (Tony, 2026-11-17:
  // switch fast between the languages of a film, near or from afar).
  const playhead = useRef<{ root: string; seconds: number; playing: boolean } | null>(null);
  const carried = playhead.current && playhead.current.root !== video.root ? playhead.current : null;
  const collection = useMemo(() => {
    const c = film.collection;
    if (!c) return null;
    return c.kind === 'category' ? categories.find((x) => x.id === c.id)?.name ?? null : projectTitle(c.id);
  }, [film.collection, categories, projectTitle]);
  const several = film.videos.length > 1;
  const onKeys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape' || joining || deleting || typingIn(e.target)) return;
    e.preventDefault();
    p.onBack();
  };
  const head = video.head;

  return (
    <div className="rv-page" onKeyDown={onKeys}>
      <header className="rv-page-head rv-row">
        <button className="rv-icon" onClick={p.onBack} aria-label={t('review.film.back')} title={t('review.film.back')}>
          <ReviewIcon name="back" />
        </button>
        <h2 className="rv-page-title" title={film.name}>{film.name}</h2>
        {collection && <span className="lab rv-page-collection">{collection}</span>}
        <span className="rv-grow" />
        {/* The video shown, in every step: its folder, a copy, a drag into a conversation. */}
        <FileShare id={head.id} t={t} disabled={head.missing === true} onNote={setShare} />
        <FilmMarks film={film} t={t} onMark={(patch) => void p.onMark(film, patch)} onDeleteFilm={() => setDeleting('film')} />
        <FilmMenu film={film} t={t} categories={p.categories}
          onMark={(patch) => void p.onMark(film, patch)}
          onNewCollection={(name) => p.onNewCollection(film, name)}
          onJoin={() => setJoining(true)}
          {...(several ? { onSplit: () => void p.onSplit(film, video), onDeleteVideo: () => setDeleting('video') } : {})} />
      </header>
      {p.error && <p className="rv-error rv-notice" role="alert">{p.error}</p>}
      {share.ok && <p className="lab rv-ok rv-notice" role="status">{share.ok}</p>}
      {share.error && <p className="rv-error rv-notice" role="alert">{share.error}</p>}

      <div role="tablist" aria-label={t('review.film.videos')} className="rv-video-tabs">
        {film.videos.map((v) => (
          <VideoPill key={v.root} video={v} role="tab" chosen={v.root === video.root}
            label={film.labels.get(v.root) ?? { lang: v.lang, format: null, index: null, title: null }}
            t={t} uiLang={lang} onClick={() => p.onVideo(v.root)} />
        ))}
      </div>

      <div role="group" aria-label={t('review.steps')} className="segmented rv-step-bar">
        {STEPS.map((s, i) => (
          <button key={s} className={step === s ? 'chosen' : ''} aria-pressed={step === s} onClick={() => p.onStep(s)}>
            {i + 1} · {t(`review.step.${s}`)}
          </button>
        ))}
      </div>

      <div className="rv-page-body">
        {/* Both panels start again with the video and share one parent, so each key
            names its step. Keyed by the root alone, React met one key twice (journal,
            2026-11-17), and a tab to another language from Prepare kept the previous
            video's Review step in the page, hidden, with its video element, until the
            page was closed. */}
        <ReviewDetail key={`review:${video.root}`} chain={video.versions} t={t} active={step === 'review'}
          {...(carried ? { startAt: carried.seconds, autoPlay: carried.playing } : {})}
          onPlayhead={(seconds, playing) => { playhead.current = { root: video.root, seconds, playing }; }} />
        {step === 'prepare' && (
          <PreparePanel key={`prepare:${video.root}`} video={video} t={t} lang={lang} mkey={p.mkey} onReview={p.onUpsert}
            onMarkVideo={(marks) => p.onMarkVideo(video, marks)} onEncode={p.onEncode} />
        )}
        {step === 'publish' && (
          <div className="rv-prepare">
            {head.state === 'approved'
              ? <PublishBox key={head.id} review={head} root={video.first} platforms={video.platforms} t={t} />
              : <p className="lab rv-pad">{t('review.publish.notApproved')}</p>}
          </div>
        )}
      </div>

      {joining && (
        <JoinDialog film={film} films={p.films} t={t} onCancel={() => setJoining(false)}
          onPick={(target) => { setJoining(false); void p.onJoin(film, target); }} />
      )}
      {deleting && (
        <ReviewDeleteDialog
          chain={deleting === 'film'
            ? film.videos.flatMap((v) => [...v.versions, ...v.proposalVersions])
            : [...video.versions, ...video.proposalVersions]}
          title={deleting === 'film' ? film.name : head.title} t={t}
          onCancel={() => setDeleting(null)}
          onDeleted={(ids) => { setDeleting(null); p.onDeleted(ids); }} />
      )}
    </div>
  );
}
