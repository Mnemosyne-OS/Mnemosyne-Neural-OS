// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerWidget — the local explorer: folders of the machine, their images,
 * films, sounds and documents, with memory drawn on top (doc 174).
 *
 * Two tabs. « Fichiers » browses the places: the folders vaults already watch
 * and the ones the person declared (main fences every read, §5). « Images »
 * is the image gallery (doc 86 §13), embedded with every gesture it had.
 *
 * What the window holds:
 *  - the places, grouped by what memory does with them (derived by main);
 *  - one folder listed in pages of 120, SEQUENCED so a reply for the folder
 *    you left never lands under the one you opened;
 *  - four layouts (mosaic, grid, list, timeline) and three sizes, remembered;
 *  - a name search that main runs over the WHOLE folder, and « Montre-moi »
 *    beside it when the folder is in memory, kept apart (ExplorerSeen);
 *  - a preview column, a full view where a click anywhere closes, and the
 *    folder's memory card (« Mémoriser ce dossier », « Ne jamais mémoriser »);
 *  - a music bar: a click on a sound plays it, then the rest of its folder
 *    (§14). It keeps playing in another folder and seen from afar, where it
 *    becomes the deck: the player filling the window, its playlist under it
 *    (§21). From afar a folder of sounds is a playlist, a film plays in
 *    place, a folder of notes is a wall of cards (farView);
 *  - a Markdown note opens INSIDE, in a panel with the Notes editor (§15),
 *    plain text in a text area and a PDF drawn page by page (§17),
 *    beside the files; « open with » stays an icon on it.
 *
 * Three states everywhere (rule 11): asking, the answer, or the error with
 * its code. A folder that cannot be listed says which refusal it met.
 *
 * @module components/widgets/ExplorerWidget
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { Loader2, Video } from 'lucide-react';
import ContextMenuShell, { menuItemStyle } from '../ui/ContextMenuShell';
import { openVideoNote } from '../../lib/videoNoteDeepLink';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useFarView } from '../../hooks/useFarView';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { MNEMO_IMAGES_MIME, type MnemoImageRef } from '../../lib/mnemoImagesDrag';
import ExplorerFar from './explorer/ExplorerFar';
import { useSeenSearch } from './explorer/useSeenSearch';
import { ExplorerFilesTab, ExplorerTabs, type FilesTabCtx, type KindFilter, type OpenNote, type Tab } from './explorer/ExplorerFilesTab';
import { useMediaKey } from './explorer/useMediaKey';
import { useFolderPlayer } from './explorer/useFolderPlayer';
import { currentTrack } from './explorer/musicQueue';
import { docPanelKind } from './explorer/noteText';
import { guardedLeave, type PdfLeaveGuard } from './explorer/pdfLeaveGuard';
import ExplorerPlayer from './explorer/ExplorerPlayer';
import { farMode } from './explorer/farView';
import type { FilmAt, FilmLink } from './explorer/filmLink';
import type { ExplorerListing, ExplorerPlaces } from './explorer/explorerTypes';
import {
  firstGroupOfYear, groupAnchor, groupByMonth, initialPath, isViewable, rangeBetween, readLastPath, readViewPrefs,
  sayError, screenOrder, withinFolder, writeLastPath, writeViewPrefs, yearSeek,
  type ExplorerFileRow, type ExplorerSort, type ViewPrefs,
} from './explorer/explorerView';

const ExplorerLightbox = lazyWithRetry(() => import('./explorer/ExplorerLightbox'), { name: 'ExplorerLightbox' });
const ImageGalleryWidget = lazyWithRetry(() => import('./ImageGalleryWidget'), { name: 'ImageGalleryWidget' });

type ExplorerProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

const PAGE = 120;
const SEARCH_DEBOUNCE_MS = 300;
const LIST_TIMEOUT_MS = 30_000;
/** Below this width the places become a drawer; above it the preview gets its own column. */
const SIDEBAR_MIN_W = 680;
const PREVIEW_MIN_W = 1000;
const TAB_KEY = 'mnemo:explorer-tab';

const readTab = (): Tab => {
  try { return localStorage.getItem(TAB_KEY) === 'images' ? 'images' : 'files'; } catch (err) { console.warn('[Explorer] tab unreadable:', err); return 'files'; }
};
const writeTab = (tab: Tab): void => {
  try { localStorage.setItem(TAB_KEY, tab); } catch (err) { console.warn('[Explorer] tab not saved:', err); }
};

export default function ExplorerWidget(props: ExplorerProps) {
  const { t, lang } = useI18n();
  const far = useFarView(props.id);
  const { key: mediaKey, error: keyError } = useMediaKey();

  const [tab, setTabState] = useState<Tab>(readTab);
  const [prefs, setPrefsState] = useState<ViewPrefs>(readViewPrefs);
  const [places, setPlaces] = useState<ExplorerPlaces | null>(null);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [listing, setListing] = useState<ExplorerListing | null>(null);
  const [files, setFiles] = useState<ExplorerFileRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [kind, setKind] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [aspects, setAspects] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [width, setWidth] = useState(0);
  const [pendingYear, setPendingYear] = useState<number | null>(null);
  /** The document open in the side panel (§15, §17); it stays open in another folder. */
  const [note, setNote] = useState<OpenNote | null>(null);
  /** The right-click menu of a Markdown note (doc 245 §11.1). */
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; name: string } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  /** The PDF reader asks first when it holds annotations not saved (doc 248 §3 rule 6). */
  const pdfLeave: PdfLeaveGuard = useRef(null);
  const openDoc = (path: string, name: string): boolean => {
    const kind = docPanelKind(name);
    if (kind && path !== note?.path) guardedLeave(pdfLeave, () => setNote({ path, name, kind }));
    return !!kind;
  };

  const seq = useRef(0);
  const aliveRef = useRef(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  /** The offset of the page being fetched: the sentinel and the year rail can ask for it in the same frame. */
  const pageInFlight = useRef<number | null>(null);
  /** Aspects learned since the last frame, flushed once per frame instead of one Map copy per picture. */
  const aspectBuffer = useRef(new Map<string, number>());
  const aspectFrame = useRef<number | null>(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (aspectFrame.current !== null) cancelAnimationFrame(aspectFrame.current);
    };
  }, []);

  const say = useCallback((code: string | undefined | null) => sayError(t, code), [t]);
  const player = useFolderPlayer(code => setNotice(say(code)));
  const playingPath = currentTrack(player.queue)?.path ?? null;
  /** The film playing in the far view (§21); it pauses the music, and stops up close. */
  const [farVideo, setFarVideoState] = useState<string | null>(null);
  const [pauseToken, setPauseToken] = useState(0);
  const setFarVideo = (p: string | null) => {
    setFarVideoState(p);
    // A film chosen from afar starts at its beginning.
    setFarStart(null);
    if (p !== null) setPauseToken(n => n + 1);
  };
  /** From afar with music playing: the folder instead of the deck, the music going on. */
  const [farFolder, setFarFolder] = useState(false);
  /** The film element that plays, wherever it is (preview, full view, far view). */
  const filmEl = useRef<HTMLMediaElement | null>(null);
  /** The film playing up close and where it is: the far view goes on from there. */
  const filmAt = useRef<{ path: string; at: number; playing: boolean } | null>(null);
  const [farStart, setFarStart] = useState<FilmAt | null>(null);
  /** The film a plain click chose: the preview starts it at once. */
  const [clickedFilm, setClickedFilm] = useState<string | null>(null);
  const film: FilmLink = {
    onPlay: function onFilmPlay(path, el) {
      // One sound at a time: the other film and the music wait.
      if (filmEl.current && filmEl.current !== el) filmEl.current.pause();
      filmEl.current = el;
      filmAt.current = { path, at: el.currentTime, playing: true };
      setPauseToken(n => n + 1);
    },
    onState: (path, at, playing) => { filmAt.current = { path, at, playing }; },
  };
  useEffect(function followDistance() {
    if (!far) {
      setFarVideoState(null);
      setFarFolder(false);
      setFarStart(null);
      filmAt.current = null;
      return;
    }
    // A film playing up close goes on from afar, where it was.
    const f = filmAt.current;
    setClickedFilm(null);
    if (f?.playing) {
      // The full view would play it a second time behind the far one.
      setLightbox(null);
      setFarStart({ path: f.path, at: f.at });
      setFarVideoState(f.path);
    }
  }, [far]);

  const setTab = (next: Tab) => { setTabState(next); writeTab(next); };
  const setPrefs = (patch: Partial<ViewPrefs>) => {
    setPrefsState(prev => { const next = { ...prev, ...patch }; writeViewPrefs(next); return next; });
  };
  // The timeline reads dates newest first, whatever sort the other layouts keep.
  const sort: ExplorerSort = prefs.layout === 'timeline' ? 'date' : prefs.sort;

  // ── The window's width: decides the drawer and the preview column ─────────
  useEffect(function watchWidth() {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width ?? 0;
      setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [far, tab]);

  // ── Places ────────────────────────────────────────────────────────────────
  const loadPlaces = useCallback(async function loadPlacesImpl(): Promise<ExplorerPlaces | null> {
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.places(), 'explorer.places');
      if (!aliveRef.current) return null;
      if (!res?.success || !res.data) { setPlacesError(say(res?.error)); return null; }
      setPlaces(res.data);
      setPlacesError(null);
      return res.data;
    } catch (err) {
      console.error('[Explorer] places failed:', err);
      if (aliveRef.current) setPlacesError(say(err instanceof Error ? err.message : String(err)));
      return null;
    }
  }, [say]);

  useEffect(function openFirstPlace() {
    void loadPlaces().then(p => {
      if (p && aliveRef.current) setPath(prev => prev ?? initialPath(p, readLastPath()));
    });
  }, [loadPlaces]);

  // ── Listing, in sequenced pages ───────────────────────────────────────────
  const loadPage = useCallback(async function loadPageImpl(offset: number) {
    if (!path) return;
    if (offset > 0 && pageInFlight.current === offset) return;
    const mine = offset === 0 ? ++seq.current : seq.current;
    pageInFlight.current = offset;
    setLoading(true);
    if (offset === 0) setListError(null);
    try {
      const res = await withIpcTimeout(
        window.mnemo.explorer.list({ path, offset, limit: PAGE, sort, kind, q }),
        'explorer.list', LIST_TIMEOUT_MS,
      );
      if (mine !== seq.current || !aliveRef.current) return;
      if (!res?.success || !res.data) {
        if (offset === 0) {
          setListing(null);
          setFiles([]);
          setListError(res?.error ?? 'LIST_FAILED');
          // A refusal forgets the folder; « not found » keeps it for the drive that comes back.
          if (res?.error === 'OUTSIDE_PLACES' || res?.error === 'NOT_A_FOLDER') writeLastPath(null);
        } else {
          setNotice(say(res?.error));
        }
        return;
      }
      const data = res.data;
      if (offset === 0) {
        setListing(data);
        setFiles(data.files);
        writeLastPath(data.path);
      } else {
        setFiles(prev => [...prev, ...data.files]);
        setListing(prev => (prev ? { ...prev, total: data.total } : prev));
      }
    } catch (err) {
      console.error('[Explorer] list failed:', err);
      if (mine !== seq.current || !aliveRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      if (offset === 0) { setListing(null); setFiles([]); setListError(msg); } else setNotice(say(msg));
    } finally {
      if (pageInFlight.current === offset) pageInFlight.current = null;
      if (mine === seq.current && aliveRef.current) setLoading(false);
    }
  }, [path, sort, kind, q, say]);

  useEffect(() => { void loadPage(0); }, [loadPage]);

  // A new folder starts with nothing chosen, no full view, no pending year.
  useEffect(() => {
    setChosen(new Set());
    setAnchor(null);
    setLightbox(null);
    setFarVideoState(null);
    setPendingYear(null);
    setKind('all');
    setQuery('');
    setQ('');
    setAspects(new Map());
    aspectBuffer.current.clear();
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [path]);

  const total = listing?.total ?? 0;
  const hasMore = !!listing && files.length < total;

  // The next page when the end of the wall comes into view.
  useEffect(function watchWallEnd() {
    const el = sentinelRef.current;
    const root = scrollRef.current;
    if (!el || !root || !hasMore || loading || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) void loadPage(files.length);
    }, { root, rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loading, files.length, loadPage]);

  // ── Search: the name in main, « Montre-moi » beside it ────────────────────
  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query]);

  const { seen, paths: seenPaths } = useSeenSearch(seenSearchOf(listing, q, mediaKey));

  // ── Screen order, selection, opening ──────────────────────────────────────
  const ordered = useMemo(() => screenOrder(files, prefs.layout, lang), [files, prefs.layout, lang]);
  const viewable = useMemo(() => ordered.filter(isViewable), [ordered]);
  const byPath = useMemo(() => new Map(files.map(f => [f.path, f])), [files]);
  const chosenFiles = useMemo(() => ordered.filter(f => chosen.has(f.path)), [ordered, chosen]);
  const single = chosenFiles.length === 1 ? chosenFiles[0] ?? null : null;
  // The chat reads an attached image through its own fence (home + knowledge folder).
  const canSendToChat = listing?.chatReadable ?? false;

  const playSound = (f: ExplorerFileRow) => {
    if (!listing) return;
    // A sound started from afar is listened to on the deck.
    setFarFolder(false);
    player.play(listing.path, sort, { path: f.path, name: f.name });
  };

  const onPick = (p: string, e: MouseEvent) => {
    if (e.shiftKey) {
      setChosen(new Set(rangeBetween(ordered.map(f => f.path), anchor, p)));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setChosen(prev => { const next = new Set(prev); if (next.has(p)) next.delete(p); else next.add(p); return next; });
      setAnchor(p);
      return;
    }
    setChosen(new Set([p]));
    setAnchor(p);
    // A plain click on a sound plays it: there is nothing else to look at.
    const f = byPath.get(p);
    if (f?.kind === 'audio' && p !== playingPath) playSound(f);
    // A plain click on a film plays it, the music waits (filmLink).
    setClickedFilm(f?.kind === 'video' ? p : null);
  };

  const openWith = useCallback(async function openWithImpl(file: { path: string }) {
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.openFile({ path: file.path }), 'explorer.openFile');
      if (!res?.success) setNotice(say(res?.error));
    } catch (err) {
      console.error('[Explorer] openFile failed:', err);
      setNotice(say(err instanceof Error ? err.message : String(err)));
    }
  }, [say]);

  const onOpen = (p: string) => {
    const f = byPath.get(p);
    if (!f) return;
    if (f.kind === 'audio') { playSound(f); return; }
    if (openDoc(f.path, f.name)) return;
    if (isViewable(f)) {
      const i = viewable.findIndex(v => v.path === p);
      if (i >= 0) setLightbox(i);
      return;
    }
    void openWith(f);
  };

  /** The right-click: a Markdown note offers « Make a video » (doc 245 §11.1); other files keep no menu. */
  const onMenu = (p: string, e: MouseEvent) => {
    const f = byPath.get(p);
    // The same extensions main reads as notes (noteFilmSource `isMd`).
    if (!f || !/\.(md|markdown)$/i.test(f.name)) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, path: f.path, name: f.name });
  };

  const sendToChat = (list: ExplorerFileRow[]) => {
    const refs: MnemoImageRef[] = list.filter(f => f.kind === 'image').map(f => ({ filePath: f.path, fileName: f.name }));
    if (refs.length === 0 || !canSendToChat) return;
    window.dispatchEvent(new CustomEvent('mnemo:attach-images', { detail: { images: refs } }));
    setNotice(t('explorer.sentToChat', { count: refs.length }));
  };

  const onDragStart = (p: string, e: DragEvent) => {
    const list = chosen.has(p) ? chosenFiles : [byPath.get(p)].filter((f): f is ExplorerFileRow => !!f);
    if (!chosen.has(p)) { setChosen(new Set([p])); setAnchor(p); }
    const refs: MnemoImageRef[] = list.filter(f => f.kind === 'image').map(f => ({ filePath: f.path, fileName: f.name }));
    if (refs.length === 0) { e.preventDefault(); return; }
    e.dataTransfer.setData(MNEMO_IMAGES_MIME, JSON.stringify(refs));
    e.dataTransfer.setData('text/plain', refs.map(r => r.filePath).join('\n'));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const onWallKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    if (e.key === 'Escape' && chosen.size) { e.preventDefault(); setChosen(new Set()); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setChosen(new Set(files.map(f => f.path))); return; }
    if (e.key === 'Enter' && single) { e.preventDefault(); onOpen(single.path); }
  };

  // One state update per frame for every thumbnail that loaded in it: a Map
  // copy per picture is quadratic on a folder of thousands.
  const onAspect = useCallback(function onAspectImpl(p: string, ar: number) {
    aspectBuffer.current.set(p, ar);
    if (aspectFrame.current !== null) return;
    aspectFrame.current = requestAnimationFrame(() => {
      aspectFrame.current = null;
      const batch = aspectBuffer.current;
      aspectBuffer.current = new Map();
      setAspects(prev => {
        let changed = false;
        const next = new Map(prev);
        for (const [k, v] of batch) if (next.get(k) !== v) { next.set(k, v); changed = true; }
        return changed ? next : prev;
      });
    });
  }, []);

  // ── Lot 4: a year picked on the rail is loaded until it arrives ───────────
  useEffect(function seekPendingYear() {
    if (pendingYear === null || prefs.layout !== 'timeline') return;
    const verdict = yearSeek(files, pendingYear, total);
    if (verdict === 'found') {
      const key = firstGroupOfYear(groupByMonth(files, lang)).get(pendingYear);
      const el = key ? scrollRef.current?.querySelector(`#${CSS.escape(groupAnchor(key))}`) : null;
      // Optional call: jsdom has no layout, and so no scrollIntoView.
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      setPendingYear(null);
      return;
    }
    if (verdict === 'gone') {
      setNotice(t('explorer.yearGone', { year: pendingYear }));
      setPendingYear(null);
      return;
    }
    if (!loading) void loadPage(files.length);
  }, [pendingYear, files, total, loading, prefs.layout, lang, loadPage, t]);

  // ── Places: add / remove ──────────────────────────────────────────────────
  const addPlace = async () => {
    setPlaceBusy(true);
    try {
      // ⛔ No deadline: the OS folder dialog stays open as long as the person
      // reads their folders (doc 119 §15). `placeBusy` is the latch that keeps
      // a second dialog from opening over it.
      const res = await window.mnemo.explorer.addPlace();
      if (!aliveRef.current) return;
      if (!res?.success) { setNotice(say(res?.error)); return; }
      if (res.data?.path) {
        await loadPlaces();
        setPath(res.data.path);
        setDrawer(false);
      }
    } catch (err) {
      console.error('[Explorer] addPlace failed:', err);
      if (aliveRef.current) setNotice(say(err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setPlaceBusy(false);
    }
  };

  const removePlace = async (p: string) => {
    setPlaceBusy(true);
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.removePlace({ path: p }), 'explorer.removePlace');
      if (!aliveRef.current) return;
      if (!res?.success) { setNotice(say(res?.error)); return; }
      const next = await loadPlaces();
      if (path && withinFolder(path, p)) setPath(next ? initialPath(next, null) : null);
    } catch (err) {
      console.error('[Explorer] removePlace failed:', err);
      if (aliveRef.current) setNotice(say(err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setPlaceBusy(false);
    }
  };

  const openFolder = (p: string) => { setPath(p); setDrawer(false); };

  const onMemoryChanged = async (line: string) => {
    setNotice(line);
    await loadPlaces();
    void loadPage(0);
  };

  // A notice is a passing line, not a state: it fades after a while.
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, [notice]);

  // ── Render ────────────────────────────────────────────────────────────────
  const { narrow, showPreview, noteBeside } = columnsOf(width, chosenFiles.length, !!note);

  const ctx: FilesTabCtx = {
    t, lang, narrow, drawer, setDrawer, showPreview, noteBeside, places, placesError, placeBusy, path, setPath,
    openFolder, addPlace, removePlace, listing, query, setQuery, q, prefs, setPrefs, loadPlaces, loadPage, kind, setKind,
    player, sort, notice, scrollRef, sentinelRef, onWallKey, chosen, setChosen, onMemoryChanged, seen, seenPaths,
    listError, say, keyError, loading, mediaKey, files, total, hasMore, playingPath, aspects, onAspect, onPick, onOpen,
    onDragStart, onMenu, pendingYear, setPendingYear, single, chosenFiles, canSendToChat, sendToChat, openDoc, playSound,
    film, clickedFilm, note, setNote, openWith, pdfLeave,
  };

  const { farDeck, farMini } = farLayoutOf(far, farFolder, files, !!player.queue, farVideo);
  const playAllFromAfar = () => { if (listing) { setFarFolder(false); player.play(listing.path, sort, null); } };
  const backToDeck = () => { setFarVideoState(null); setFarFolder(false); };
  const jumpTo = (track: Parameters<typeof player.play>[2]) => { if (player.queue) player.play(player.queue.folder, sort, track); };

  return (
    <WidgetShell
      {...props}
      icon="🗂"
      title={t('explorer.title').toUpperCase()}
      initW={1180} initH={760} minW={460} minH={380}
      headerActions={far ? undefined : <ExplorerTabs tab={tab} onTab={setTab} t={t} />}
      hasFarView
      beforeClose={(proceed) => guardedLeave(pdfLeave, proceed)}
    >
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* Hidden, never removed: the player's wrapper must keep its place in the tree. */}
      <div style={{ flex: 1, minHeight: 0, display: farDeck ? 'none' : undefined }}>
      {far ? (
        <ExplorerFar
          {...farFolderOf(listing)}
          files={files}
          mediaKey={mediaKey}
          video={farVideo}
          t={t}
          onOpen={onOpen}
          onPlayAll={playAllFromAfar}
          onVideo={setFarVideo}
          onDeck={player.queue ? backToDeck : undefined}
          film={film}
          startAt={farStart}
        />
      ) : (
        <div ref={rootRef} style={{ height: '100%', display: 'flex', flexDirection: 'column', padding: 10, boxSizing: 'border-box', minHeight: 0 }}>
          {tab === 'files' ? <ExplorerFilesTab ctx={ctx} /> : (
            <Suspense fallback={<div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}>
              <ErrorBoundary fallbackLabel="ImageGalleryWidget" surface="explorer:images">
                <ImageGalleryWidget {...props} embedded />
              </ErrorBoundary>
            </Suspense>
          )}
        </div>
      )}
      </div>
      {/* Outside the far/near switch: the one <audio> must not remount when the camera moves. */}
      <div style={playerSlotStyle(far, farDeck, farMini)}>
        <ExplorerPlayer
          queue={player.queue}
          mediaKey={mediaKey}
          fetching={player.fetching}
          cutAt={player.cutAt}
          view={playerViewOf(far, farDeck, farMini)}
          onMusicPlay={() => filmEl.current?.pause()}
          widgetId={props.id}
          onFolder={() => setFarFolder(true)}
          pauseToken={pauseToken}
          t={t}
          onNext={player.next}
          onPrev={player.prev}
          onShuffle={player.toggleShuffle}
          onRepeat={player.cycleRepeat}
          onClose={player.close}
          onJump={jumpTo}
        />
      </div>
      </div>
      {menu && (
        <ContextMenuShell x={menu.x} y={menu.y} title={menu.name} onClose={closeMenu}>
          <button type="button" role="menuitem" style={menuItemStyle}
            onClick={() => { openVideoNote({ kind: 'note', path: menu.path }); setMenu(null); }}>
            <Video size={14} />{t('videoNote.explorerMenu')}
          </button>
        </ContextMenuShell>
      )}
      {lightbox !== null && mediaKey && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="ExplorerLightbox" surface="explorer:lightbox">
            <ExplorerLightbox
              items={viewable}
              canSendToChat={canSendToChat}
              index={Math.min(lightbox, Math.max(0, viewable.length - 1))}
              mediaKey={mediaKey}
              t={t}
              onIndex={setLightbox}
              onClose={() => setLightbox(null)}
              onOpenWith={(f) => { void openWith(f); }}
              onSendToChat={(f) => sendToChat([f])}
              film={film}
            />
          </ErrorBoundary>
        </Suspense>
      )}
    </WidgetShell>
  );
}

/** How wide the window is decides the drawer, the preview column and where a document opens. */
function columnsOf(width: number, chosenCount: number, hasNote: boolean) {
  const narrow = width > 0 && width < SIDEBAR_MIN_W;
  const wide = width >= PREVIEW_MIN_W;
  return { narrow, showPreview: wide && chosenCount > 0 && !hasNote, noteBeside: wide && hasNote };
}

/** What « Montre-moi » looks in: the folder on screen, by what its pictures show when it is in memory. */
function seenSearchOf(listing: ExplorerListing | null, q: string, mediaKey: string | null) {
  return {
    query: listing ? q : '',
    workspaceIds: listing?.vaultId ? [listing.vaultId] : null,
    folder: listing?.path ?? null,
    mediaKey,
    nameOnly: !listing || listing.memory !== 'mem' || !listing.vaultId,
    debounceMs: 0,
  };
}

/** The far view's deck and mini strip. */
function farLayoutOf(far: boolean, farFolder: boolean, files: ExplorerFileRow[], hasQueue: boolean, farVideo: string | null) {
  // From afar with music playing, the player is the view (the deck).
  const farDeck = far && !farFolder && farMode(files, hasQueue, farVideo) === 'player';
  // From afar, a film over queued music: the music waits in a strip above the film.
  const farMini = far && hasQueue && farMode(files, hasQueue, farVideo) === 'video';
  return { farDeck, farMini };
}

/** The folder as the far view names it. */
function farFolderOf(listing: ExplorerListing | null) {
  return {
    folderName: listing?.name ?? null,
    memory: listing?.memory ?? null,
    total: listing ? listing.total : null,
  };
}

/** Where the one player sits: under the window, as the deck, as a strip, or hidden. */
function playerViewOf(far: boolean, farDeck: boolean, farMini: boolean) {
  return !far ? 'bar' : farDeck ? 'far' : farMini ? 'mini' : 'hidden';
}

function playerSlotStyle(far: boolean, farDeck: boolean, farMini: boolean) {
  return { padding: far ? 0 : '0 10px 10px', ...(farDeck ? { flex: 1, minHeight: 0 } : {}), ...(farMini ? { order: -1 } : {}) };
}
