// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewWidget — the review window (doc 244): one library of films, and the
 * page of the film opened from it. Rebuilt on 2026-11-17 from Tony's ask:
 * the Reviews list and the Library made one window twice over, and one film
 * in three languages made three cards.
 *
 *  - A film is a card; its languages, shapes and versions are inside it
 *    (`reviewFilms.ts`). The window opens on what waits for the person.
 *  - The list follows main's `review:changed`: an agent opening a review, or
 *    an answer from Telegram, shows here without a reload.
 *  - Three states: reading, unreadable, the films (rule 11).
 *  - The encoding queue and the setup are views of the same window, reached
 *    from two icons of the library, never modals.
 *  - The marks (pin, favourite, collection, aside, language, film key,
 *    platforms) are main's (`review:flags`); the pile chosen and the language
 *    chip are this viewer's comfort, kept in localStorage.
 *
 * @module widgets/ReviewWidget
 */
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { useFarView } from '../../hooks/useFarView';
import { dropReviews, fold, isVideo, mediaKey, upsertReview, withDeadline, type PanelCategory, type PanelReview } from './review/reviewPanelModel';
import {
  arrangeFilms, buildFilms, filmLangCounts, filmOfReview, openingStep, openingVideo, pileCounts, PILES, projectName, rootIds, shownPile, slugOf,
  type Film, type FilmLangFilter, type FilmStep, type FilmVideo, type Pile,
} from './review/reviewFilms';
import { categoryError, markVideos, projectTitles, type VideoMarks } from './review/filmActions';
import type { FilmPatch } from './review/FilmBits';
import { FilmLibrary } from './review/FilmLibrary';
import { FilmPage } from './review/FilmPage';
import { ReviewIcon as Icon } from './review/ReviewIcon';
import { ReviewPlayer, type NowPlaying, type PlayerSize } from './review/ReviewPlayer';
import { ReviewFar } from './review/ReviewFar';
import { EncodeDialog } from './review/EncodeDialog';
import { EncodeQueuePanel } from './review/EncodeQueuePanel';
import { ReviewSetup } from './review/ReviewSetup';
import './review/review.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; list: PanelReview[] };
/** What the window shows: the library, one film's page (by a video's root, which outlives a film key), or a side view. */
type Screen =
  | { kind: 'library' }
  | { kind: 'film'; video: string; filmKey: string; step: FilmStep | null }
  | { kind: 'encode' }
  | { kind: 'setup' };

/** This viewer's pile and language chip (comfort: lost, the defaults come back). */
const PILE_KEY = 'mnemo:review_pile';
const LANG_FILTER_KEY = 'mnemo:review_library_lang';
/**
 * Whether a pile was clicked in this run of the app (doc 244 §5). Session
 * storage: it outlives the window being rebuilt on a desktop switch, and the
 * next start opens on what waits again.
 */
const PILE_RUN_KEY = 'mnemo:review_pile_chosen';
/** How often the "3 days ago" of the cards is read again. */
const AGE_TICK_MS = 60_000;

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    console.warn('[review] view choice not read:', err);
    return null;
  }
}

function keepStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn('[review] view choice not kept:', err);
  }
}

function readRunChoice(): boolean {
  try {
    return window.sessionStorage.getItem(PILE_RUN_KEY) === '1';
  } catch (err) {
    console.warn('[review] pile choice of this run not read:', err);
    return false;
  }
}

function keepRunChoice(): void {
  try {
    window.sessionStorage.setItem(PILE_RUN_KEY, '1');
  } catch (err) {
    console.warn('[review] pile choice of this run not kept:', err);
  }
}

function readPile(): Pile | null {
  const v = readStored(PILE_KEY);
  return (PILES as readonly string[]).includes(v ?? '') ? (v as Pile) : null;
}

function readLangFilter(): FilmLangFilter {
  const v = readStored(LANG_FILTER_KEY);
  return v && /^(all|none|missing|[a-z]{2})$/.test(v) ? v : 'all';
}

/** The Review window of the board. */
export default function ReviewWidget(props: Props) {
  const { t, lang } = useI18n();
  const [load, setLoad] = useState<Load>({ state: 'reading' });
  const [screen, setScreen] = useState<Screen>({ kind: 'library' });
  const [pileAsked, setPileAsked] = useState<Pile | null>(readPile);
  const [pileChosenNow, setPileChosenNow] = useState(readRunChoice);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [langAsked, setLangAsked] = useState<FilmLangFilter>(readLangFilter);
  const [query, setQuery] = useState('');
  const [markError, setMarkError] = useState<string | null>(null);
  const [categories, setCategories] = useState<PanelCategory[]>([]);
  /** The category list could not be read: said, never every film silently "without collection". */
  const [catsError, setCatsError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ReadonlyMap<string, string>>(new Map());
  const [mkey, setMkey] = useState<string | null>(null);
  /** The version a lighter copy is being asked for (doc 196 §20), and what became of the last ask. */
  const [encoding, setEncoding] = useState<PanelReview | null>(null);
  const [queued, setQueued] = useState<string | null>(null);
  /** The film in the library's player (doc 196 §22). */
  const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null);
  const [playerSize, setPlayerSize] = useState<PlayerSize>('dock');
  const [now, setNow] = useState(() => Date.now());
  const far = useFarView(props.id);

  // The category list is main's (doc 196 §19); the project titles are the Films window's (doc 200 §6).
  useEffect(function readCategoriesKeyAndProjects() {
    let live = true;
    withDeadline(window.mnemo.review.categories({ action: 'list' }))
      .then((res) => {
        if (!live) return;
        if (res.success && res.data) setCategories(res.data);
        else setCatsError(res.error ?? 'FAILED');
      })
      .catch((err: unknown) => {
        console.warn('[review] categories not read:', err);
        if (live) setCatsError(err instanceof Error ? err.message : String(err));
      });
    void mediaKey().then((k) => { if (live) setMkey(k); });
    void projectTitles().then((m) => { if (live) setProjects(m); });
    const tick = window.setInterval(() => setNow(Date.now()), AGE_TICK_MS);
    return () => { live = false; window.clearInterval(tick); };
  }, []);

  const refresh = useCallback(async function refreshImpl() {
    try {
      const res = await withDeadline(window.mnemo.review.list());
      if (!res.success || !res.data) setLoad({ state: 'error', error: res.error ?? 'UNKNOWN' });
      else setLoad({ state: 'ready', list: res.data as PanelReview[] });
    } catch (err) {
      setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.mnemo.review.onChanged((e) => {
      setLoad((cur) => {
        if (cur.state !== 'ready') return cur;
        if (e.kind === 'deleted') return { state: 'ready', list: dropReviews(cur.list, e.ids) };
        return { state: 'ready', list: upsertReview(cur.list, e.review as PanelReview) };
      });
    });
    return off;
  }, [refresh]);

  const known = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);
  const films = useMemo(() => (load.state === 'ready' ? buildFilms(load.list, { categories: known }) : []), [load, known]);
  const counts = useMemo(() => pileCounts(films), [films]);
  const pile = shownPile(pileAsked, counts, pileChosenNow);
  const pileFilms = useMemo(() => arrangeFilms(films, { pile }), [films, pile]);
  const langCounts = useMemo(() => filmLangCounts(pileFilms), [pileFilms]);
  // A chip that holds no film in this pile gives every film back: never an empty pile behind it.
  const langFilter: FilmLangFilter = langAsked === 'all' || (langCounts[langAsked] ?? 0) > 0 ? langAsked : 'all';
  const shown = useMemo(() => arrangeFilms(films, { pile, favouritesOnly, lang: langFilter }, query), [films, pile, favouritesOnly, langFilter, query]);
  const favourites = pileFilms.filter((f) => f.favourite).length;
  const projectTitle = useCallback((id: string) => projects.get(id) ?? projectName(id), [projects]);

  /** The film open, found by its video; a video gone falls back on its film, then on the library. */
  const opened = useMemo(function openedFilm() {
    if (screen.kind !== 'film') return null;
    const hit = filmOfReview(films, screen.video);
    if (hit) return hit;
    const film = films.find((f) => f.key === screen.filmKey);
    return film ? { film, video: openingVideo(film) } : null;
  }, [screen, films]);
  useEffect(function followTheOpenedFilm() {
    if (screen.kind !== 'film' || load.state !== 'ready') return;
    if (!opened) setScreen({ kind: 'library' });
    else if (opened.video.root !== screen.video && !opened.video.versions.some((r) => r.id === screen.video)) {
      setScreen({ ...screen, video: opened.video.root, filmKey: opened.film.key, step: null });
    }
  }, [screen, opened, load.state]);

  // Once the page shows Prepare, it stays there: a retake arriving while a
  // thumbnail is being made must never take the person back to Review and
  // drop the title and the frame chosen. An approval given in Review still
  // leads to Prepare, since the step follows the video until then.
  useEffect(function openOnPrepareWhenDue() {
    if (screen.kind === 'film' && screen.step === null && opened && openingStep(opened.video) === 'prepare') {
      setScreen({ ...screen, step: 'prepare' });
    }
  }, [screen, opened]);

  // The player is the library's: leaving the library closes it, so two films never play at once (doc 196 §22).
  useEffect(() => {
    if (screen.kind !== 'library') setNowPlaying(null);
  }, [screen.kind]);
  // A film removed while it plays leaves the player with it.
  useEffect(function dropAGonePlayer() {
    if (nowPlaying && load.state === 'ready' && !load.list.some((r) => r.id === nowPlaying.reviewId)) setNowPlaying(null);
  }, [nowPlaying, load]);

  const choosePile = (p: Pile) => { setPileAsked(p); keepStored(PILE_KEY, p); setPileChosenNow(true); keepRunChoice(); };
  const chooseLang = (f: FilmLangFilter) => { setLangAsked(f); keepStored(LANG_FILTER_KEY, f); };
  const upsert = (next: PanelReview) => setLoad((cur) => (cur.state === 'ready' ? { state: 'ready', list: upsertReview(cur.list, next) } : cur));
  const removed = (ids: string[]) => setLoad((cur) => (cur.state === 'ready' ? { state: 'ready', list: dropReviews(cur.list, ids) } : cur));

  /**
   * Marks videos through main. One video: the answer is its root, applied at
   * once. Several (a film): every window hears each root; the list is read
   * again so this one never waits on a late event.
   */
  const mark = async (ids: string[], marks: VideoMarks): Promise<boolean> => {
    setMarkError(null);
    const res = await markVideos(ids, marks);
    if (!res.ok) { setMarkError(t('review.list.flagFailed', { error: res.error })); return false; }
    if (ids.length > 1) await refresh();
    else upsert(res.data);
    return true;
  };
  const markFilm = (film: Film, patch: FilmPatch) => mark(rootIds(film), patch);
  const markVideo = (video: FilmVideo, marks: VideoMarks) => mark([video.root], marks);

  /** A new collection, the film put in it at once. */
  const newCollection = async (film: Film, name: string): Promise<boolean> => {
    setMarkError(null);
    try {
      const res = await withDeadline(window.mnemo.review.categories({ action: 'add', name }));
      if (!res.success || !res.data) { setMarkError(categoryError(res.error ?? 'FAILED', t)); return false; }
      setCategories(res.data);
      const made = res.data.find((c) => fold(c.name) === fold(name.trim()));
      return made ? markFilm(film, { category: made.id }) : false;
    } catch (err) {
      setMarkError(categoryError(err instanceof Error ? err.message : String(err), t));
      return false;
    }
  };

  /**
   * Joins a film to another (doc 244 §4): both carry the same film key. A
   * target named only by its file names first gets a key of its own, free of
   * any film's, so a third film never joins by chance.
   */
  const join = async (film: Film, target: Film): Promise<boolean> => {
    let key = target.key.startsWith('x:') ? target.key.slice(2) : '';
    if (!key) {
      const taken = new Set(films.filter((f) => f.key.startsWith('x:')).map((f) => f.key.slice(2)));
      const base = slugOf(target.name).slice(0, 60);
      key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
      if (!(await mark(rootIds(target), { film: key }))) return false;
    }
    const ok = await mark(rootIds(film), { film: key });
    if (ok) setScreen((s) => (s.kind === 'film' ? { ...s, filmKey: `x:${key}` } : s));
    return ok;
  };

  /** The video shown becomes a film of its own: a key no other film has. */
  const split = async (film: Film, video: FilmVideo): Promise<boolean> => {
    const key = `${slugOf(film.name).slice(0, 58)}-${video.root.slice(-4)}`;
    const ok = await markVideo(video, { film: key });
    if (ok) setScreen((s) => (s.kind === 'film' ? { ...s, filmKey: `x:${key}` } : s));
    return ok;
  };

  const openFilm = (film: Film, video?: FilmVideo) => {
    const v = video ?? openingVideo(film);
    setMarkError(null);
    setScreen({ kind: 'film', video: v.root, filmKey: film.key, step: null });
  };
  const toLibrary = () => { setMarkError(null); setScreen({ kind: 'library' }); };

  /** The films waiting for the person, newest first: the far view's contact sheet. */
  const waitingHeads = useMemo(() => waitingHeadsOf(films), [films]);
  /** What the far face says instead of a count it does not know yet. */
  const farNote = load.state === 'reading' ? t('review.loading') : load.state === 'error' ? t('review.error', { error: load.error }) : null;
  const playingKey = nowPlaying ? filmOfReview(films, nowPlaying.root)?.film.key ?? null : null;
  /**
   * Seen from afar while a film's video is up for review (Tony, 2026-11-17):
   * the far view is that video, still playing in its own element, with the
   * film's language tabs to switch from afar. The count stays in the title.
   */
  const farWatch = farWatchOf(far, screen, opened);

  return (
    <WidgetShell
      {...props}
      icon="▶"
      title={`${t('review.title').toUpperCase()}${counts.attention ? ` · ${counts.attention}` : ''}`}
      initW={1180} initH={760} minW={420} minH={420}
      canMaximize
      hasFarView
    >
      <div className={`rv-root${farWatch ? ' rv-far-watch' : ''}`}>
        <ReviewNotices catsError={catsError} queued={queued} screen={screen} setQueued={setQueued} setScreen={setScreen} t={t} />

        <ReviewSideViews films={films} lang={lang} openFilm={openFilm} screen={screen} t={t} toLibrary={toLibrary} />

        <ReviewLoadState load={load} refresh={refresh} screen={screen} t={t} />

        {screen.kind === 'library' && load.state === 'ready' && (
          <FilmLibrary films={shown} total={films.length} counts={counts} pile={pile} onPile={choosePile}
            favouritesOnly={favouritesOnly} onFavourites={setFavouritesOnly} favourites={favourites}
            langFilter={langFilter} onLangFilter={chooseLang} langCounts={langCounts}
            query={query} onQuery={setQuery}
            categories={categories} onCategories={setCategories} projectTitle={projectTitle}
            mkey={mkey} t={t} lang={lang} now={now}
            onOpen={openFilm}
            onPlay={(film, video) => setNowPlaying({ reviewId: video.head.id, root: video.root, file: video.head.file, title: film.name })}
            playingKey={playingKey}
            onMark={markFilm} onNewCollection={newCollection}
            onDeleted={removed}
            onEncodeView={() => setScreen({ kind: 'encode' })} onSetupView={() => setScreen({ kind: 'setup' })}
            error={markError} />
        )}

        {screen.kind === 'film' && load.state === 'ready' && opened && (
          <FilmPage film={opened.film} video={opened.video} step={screen.step ?? openingStep(opened.video)} films={films}
            categories={categories} projectTitle={projectTitle} t={t} lang={lang} mkey={mkey} onUpsert={upsert}
            onBack={toLibrary}
            onVideo={(root) => setScreen({ kind: 'film', video: root, filmKey: opened.film.key, step: null })}
            onStep={(step) => setScreen({ ...screen, step })}
            onMark={markFilm} onMarkVideo={markVideo} onNewCollection={newCollection}
            onJoin={join} onSplit={split}
            onDeleted={removed}
            onEncode={(r) => { setQueued(null); setEncoding(r); }}
            error={markError} />
        )}

        <ReviewEncodeAsk encoding={encoding} lang={lang} setEncoding={setEncoding} setQueued={setQueued} t={t} />
        {/* These two stay at the end of the window, outside every view's
            condition: the player keeps its one video element when the board
            pulls away, so the film goes on (doc 196 §22). */}
        <ReviewFar id={props.id} far={far && !farWatch} waiting={farNote === null ? counts.attention : null} note={farNote} latest={waitingHeads} playing={nowPlaying !== null && mkey !== null} mkey={mkey} t={t} />
        <ReviewPlayer item={nowPlaying} mkey={mkey} size={playerSize} far={far} t={t}
          onSize={setPlayerSize} onClose={() => setNowPlaying(null)}
          onOpen={(root) => {
            const hit = filmOfReview(films, root);
            setNowPlaying(null);
            if (hit) openFilm(hit.film, hit.video);
          }} />
      </div>
    </WidgetShell>
  );
}

/** The heads and the proposals that wait for the person, newest first, outside the films set aside. */
function waitingHeadsOf(films: Film[]) {
  return films
    .flatMap((f) => (f.aside ? [] : f.videos.filter((v) => !v.aside).flatMap((v) => [
      ...(v.head.state === 'waiting' ? [v.head] : []),
      // A thumbnail an agent proposes waits for the person too.
      ...v.proposals.filter((p) => p.state === 'waiting'),
    ])))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Whether the far view is the film's video under review, still playing in its own element. */
function farWatchOf(far: boolean, screen: Screen, opened: { film: Film; video: FilmVideo } | null): boolean {
  return far && screen.kind === 'film' && opened !== null
    && (screen.step ?? openingStep(opened.video)) === 'review'
    && isVideo(opened.video.head.file) && opened.video.head.missing !== true;
}

/** A dub queued for encoding, with the way to its queue; and the collections that could not be read. */
function ReviewNotices({ catsError, queued, screen, setQueued, setScreen, t }: {
  catsError: string | null;
  queued: string | null;
  screen: Screen;
  setQueued: Dispatch<SetStateAction<string | null>>;
  setScreen: Dispatch<SetStateAction<Screen>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {queued && (
        <p className="lab rv-ok rv-row rv-notice" role="status">{queued}
          {screen.kind !== 'encode' && <button onClick={() => { setScreen({ kind: 'encode' }); setQueued(null); }}>{t('review.queue.show')}</button>}
        </p>
      )}
      {catsError && screen.kind === 'library' && (
        <p className="rv-error rv-notice" role="alert">{t('review.cat.unreadable', { error: catsError })}</p>
      )}
    </>
  );
}

/** The two pages outside the library: the encode queue and the setup, under a back button. */
function ReviewSideViews({ films, lang, openFilm, screen, t, toLibrary }: {
  films: Film[];
  lang: ReturnType<typeof useI18n>['lang'];
  openFilm: (film: Film, video?: FilmVideo) => void;
  screen: Screen;
  t: ReturnType<typeof useI18n>['t'];
  toLibrary: () => void;
}) {
  return (
    <>
      {(screen.kind === 'encode' || screen.kind === 'setup') && (
        <header className="rv-page-head rv-row">
          <button className="rv-icon" onClick={toLibrary} aria-label={t('review.film.back')} title={t('review.film.back')}><Icon name="back" /></button>
          <h2 className="rv-page-title">{t(`review.view.${screen.kind}`)}</h2>
        </header>
      )}
      {screen.kind === 'setup' && <ReviewSetup t={t} />}
      {screen.kind === 'encode' && (
        <EncodeQueuePanel t={t} lang={lang}
          onOpenReview={(id) => {
            const hit = filmOfReview(films, id);
            if (hit) openFilm(hit.film, hit.video);
            else toLibrary();
          }} />
      )}
    </>
  );
}

/** The encode dialog for one review; once queued, the notice says so. */
function ReviewEncodeAsk({ encoding, lang, setEncoding, setQueued, t }: {
  encoding: PanelReview | null;
  lang: ReturnType<typeof useI18n>['lang'];
  setEncoding: Dispatch<SetStateAction<PanelReview | null>>;
  setQueued: Dispatch<SetStateAction<string | null>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {encoding && (
        <EncodeDialog review={encoding} t={t} lang={lang} onClose={() => setEncoding(null)}
          onQueued={(reused) => { setEncoding(null); setQueued(t(reused ? 'review.queue.already' : 'review.queue.added', { title: encoding.title })); }} />
      )}
    </>
  );
}

/** The list being read, or refused with a retry, over the library and the film page. */
function ReviewLoadState({ load, refresh, screen, t }: {
  load: Load;
  refresh: () => Promise<void>;
  screen: Screen;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      {(screen.kind === 'library' || screen.kind === 'film') && load.state === 'reading' && <p className="lab rv-pad">{t('review.loading')}</p>}
      {(screen.kind === 'library' || screen.kind === 'film') && load.state === 'error' && (
        <p className="rv-pad rv-error" role="alert">{t('review.error', { error: load.error })}
          <button onClick={() => void refresh()}>{t('review.retry')}</button>
        </p>
      )}
    </>
  );
}
