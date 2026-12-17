// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FilmLibrary — the review window's one view: every film as a card (doc 244 §6).
 *
 *  - At the top: the search, the piles with their counts (to review, in
 *    progress, ready, sent, all, put aside), favourites, the language chips,
 *    and two icons for the encoding queue and the setup.
 *  - A card is a FILM: its picture, its name, one pill per video (language,
 *    shape or own title, version, state), the platforms of its videos, how
 *    long ago it moved, and its "⋯" menu. A pill opens the film on that video.
 *  - Films are grouped by collection only when one exists: a category the
 *    person chose, else the project an agent gave. A card dropped on a
 *    category's title is sorted there (its own MIME, never taken by the
 *    board), and the menu does the same: a drag is never the only way.
 *  - The picture is the video's thumbnail (doc 244 §9), else the system's
 *    (`thumbUrl`); resting the pointer on it plays the film, muted (doc 196 §19).
 *
 * @module widgets/review/FilmLibrary
 */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { mediaUrl, thumbUrl } from '../explorer/explorerView';
import { dragCarries, REVIEW_FILM_MIME } from '../../../lib/mnemoImagesDrag';
import { ReviewDeleteDialog } from './ReviewDeleteDialog';
import { ReviewIcon } from './ReviewIcon';
import { LangFlag } from './LangFlag';
import { FileShare, FilmMarks, FilmMenu, LensRow, PlatformRow, VideoPill, type FilmPatch, type ShareNote } from './FilmBits';
import { categoryError } from './filmActions';
import {
  filmSections, PILES, relativeAge, type Film, type FilmCollection, type FilmLangFilter, type FilmVideo, type Pile,
} from './reviewFilms';
import { FILM_LANGS, isVideo, langName, withDeadline, type FilmLang, type PanelCategory } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;

/** How long the pointer rests on a picture before the film plays: a sweep across the wall plays nothing. */
const PREVIEW_DELAY_MS = 350;

/**
 * A film's picture: its main video's thumbnail when one was made, else the
 * system's; resting on it previews the film, muted. `quiet`: the film is in
 * the window's player, so no second copy of it plays beside it (doc 196 §22).
 */
function FilmPicture({ video, mkey, t, quiet }: { video: FilmVideo; mkey: string | null; t: T; quiet: boolean }) {
  const [hovered, setHovered] = useState(false);
  const [noThumb, setNoThumb] = useState(false);
  /** A thumbnail file that could not be shown: the system's picture of the film takes its place until another is set. */
  const [brokenThumb, setBrokenThumb] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const file = video.head.file;
  if (video.head.missing) return <span className="rv-thumb-none lab">{t('review.lib.missing')}</span>;
  if (!mkey) return <span className="rv-thumb-none lab">{t('review.noPlayer')}</span>;
  const playable = isVideo(file);
  const thumb = video.first.thumb && video.first.thumb.file !== brokenThumb ? video.first.thumb : undefined;
  const playing = hovered && !quiet && playable;
  const enter = () => {
    if (!playable) return;
    timer.current = window.setTimeout(() => setHovered(true), PREVIEW_DELAY_MS);
  };
  const leave = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHovered(false);
  };
  return (
    <span className="rv-thumb-in" onMouseEnter={enter} onMouseLeave={leave}>
      {!noThumb && (
        <img src={thumb ? mediaUrl(thumb.file, mkey) : thumbUrl(file, mkey, 384, null)} alt="" loading="lazy" draggable={false}
          onError={() => (thumb ? setBrokenThumb(thumb.file) : setNoThumb(true))} />
      )}
      {playing && <video className="rv-thumb-play" src={mediaUrl(file, mkey)} muted autoPlay loop playsInline />}
    </span>
  );
}

interface CardProps {
  film: Film;
  categories: readonly PanelCategory[];
  mkey: string | null;
  t: T;
  lang: string;
  now: number;
  playing: boolean;
  onOpen: (video?: FilmVideo) => void;
  /** Plays the video the card shows (the language whose flag was clicked). */
  onPlay: (video: FilmVideo) => void;
  onMark: (patch: FilmPatch) => void;
  onNewCollection: (name: string) => Promise<boolean>;
  onDelete: () => void;
  /** A share done or refused, said by the library. */
  onShareNote: (note: ShareNote) => void;
}

function FilmCard({ film, categories, mkey, t, lang, now, playing, onOpen, onPlay, onMark, onNewCollection, onDelete, onShareNote }: CardProps) {
  const visible = film.videos.filter((v) => !v.aside || film.aside);
  // A flag clicked on the card shows that language: its picture, and the
  // folder, copy and drag of ITS file (Tony, 2026-11-17: the drag always took the main one).
  const [shownRoot, setShownRoot] = useState<string | null>(null);
  const main = visible.find((v) => v.root === shownRoot) ?? film.main;
  const playable = isVideo(main.head.file) && main.head.missing !== true;
  const onDragStart = (e: DragEvent) => {
    e.dataTransfer.setData(REVIEW_FILM_MIME, film.key);
    e.dataTransfer.effectAllowed = 'move';
    e.stopPropagation();
  };
  return (
    <article className={`rv-film hud${playing ? ' playing' : ''}`} draggable onDragStart={onDragStart} data-film={film.key}>
      <div className="rv-thumb-wrap">
        <button className="rv-thumb" onClick={() => onOpen(shownRoot ? main : undefined)} aria-label={t('review.lib.open', { title: film.name })} title={t('review.lib.open', { title: film.name })}>
          <FilmPicture video={main} mkey={mkey} t={t} quiet={playing} />
        </button>
        {playable && (
          <button className="rv-icon rv-thumb-badge" onClick={() => onPlay(main)} aria-label={t('review.lib.play', { title: film.name })} title={t('review.lib.play', { title: film.name })}>
            <ReviewIcon name="play" />
          </button>
        )}
        {film.series && <span className="rv-thumb-count lab">{t('review.card.pictures', { count: film.videos.length })}</span>}
      </div>
      <div className="rv-film-meta">
        <span className="rv-row rv-film-top">
          <button className="rv-link rv-film-title" onClick={() => onOpen()} title={film.name}>{film.name}</button>
          <span className="lab rv-age">{relativeAge(film.latestAt, now, lang)}</span>
        </span>
        <span className="rv-pills">
          {visible.map((v) => (
            <VideoPill key={v.root} video={v} label={film.labels.get(v.root) ?? { lang: v.lang, format: null, index: null, title: null }}
              t={t} uiLang={lang} chosen={v.root === main.root && visible.length > 1} onClick={() => setShownRoot(v.root)} />
          ))}
          {film.missing.map((l) => (FILM_LANGS as readonly string[]).includes(l) && (
            <LangFlag key={l} lang={l as FilmLang} missing label={t('review.lang.absent', { lang: langName(l as FilmLang, lang) })} />
          ))}
          <PlatformRow film={film} t={t} />
        </span>
        {/* One line of icons: the video the card shows (folder, copy, drag), the film's marks, its collection menu. */}
        <LensRow className="rv-row rv-film-foot">
          <FileShare id={main.head.id} t={t} disabled={main.head.missing === true} onNote={onShareNote} />
          <FilmMarks film={film} t={t} onMark={onMark} onDeleteFilm={onDelete} />
          <FilmMenu film={film} t={t} categories={categories} onMark={onMark} onNewCollection={onNewCollection} />
        </LensRow>
      </div>
    </article>
  );
}

/** What the library needs: the films of the pile, the counts, and the calls that mark and sort them. */
export interface FilmLibraryProps {
  /** The films the pile shows, already filtered and arranged (pins first, newest). */
  films: Film[];
  /** How many films the library holds at all: an empty library and an empty filter say different things. */
  total: number;
  counts: Readonly<Record<Pile, number>>;
  pile: Pile;
  onPile: (p: Pile) => void;
  favouritesOnly: boolean;
  onFavourites: (on: boolean) => void;
  /** Films marked favourite in the pile shown. */
  favourites: number;
  langFilter: FilmLangFilter;
  onLangFilter: (f: FilmLangFilter) => void;
  /** Films per language chip, over the pile shown: a search never moves them. */
  langCounts: Readonly<Record<string, number>>;
  query: string;
  onQuery: (q: string) => void;
  categories: PanelCategory[];
  onCategories: (list: PanelCategory[]) => void;
  projectTitle: (id: string) => string;
  mkey: string | null;
  t: T;
  lang: string;
  now: number;
  onOpen: (film: Film, video?: FilmVideo) => void;
  onPlay: (film: Film, video: FilmVideo) => void;
  /** The film in the window's player, by its key. */
  playingKey: string | null;
  /** Marks every video of a film; answers whether main kept it (the window says why not). */
  onMark: (film: Film, patch: FilmPatch) => Promise<boolean>;
  onNewCollection: (film: Film, name: string) => Promise<boolean>;
  onDeleted: (ids: string[]) => void;
  onEncodeView: () => void;
  onSetupView: () => void;
  /** What the last mark or collection change could not do, already worded. */
  error: string | null;
}

/**
 * The window's only list (doc 244 §6): one card per film, the piles on top
 * (what waits for the person first), the films shelved by collection. A card
 * opens the film's page; its menu marks the film, never a single version.
 */
export function FilmLibrary(p: FilmLibraryProps) {
  const { films, counts, pile, t, lang, categories } = p;
  const [catError, setCatError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  /** What the last share from a card said (copied, or why not). */
  const [share, setShare] = useState<ShareNote>({ ok: null, error: null });
  const sections = filmSections(films, categories, p.projectTitle, pile === 'all');
  const titled = sections.length > 1 || sections[0]?.collection !== null;
  const usedLangs = FILM_LANGS.filter((l) => (p.langCounts[l] ?? 0) > 0);
  const filtered = p.query.trim() !== '' || p.favouritesOnly || p.langFilter !== 'all';
  const catWords = (code: string) => categoryError(code, t);

  const runCategories = async (req: Parameters<typeof window.mnemo.review.categories>[0]): Promise<boolean> => {
    setCatError(null);
    try {
      const res = await withDeadline(window.mnemo.review.categories(req));
      if (!res.success || !res.data) { setCatError(catWords(res.error ?? 'FAILED')); return false; }
      p.onCategories(res.data);
      return true;
    } catch (err) {
      setCatError(catWords(err instanceof Error ? err.message : String(err)));
      return false;
    }
  };

  /** A section's drop key: a category id, or '' for the films without a collection. */
  const sectionKey = (c: FilmCollection) => (c?.kind === 'category' ? c.id : c === null ? '' : null);
  const over = (e: DragEvent, key: string | null) => {
    if (key === null || !dragCarries(e.dataTransfer, REVIEW_FILM_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropOn !== key) setDropOn(key);
  };
  const drop = (e: DragEvent, key: string | null) => {
    const filmKey = e.dataTransfer.getData(REVIEW_FILM_MIME);
    setDropOn(null);
    if (key === null || !filmKey) return;
    e.preventDefault();
    e.stopPropagation();
    const film = films.find((f) => f.key === filmKey);
    if (!film) return;
    const now = film.collection?.kind === 'category' ? film.collection.id : '';
    if (now === key) return;
    void p.onMark(film, { category: key === '' ? null : key });
  };
  const deletingFilm = deleting ? films.find((f) => f.key === deleting) : undefined;

  return (
    <div className="rv-lib-wrap">
      <section className="rv-lib" aria-label={t('review.lib.label')}>
        <div className="rv-lib-tools">
          <div className="rv-row">
            <input type="search" className="rv-grow" value={p.query} onChange={(e) => p.onQuery(e.target.value)}
              placeholder={t('review.list.search')} aria-label={t('review.list.search')} />
            <button className="rv-icon" onClick={p.onEncodeView} aria-label={t('review.view.encode')} title={t('review.view.encode')}><ReviewIcon name="hourglass" /></button>
            <button className="rv-icon" onClick={p.onSetupView} aria-label={t('review.view.setup')} title={t('review.view.setup')}><ReviewIcon name="settings" /></button>
          </div>
          <div role="group" aria-label={t('review.piles')} className="rv-chips rv-filters rv-piles">
            {PILES.map((x) => (x === 'aside'
              ? (
                <button key={x} className={`chip-tile${pile === x ? ' chosen' : ''}`} aria-pressed={pile === x}
                  // An empty pile is no choice: a click on it would change nothing on screen.
                  disabled={counts.aside === 0 && pile !== x}
                  aria-label={`${t('review.pile.aside')} · ${counts.aside}`} title={t('review.pile.aside')} onClick={() => p.onPile(x)}>
                  <ReviewIcon name="archive" /> <span className="rv-count">{counts.aside}</span>
                </button>
              ) : (
                <button key={x} className={`chip-tile${pile === x ? ' chosen' : ''}`} aria-pressed={pile === x} onClick={() => p.onPile(x)}
                  disabled={counts[x] === 0 && pile !== x}
                  {...(x === 'sent' ? { title: t('review.pile.sentHint') } : {})}>
                  {t(`review.pile.${x}`)} <span className="rv-count">{counts[x]}</span>
                </button>
              )))}
            <button className={`chip-tile${p.favouritesOnly ? ' chosen' : ''}`} aria-pressed={p.favouritesOnly}
              aria-label={t('review.list.favourites')} title={t('review.list.favourites')} onClick={() => p.onFavourites(!p.favouritesOnly)}>
              <ReviewIcon name="star" /> <span className="rv-count">{p.favourites}</span>
            </button>
          </div>
          {usedLangs.length > 0 && (
            <div role="group" aria-label={t('review.lang.filter')} className="rv-chips rv-filters rv-langs">
              <button className={`chip-tile${p.langFilter === 'all' ? ' chosen' : ''}`} aria-pressed={p.langFilter === 'all'} onClick={() => p.onLangFilter('all')}>
                {t('review.lang.all')}
              </button>
              {usedLangs.map((l) => (
                <button key={l} className={`chip-tile${p.langFilter === l ? ' chosen' : ''}`} aria-pressed={p.langFilter === l} onClick={() => p.onLangFilter(l)}>
                  <LangFlag lang={l} label={langName(l, lang)} /> <span className="rv-count">{p.langCounts[l] ?? 0}</span>
                </button>
              ))}
              {(p.langCounts['missing'] ?? 0) > 0 && (
                <button className={`chip-tile${p.langFilter === 'missing' ? ' chosen' : ''}`} aria-pressed={p.langFilter === 'missing'} onClick={() => p.onLangFilter('missing')}>
                  {t('review.lang.missing')} <span className="rv-count">{p.langCounts['missing']}</span>
                </button>
              )}
              {(p.langCounts['none'] ?? 0) > 0 && (
                <button className={`chip-tile${p.langFilter === 'none' ? ' chosen' : ''}`} aria-pressed={p.langFilter === 'none'} onClick={() => p.onLangFilter('none')}>
                  {t('review.lang.none')} <span className="rv-count">{p.langCounts['none']}</span>
                </button>
              )}
            </div>
          )}
        </div>
        {p.error && <p className="rv-error" role="alert">{p.error}</p>}
        {catError && <p className="rv-error" role="alert">{catError}</p>}
        {share.ok && <p className="lab rv-ok" role="status">{share.ok}</p>}
        {share.error && <p className="rv-error" role="alert">{share.error}</p>}
        {p.total === 0 && <p className="lab">{t('review.empty')}</p>}
        {p.total > 0 && films.length === 0 && (
          <p className="lab rv-none">{t('review.list.none')}
            {filtered && (
              <button onClick={() => { p.onQuery(''); p.onFavourites(false); p.onLangFilter('all'); }}>{t('review.list.showAll')}</button>
            )}
          </p>
        )}

        {films.length > 0 && sections.map((s) => {
          const key = sectionKey(s.collection);
          const cat = s.collection?.kind === 'category' ? categories.find((c) => c.id === (s.collection as { id: string }).id) : undefined;
          const shelf = key ?? `p:${s.collection?.kind === 'project' ? s.collection.id : ''}`;
          return (
            <div key={shelf || 'none'} className={`rv-shelf${dropOn !== null && dropOn === key ? ' drop' : ''}`} data-shelf={shelf || 'none'}
              onDragOver={(e) => over(e, key)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn(null); }}
              onDrop={(e) => drop(e, key)}>
              {titled && (
                <header className="rv-shelf-head rv-row">
                  {renaming && cat && renaming.id === cat.id ? (
                    <>
                      <input value={renaming.name} autoFocus maxLength={40} aria-label={t('review.cat.rename', { name: cat.name })}
                        onChange={(e) => setRenaming({ id: renaming.id, name: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenaming(null);
                          if (e.key === 'Enter') void runCategories({ action: 'rename', id: renaming.id, name: renaming.name }).then((ok) => { if (ok) setRenaming(null); });
                        }} />
                      <button className="primary" onClick={() => void runCategories({ action: 'rename', id: renaming.id, name: renaming.name }).then((ok) => { if (ok) setRenaming(null); })}>
                        {t('review.cat.save')}
                      </button>
                      <button onClick={() => setRenaming(null)}>{t('review.cat.cancel')}</button>
                    </>
                  ) : (
                    <h4 className="rv-shelf-name">{s.name ?? t('review.collection.none')} <span className="rv-count">{s.films.length}</span></h4>
                  )}
                  <span className="rv-grow" />
                  {cat && !renaming && removing !== cat.id && (
                    <span className="rv-shelf-tools">
                      <button className="rv-icon" aria-label={t('review.cat.up', { name: cat.name })} title={t('review.cat.up', { name: cat.name })}
                        disabled={categories[0]?.id === cat.id}
                        onClick={() => void runCategories({ action: 'move', id: cat.id, to: categories.findIndex((c) => c.id === cat.id) - 1 })}>↑</button>
                      <button className="rv-icon" aria-label={t('review.cat.down', { name: cat.name })} title={t('review.cat.down', { name: cat.name })}
                        disabled={categories[categories.length - 1]?.id === cat.id}
                        onClick={() => void runCategories({ action: 'move', id: cat.id, to: categories.findIndex((c) => c.id === cat.id) + 1 })}>↓</button>
                      <button className="rv-icon" aria-label={t('review.cat.rename', { name: cat.name })} title={t('review.cat.rename', { name: cat.name })}
                        onClick={() => setRenaming({ id: cat.id, name: cat.name })}><ReviewIcon name="pencil" /></button>
                      <button className="rv-icon" aria-label={t('review.cat.remove', { name: cat.name })} title={t('review.cat.remove', { name: cat.name })}
                        onClick={() => setRemoving(cat.id)}><ReviewIcon name="close" /></button>
                    </span>
                  )}
                  {cat && removing === cat.id && (
                    <span className="rv-row" role="group" aria-label={t('review.cat.remove', { name: cat.name })}>
                      <span className="lab">{t('review.cat.removeConfirm', { name: cat.name })}</span>
                      <button onClick={() => setRemoving(null)}>{t('review.cat.cancel')}</button>
                      <button className="rv-danger" onClick={() => void runCategories({ action: 'remove', id: cat.id }).then(() => setRemoving(null))}>
                        {t('review.cat.removeYes')}
                      </button>
                    </span>
                  )}
                </header>
              )}
              {s.films.length === 0
                ? <p className="lab rv-shelf-empty">{t('review.lib.dropHere')}</p>
                : (
                  <div className="rv-grid">
                    {s.films.map((film) => (
                      <FilmCard key={film.key} film={film} categories={categories} mkey={p.mkey} t={t} lang={lang} now={p.now}
                        playing={p.playingKey === film.key} onShareNote={setShare}
                        onOpen={(video) => p.onOpen(film, video)}
                        onPlay={(video) => p.onPlay(film, video)}
                        onMark={(patch) => void p.onMark(film, patch)}
                        onNewCollection={(name) => p.onNewCollection(film, name)}
                        onDelete={() => setDeleting(film.key)} />
                    ))}
                  </div>
                )}
            </div>
          );
        })}
      </section>
      {deletingFilm && (
        <ReviewDeleteDialog chain={deletingFilm.videos.flatMap((v) => [...v.versions, ...v.proposalVersions])} title={deletingFilm.name} t={t}
          onCancel={() => setDeleting(null)}
          onDeleted={(ids) => { setDeleting(null); p.onDeleted(ids); }} />
      )}
    </div>
  );
}
