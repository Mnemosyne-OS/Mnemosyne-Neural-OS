// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The explorer window's Files tab (doc 174): the places, the toolbar, the kind
 * filter, the wall of files, the preview column and the document panel.
 * Drawn by ExplorerWidget, which owns every state and every handler and hands
 * them over as one `ctx`.
 */
import { Suspense, type Dispatch, type DragEvent, type KeyboardEvent, type MouseEvent, type MutableRefObject, type SetStateAction } from 'react';
import type { useI18n } from '../../../i18n/useI18n';
import {
  ArrowDownAZ, ArrowDownWideNarrow, ArrowUp, CalendarClock, CalendarDays, FolderOpen, Grid2x2, Grid3x3, Images, LayoutDashboard,
  LayoutGrid, List, ListMusic, Loader2, PanelLeft, RefreshCw, Search, Shapes, Square, X,
} from 'lucide-react';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import ExplorerSidebar from './ExplorerSidebar';
import ExplorerFiles from './ExplorerFiles';
import ExplorerPreview from './ExplorerPreview';
import ExplorerMemoryCard from './ExplorerMemoryCard';
import ExplorerSeen from './ExplorerSeen';
import ExplorerYearRail from './ExplorerYearRail';
import { docPanelKind, type DocPanelKind } from './noteText';
import type { PdfLeaveGuard } from './pdfLeaveGuard';
import type { FilmLink } from './filmLink';
import type { ExplorerListing, ExplorerPlaces } from './explorerTypes';
import type { FolderPlayer } from './useFolderPlayer';
import type {
  ExplorerFileRow, ExplorerKind, ExplorerLayout, ExplorerSize, ExplorerSort, SeenState, ViewPrefs,
} from './explorerView';
import { chip, glass, iconButton, iconButtonOn } from './explorerStyles';

const ExplorerNote = lazyWithRetry(() => import('./ExplorerNote'), { name: 'ExplorerNote' });
const ExplorerPdf = lazyWithRetry(() => import('./ExplorerPdf'), { name: 'ExplorerPdf' });

type T = ReturnType<typeof useI18n>['t'];
export type Tab = 'files' | 'images';
export type KindFilter = 'all' | ExplorerKind;
export type OpenNote = { path: string; name: string; kind: DocPanelKind };

const KIND_ORDER: KindFilter[] = ['all', 'image', 'video', 'audio', 'doc', 'other'];

const layoutButtons: Array<[ExplorerLayout, typeof LayoutGrid, string]> = [
  ['mosaic', LayoutDashboard, 'explorer.layoutMosaic'],
  ['grid', LayoutGrid, 'explorer.layoutGrid'],
  ['list', List, 'explorer.layoutList'],
  ['timeline', CalendarDays, 'explorer.layoutTimeline'],
];
// Four choices are tiles, not a drop-down (skill style-cartouche §3 and §6).
const sortButtons: Array<[ExplorerSort, typeof LayoutGrid, string]> = [
  ['name', ArrowDownAZ, 'explorer.sortName'],
  ['date', CalendarClock, 'explorer.sortDate'],
  ['size', ArrowDownWideNarrow, 'explorer.sortSize'],
  ['kind', Shapes, 'explorer.sortKind'],
];
const sizeButtons: Array<[ExplorerSize, typeof LayoutGrid, string]> = [
  ['s', Grid3x3, 'explorer.sizeSmall'],
  ['m', Grid2x2, 'explorer.sizeMedium'],
  ['l', Square, 'explorer.sizeLarge'],
];

/** Everything the Files tab shows or does, owned by ExplorerWidget. */
export interface FilesTabCtx {
  t: T;
  lang: string;
  narrow: boolean;
  drawer: boolean;
  setDrawer: Dispatch<SetStateAction<boolean>>;
  showPreview: boolean;
  noteBeside: boolean;
  places: ExplorerPlaces | null;
  placesError: string | null;
  placeBusy: boolean;
  path: string | null;
  setPath: (path: string | null) => void;
  openFolder: (path: string) => void;
  addPlace: () => Promise<void>;
  removePlace: (path: string) => Promise<void>;
  listing: ExplorerListing | null;
  query: string;
  setQuery: (query: string) => void;
  q: string;
  prefs: ViewPrefs;
  setPrefs: (patch: Partial<ViewPrefs>) => void;
  loadPlaces: () => Promise<ExplorerPlaces | null>;
  loadPage: (offset: number) => Promise<void>;
  kind: KindFilter;
  setKind: (kind: KindFilter) => void;
  player: FolderPlayer;
  sort: ExplorerSort;
  notice: string | null;
  scrollRef: MutableRefObject<HTMLDivElement | null>;
  sentinelRef: MutableRefObject<HTMLDivElement | null>;
  onWallKey: (e: KeyboardEvent) => void;
  chosen: Set<string>;
  setChosen: (chosen: Set<string>) => void;
  onMemoryChanged: (line: string) => Promise<void>;
  seen: SeenState;
  seenPaths: string[];
  listError: string | null;
  say: (code: string | undefined | null) => string;
  keyError: string | null;
  loading: boolean;
  mediaKey: string | null;
  files: ExplorerFileRow[];
  total: number;
  hasMore: boolean;
  playingPath: string | null;
  aspects: ReadonlyMap<string, number>;
  onAspect: (path: string, ar: number) => void;
  onPick: (path: string, e: MouseEvent) => void;
  onOpen: (path: string) => void;
  onDragStart: (path: string, e: DragEvent) => void;
  onMenu: (path: string, e: MouseEvent) => void;
  pendingYear: number | null;
  setPendingYear: (year: number | null) => void;
  single: ExplorerFileRow | null;
  chosenFiles: ExplorerFileRow[];
  canSendToChat: boolean;
  sendToChat: (list: ExplorerFileRow[]) => void;
  openDoc: (path: string, name: string) => boolean;
  playSound: (f: ExplorerFileRow) => void;
  film: FilmLink;
  clickedFilm: string | null;
  note: OpenNote | null;
  setNote: (note: OpenNote | null) => void;
  openWith: (file: { path: string }) => Promise<void>;
  pdfLeave: PdfLeaveGuard;
}

/** Files and Images, in the window's header. */
export function ExplorerTabs({ tab, onTab, t }: { tab: Tab; onTab: (tab: Tab) => void; t: T }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      <button type="button" aria-pressed={tab === 'files'} style={{ ...chip(tab === 'files'), height: 24, padding: '0 9px', fontSize: 11 }} onClick={() => onTab('files')}>
        <FolderOpen size={12} />{t('explorer.tabFiles')}
      </button>
      <button type="button" aria-pressed={tab === 'images'} style={{ ...chip(tab === 'images'), height: 24, padding: '0 9px', fontSize: 11 }} onClick={() => onTab('images')}>
        <Images size={12} />{t('explorer.tabImages')}
      </button>
    </div>
  );
}

/** The places, their error, or the wait for them. */
function PlacesPane({ ctx }: { ctx: FilesTabCtx }) {
  const { places, placesError, path, placeBusy, t } = ctx;
  return places ? (
    <ExplorerSidebar places={places} current={path} busy={placeBusy} t={t} onOpen={ctx.openFolder} onAdd={() => { void ctx.addPlace(); }} onRemove={(p) => { void ctx.removePlace(p); }} />
  ) : placesError ? (
    <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)', padding: 8 }}>{placesError}</div>
  ) : (
    <div style={{ padding: 10, color: 'var(--text-muted)' }}><Loader2 size={14} className="mnemo-spin" /></div>
  );
}

/** Where the window is: the folder's name over its path. */
function FolderTitle({ listing, path }: { listing: ExplorerListing | null; path: string | null }) {
  return (
    <div title={listing?.path ?? path ?? ''} style={{ minWidth: 0, flex: '1 1 140px', display: 'flex', flexDirection: 'column' }}>
      <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{listing?.name ?? '—'}</span>
      <span style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl', textAlign: 'left' }}>
        {listing?.path ?? path ?? ''}
      </span>
    </div>
  );
}

/** The search by name, with its clear button. */
function SearchBox({ query, setQuery, t }: { query: string; setQuery: (query: string) => void; t: T }) {
  return (
    <label style={{ ...glass, display: 'flex', alignItems: 'center', gap: 6, height: 32, borderRadius: 10, padding: '0 9px', flex: '1 1 180px', maxWidth: 320 }}>
      <Search size={13} style={{ color: 'var(--text-muted)', flex: '0 0 auto' }} />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('explorer.searchPlaceholder')}
        aria-label={t('explorer.searchPlaceholder')}
        style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: 12, boxShadow: 'none', backdropFilter: 'none' }}
      />
      {query && (
        <button type="button" style={{ ...iconButton, width: 20, height: 20 }} title={t('explorer.clearSearch')} aria-label={t('explorer.clearSearch')} onClick={() => setQuery('')}>
          <X size={12} />
        </button>
      )}
    </label>
  );
}

/** Layout, size and sort tiles: how the wall is shown. */
function ViewTiles({ prefs, setPrefs, t }: { prefs: ViewPrefs; setPrefs: (patch: Partial<ViewPrefs>) => void; t: T }) {
  return (
    <>
      <div role="group" aria-label={t('explorer.layout')} style={{ ...glass, display: 'flex', gap: 2, padding: 2, borderRadius: 11 }}>
        {layoutButtons.map(([id, Icon, key]) => (
          <button key={id} type="button" aria-pressed={prefs.layout === id} title={t(key)} aria-label={t(key)}
            style={prefs.layout === id ? iconButtonOn : iconButton} onClick={() => setPrefs({ layout: id })}>
            <Icon size={15} />
          </button>
        ))}
      </div>
      {prefs.layout !== 'list' && (
        <div role="group" aria-label={t('explorer.size')} style={{ ...glass, display: 'flex', gap: 2, padding: 2, borderRadius: 11 }}>
          {sizeButtons.map(([id, Icon, key]) => (
            <button key={id} type="button" aria-pressed={prefs.size === id} title={t(key)} aria-label={t(key)}
              style={prefs.size === id ? iconButtonOn : iconButton} onClick={() => setPrefs({ size: id })}>
              <Icon size={14} />
            </button>
          ))}
        </div>
      )}
      {prefs.layout !== 'timeline' && (
        <div role="group" aria-label={t('explorer.sort')} style={{ ...glass, display: 'flex', gap: 2, padding: 2, borderRadius: 11 }}>
          {sortButtons.map(([id, Icon, key]) => (
            <button key={id} type="button" aria-pressed={prefs.sort === id} title={t(key)} aria-label={t(key)}
              style={prefs.sort === id ? iconButtonOn : iconButton} onClick={() => setPrefs({ sort: id })}>
              <Icon size={14} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Toolbar: where, search, how it is shown. */
function Toolbar({ ctx }: { ctx: FilesTabCtx }) {
  const { narrow, drawer, listing, t } = ctx;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {narrow && (
        <button type="button" style={drawer ? iconButtonOn : iconButton} title={t('explorer.places')} aria-label={t('explorer.places')} onClick={() => ctx.setDrawer(d => !d)}>
          <PanelLeft size={15} />
        </button>
      )}
      <button
        type="button"
        style={iconButton}
        disabled={!listing?.parent}
        title={t('explorer.up')}
        aria-label={t('explorer.up')}
        onClick={() => { if (listing?.parent) ctx.setPath(listing.parent); }}
      ><ArrowUp size={15} /></button>
      <FolderTitle listing={listing} path={ctx.path} />
      <SearchBox query={ctx.query} setQuery={ctx.setQuery} t={t} />
      <ViewTiles prefs={ctx.prefs} setPrefs={ctx.setPrefs} t={t} />
      <button type="button" style={iconButton} title={t('explorer.refresh')} aria-label={t('explorer.refresh')} onClick={() => { void ctx.loadPlaces(); void ctx.loadPage(0); }}>
        <RefreshCw size={14} />
      </button>
    </div>
  );
}

/** Kind filter, with the counts of the whole folder. */
function KindRow({ listing, ctx }: { listing: ExplorerListing; ctx: FilesTabCtx }) {
  const { kind, t } = ctx;
  return (
    <div style={{ display: 'flex', gap: 5, overflowX: 'auto', flex: '0 0 auto' }}>
      {KIND_ORDER.filter(k => k === 'all' || listing.counts[k] > 0).map(k => (
        <button key={k} type="button" aria-pressed={kind === k} style={chip(kind === k)} onClick={() => ctx.setKind(k)}>
          {t(`explorer.kind.${k}`)}<span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>{listing.counts[k]}</span>
        </button>
      ))}
      {listing.counts.audio > 0 && (
        <button type="button" style={{ ...chip(false), marginLeft: 'auto' }} onClick={() => ctx.player.play(listing.path, ctx.sort, null)}>
          <ListMusic size={13} />{t('explorer.player.playFolder', { count: listing.counts.audio })}
        </button>
      )}
    </div>
  );
}

/** The files of a folder read with its key, and what is said under them. */
function WallFiles({ listing, mediaKey, ctx }: { listing: ExplorerListing; mediaKey: string; ctx: FilesTabCtx }) {
  const { q, total, files, t } = ctx;
  return (
    <>
      {q && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.byName', { count: total })}</div>}
      <ExplorerFiles
        files={files}
        folders={q ? null : listing.folders}
        layout={ctx.prefs.layout}
        size={ctx.prefs.size}
        mediaKey={mediaKey}
        chosen={ctx.chosen}
        playingPath={ctx.playingPath}
        aspects={ctx.aspects}
        lang={ctx.lang}
        t={t}
        onAspect={ctx.onAspect}
        onPick={ctx.onPick}
        onOpen={ctx.onOpen}
        onOpenFolder={ctx.openFolder}
        onDragStart={ctx.onDragStart}
        onMenu={ctx.onMenu}
      />
      {listing.total === 0 && (listing.folders?.length ?? 0) === 0 && (
        <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>{t(q ? 'explorer.nothingNamed' : 'explorer.emptyFolder')}</div>
      )}
      {listing.statFailed > 0 && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('explorer.statFailed', { count: listing.statFailed })}</div>
      )}
      <div ref={ctx.sentinelRef} style={{ height: 1 }} />
      {ctx.hasMore && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 8, color: 'var(--text-muted)', fontSize: 11.5, gap: 6, alignItems: 'center' }}>
          {ctx.loading && <Loader2 size={12} className="mnemo-spin" />}
          {t('explorer.shownOf', { shown: files.length, total })}
        </div>
      )}
    </>
  );
}

/** The messages above the files: no place, a listing error, no media key, the first wait. */
function WallStates({ ctx }: { ctx: FilesTabCtx }) {
  const { path, places, listError, keyError, loading, listing, mediaKey, t } = ctx;
  return (
    <>
      {!path && places && (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>{t('explorer.noPlace')}</div>
      )}
      {listError && <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-text)' }}>{ctx.say(listError)}</div>}
      {keyError && <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger-text)' }}>{t('explorer.error.NO_MEDIA_KEY', { error: keyError })}</div>}
      {loading && !listing && <div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}

      {listing && !mediaKey && !keyError && (
        <div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>
      )}
    </>
  );
}

/** The wall: the memory card, the pictures found by what they show, the files. */
function Wall({ ctx }: { ctx: FilesTabCtx }) {
  const { listing, places, mediaKey, chosen, t } = ctx;
  return (
    <div
      ref={ctx.scrollRef}
      tabIndex={0}
      onKeyDown={ctx.onWallKey}
      onMouseDown={(e) => { if (e.target === e.currentTarget && chosen.size) ctx.setChosen(new Set()); }}
      style={{ flex: 1, minWidth: 0, overflowY: 'auto', outline: 'none', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 2 }}
    >
      {listing && places && <ExplorerMemoryCard listing={listing} places={places} t={t} onChanged={(line) => { void ctx.onMemoryChanged(line); }} />}
      {ctx.q && <ExplorerSeen seen={ctx.seen} t={t} onOpen={(i) => {
        window.dispatchEvent(new CustomEvent('mnemo:open-images', { detail: { paths: ctx.seenPaths, startIndex: i } }));
      }} />}

      <WallStates ctx={ctx} />
      {listing && mediaKey && <WallFiles listing={listing} mediaKey={mediaKey} ctx={ctx} />}
    </div>
  );
}

/** The preview column: the one file chosen, or how many. */
function PreviewPane({ ctx }: { ctx: FilesTabCtx }) {
  const { single, chosenFiles, playingPath, t } = ctx;
  return (
    <div style={{ minHeight: 0, overflowY: 'auto' }}>
      <ExplorerPreview
        key={single?.path ?? 'many'}
        file={single}
        chosenCount={chosenFiles.length}
        chosenImages={chosenFiles.filter(f => f.kind === 'image').length}
        canSendToChat={ctx.canSendToChat}
        mediaKey={ctx.mediaKey ?? ''}
        lang={ctx.lang}
        t={t}
        onFullscreen={() => { if (single) ctx.onOpen(single.path); }}
        onSendToChat={() => ctx.sendToChat(chosenFiles)}
        onOpenHere={single && docPanelKind(single.name) ? () => { ctx.openDoc(single.path, single.name); } : undefined}
        playing={!!single && single.path === playingPath}
        onPlay={() => { if (single) ctx.playSound(single); }}
        film={ctx.film}
        autoPlay={!!single && single.path === ctx.clickedFilm}
      />
    </div>
  );
}

/** The document open in the side panel (§15, §17): a PDF or a note. */
function NotePane({ note, ctx }: { note: OpenNote; ctx: FilesTabCtx }) {
  const { t } = ctx;
  return (
    <div style={ctx.noteBeside ? { minHeight: 0 } : { position: 'absolute', inset: 0, zIndex: 6, minHeight: 0 }}>
      <Suspense fallback={<div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}>
        <ErrorBoundary fallbackLabel="ExplorerNote" surface="explorer:note">
          {note.kind === 'pdf' ? (
            <ExplorerPdf
              key={note.path}
              path={note.path}
              name={note.name}
              t={t}
              onClose={() => ctx.setNote(null)}
              onOpenWith={() => { void ctx.openWith({ path: note.path }); }}
              leaveGuard={ctx.pdfLeave}
            />
          ) : (
          <ExplorerNote
            key={note.path}
            path={note.path}
            name={note.name}
            t={t}
            onClose={() => ctx.setNote(null)}
            onOpenWith={() => { void ctx.openWith({ path: note.path }); }}
            onOpenNote={(p) => { ctx.openDoc(p, p.split(/[\\/]/).pop() ?? p); }}
            plain={note.kind === 'text'}
          />
          )}
        </ErrorBoundary>
      </Suspense>
    </div>
  );
}

/** The Files tab: places, toolbar, kinds, wall, rail, preview and document. */
export function ExplorerFilesTab({ ctx }: { ctx: FilesTabCtx }) {
  const { narrow, drawer, showPreview, noteBeside, listing, note, t } = ctx;
  return (
    <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : `220px minmax(0, 1fr)${showPreview ? ' 300px' : noteBeside ? ' minmax(380px, 1.15fr)' : ''}`, gap: 10, position: 'relative' }}>
      {!narrow && <div style={{ minHeight: 0, overflowY: 'auto', paddingRight: 2 }}><PlacesPane ctx={ctx} /></div>}
      {narrow && drawer && (
        <div style={{ ...glass, position: 'absolute', zIndex: 5, top: 0, left: 0, bottom: 0, width: 'min(280px, 86%)', borderRadius: 12, padding: 8, overflowY: 'auto', background: 'var(--bg-menu)' }}>
          <PlacesPane ctx={ctx} />
        </div>
      )}

      <div style={{ minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Toolbar ctx={ctx} />

        {listing && listing.counts.all > 0 && <KindRow listing={listing} ctx={ctx} />}

        {ctx.notice && <div role="status" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{ctx.notice}</div>}

        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 6 }}>
          <Wall ctx={ctx} />
          {ctx.prefs.layout === 'timeline' && listing?.years && (
            <ExplorerYearRail years={listing.years} pending={ctx.pendingYear} t={t} onPick={ctx.setPendingYear} />
          )}
        </div>
      </div>

      {showPreview && <PreviewPane ctx={ctx} />}

      {note && <NotePane note={note} ctx={ctx} />}
    </div>
  );
}
