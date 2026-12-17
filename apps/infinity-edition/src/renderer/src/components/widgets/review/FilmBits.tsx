// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FilmBits — the small pieces the library and a film's page share (doc 244 §6-§7).
 *
 *  - `VideoPill`: one video of a film, as a flag (or a shape, or its own title
 *    in a series), its version and its state. The colour follows the state:
 *    the accent for what waits for the person, warning for a change asked,
 *    success for approved, danger for rejected.
 *  - `FilmMarks`: pin, favourite, put aside and delete, one icon each.
 *  - `FilmMenu`: the "⋯" menu of a film. Its collection; on a film's page
 *    also join with another film, make a video a film of its own, delete one
 *    video. It closes on a click outside or
 *    Escape, and every action is a button (keyboard, screen reader).
 *  - `PlatformRow`: the platforms of a film's videos, icons only, their names
 *    in the label.
 *
 * @module widgets/review/FilmBits
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useDockLensPrefs, useReducedMotion } from '../../shell/nav/dockLensPrefs';
import { useDockLens } from '../../shell/nav/useDockLens';
import { placePopover, PEEK_MAX_HEIGHT, PEEK_SCREEN_MARGIN, PEEK_WIDTH } from '../agenda/agendaPeekModel';
import { copyFilm, dragFilmOut, openFilmFolder } from './filmActions';
import { LangFlag } from './LangFlag';
import { PlatformIcon } from './PlatformIcon';
import { ReviewIcon } from './ReviewIcon';
import { formatRatio, platformName, PLATFORMS, type Film, type FilmVideo, type Platform, type VideoLabel } from './reviewFilms';
import { FILM_LANGS, langName, type FilmLang, type PanelCategory } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;

/** A video's name for a screen reader and a tooltip: "français", "16:9", "Hero", "anglais 2"; empty for a film's only video. */
function videoName(label: VideoLabel, uiLang: string): string {
  const parts: string[] = [];
  if (label.title) parts.push(label.title);
  else if (label.lang) parts.push(langName(label.lang as FilmLang, uiLang));
  if (label.format) parts.push(formatRatio(label.format));
  if (label.index !== null) parts.push(String(label.index));
  return parts.join(' ');
}

/** One video of a film: a button on a card or a tab of the page, a plain chip elsewhere. */
export function VideoPill({ video, label, t, uiLang, chosen = false, onClick, role }: {
  video: FilmVideo; label: VideoLabel; t: T; uiLang: string; chosen?: boolean; onClick?: () => void; role?: 'tab';
}) {
  const h = video.head;
  const state = t(`review.state.${h.state}`);
  const name = [videoName(label, uiLang), `V${h.version}`, state].filter(Boolean).join(' · ');
  const flag = label.lang && (FILM_LANGS as readonly string[]).includes(label.lang) ? label.lang as FilmLang : null;
  const body = (
    <>
      {flag && <LangFlag lang={flag} label={langName(flag, uiLang)} />}
      {label.lang && !flag && <span className="rv-pill-code">{label.lang.toUpperCase()}</span>}
      {label.title && <span className="rv-pill-title">{label.title}</span>}
      {label.format && <span className="rv-pill-ratio">{formatRatio(label.format)}</span>}
      {label.index !== null && <span className="rv-pill-code">{label.index}</span>}
      <span className="rv-pill-v">v{h.version}</span>
      <span className={`rv-dot rv-dot-${h.state}`} aria-hidden />
    </>
  );
  const cls = `rv-pill rv-pill-${h.state}${video.aside ? ' aside' : ''}${chosen ? ' chosen' : ''}`;
  if (!onClick) return <span className={cls} title={name} aria-label={name} role="img">{body}</span>;
  return (
    <button className={cls} title={name} aria-label={name} onClick={onClick}
      {...(role === 'tab' ? { role: 'tab', 'aria-selected': chosen } : { 'aria-pressed': chosen })}>
      {body}
    </button>
  );
}

/** The platforms of a film's videos, in the list order: icons, their names in the label. */
export function PlatformRow({ film, t }: { film: Film; t: T }) {
  const used = PLATFORMS.filter((p) => film.videos.some((v) => !v.aside && v.platforms.includes(p)));
  if (!used.length) return null;
  const names = used.map(platformName).join(', ');
  return (
    <span className="rv-platforms" role="img" aria-label={t('review.platform.on', { names })} title={names}>
      {used.map((p: Platform) => <PlatformIcon key={p} platform={p} size={14} />)}
    </span>
  );
}

/** What a film's menu can change: the same marks `review:flags` takes (doc 244 §11). */
export interface FilmPatch {
  pinned?: boolean;
  favourite?: boolean;
  aside?: boolean;
  category?: string | null;
}

export interface FilmMenuProps {
  film: Film;
  t: T;
  categories: readonly PanelCategory[];
  /** Marks every video of the film. */
  onMark: (patch: FilmPatch) => void;
  /** Creates a collection and puts the film in it; answers whether it worked (the window says why not). */
  onNewCollection: (name: string) => Promise<boolean>;
  /** On a film's page: join it with another film. */
  onJoin?: () => void;
  /** On a film's page with several videos: make the video shown a film of its own. */
  onSplit?: () => void;
  /** On a film's page with several videos: delete the video shown only. */
  onDeleteVideo?: () => void;
}

/** What a share says once done or refused; the window that holds the buttons shows it. */
export interface ShareNote {
  ok: string | null;
  error: string | null;
}

/**
 * One video's file, shared (doc 196 §19): its folder opened on the PC with
 * the file selected, the file copied (Ctrl+V pastes it in a conversation),
 * or dragged into another app. On the card and in the film page's header:
 * the rebuild had left them in Prepare only (Tony, 2026-11-17: « c'est
 * passé où mes options de partage »). A missing file offers none.
 */
export function FileShare({ id, t, disabled = false, onNote }: { id: string; t: T; disabled?: boolean; onNote: (note: ShareNote) => void }) {
  const folder = async () => {
    const res = await openFilmFolder({ id });
    onNote({ ok: null, error: res.ok ? null : t('review.folder.failed', { error: res.error }) });
  };
  const copy = async () => {
    const res = await copyFilm({ id });
    onNote(res.ok
      ? { ok: t(res.data === 'file' ? 'review.share.copiedFile' : 'review.share.copiedPath'), error: null }
      : { ok: null, error: t('review.share.failed', { error: res.error }) });
  };
  return (
    <span className="rv-share">
      <button className="rv-icon" data-dock-lens="" disabled={disabled} aria-label={t('review.folder.hint')} title={t('review.folder.hint')}
        onClick={(e) => { e.stopPropagation(); void folder(); }}>
        <ReviewIcon name="folder" />
      </button>
      <button className="rv-icon" data-dock-lens="" disabled={disabled} aria-label={t('review.share.copyHint')} title={t('review.share.copyHint')}
        onClick={(e) => { e.stopPropagation(); void copy(); }}>
        <ReviewIcon name="copy" />
      </button>
      {!disabled && (
        // The native drag of Electron: dragFilmOut stops the event, so the card never starts its own drag.
        <span className="rv-icon rv-drag-out" data-dock-lens="" role="img" draggable aria-label={t('review.share.drag')} title={t('review.share.drag')}
          onDragStart={(e) => dragFilmOut(e, { id }, (code) => onNote({ ok: null, error: t('review.share.failed', { error: code }) }))}>
          <ReviewIcon name="drag" />
        </span>
      )}
    </span>
  );
}

/**
 * A film's marks, one icon each on the share line: pin, favourite, put
 * aside, delete. A mark set shows pressed, in the accent. Tony, 2026-11-17:
 * they were words in the "⋯" menu, and icons on the same line read faster.
 * Delete only opens the dialog that asks first; the collection stays in the
 * menu, which needs a field to type a new one.
 */
export function FilmMarks({ film, t, onMark, onDeleteFilm }: { film: Film; t: T; onMark: (patch: FilmPatch) => void; onDeleteFilm: () => void }) {
  const pinned = film.pinnedAt !== undefined;
  const marks: { key: string; icon: 'pin' | 'star' | 'archive'; on: boolean; label: string; patch: FilmPatch }[] = [
    { key: 'pin', icon: 'pin', on: pinned, label: t(pinned ? 'review.list.unpin' : 'review.list.pin', { title: film.name }), patch: { pinned: !pinned } },
    { key: 'star', icon: 'star', on: film.favourite, label: t(film.favourite ? 'review.list.unstar' : 'review.list.star', { title: film.name }), patch: { favourite: !film.favourite } },
    { key: 'aside', icon: 'archive', on: film.aside, label: t(film.aside ? 'review.menu.bringBack' : 'review.menu.aside'), patch: { aside: !film.aside } },
  ];
  return (
    <span className="rv-share rv-marks">
      {marks.map((m) => (
        <button key={m.key} className={`rv-icon${m.on ? ' chosen' : ''}`} data-dock-lens="" aria-pressed={m.on} aria-label={m.label} title={m.label}
          onClick={(e) => { e.stopPropagation(); onMark(m.patch); }}>
          <ReviewIcon name={m.icon} />
        </button>
      ))}
      <button className="rv-icon rv-mark-delete" data-dock-lens="" aria-label={t('review.lib.delete', { title: film.name })} title={t('review.lib.delete', { title: film.name })}
        onClick={(e) => { e.stopPropagation(); onDeleteFilm(); }}>
        <ReviewIcon name="trash" />
      </button>
    </span>
  );
}

/**
 * A card's line of icons under the main menu's lens (doc 59 §8.1): the icon
 * under the pointer swells and its neighbours make room, smooth or elastic as
 * set in Settings › Appearance, still when the lens is off or motion reduced.
 * Tony, 2026-11-17: smaller icons, with the menu's magnifier. The lens acts
 * on the `[data-dock-lens]` icons inside.
 */
export function LensRow({ className, children }: { className: string; children: ReactNode }) {
  const prefs = useDockLensPrefs();
  const reducedMotion = useReducedMotion();
  const lens = useDockLens({
    vertical: false,
    enabled: prefs.motion !== 'off' && !reducedMotion,
    motion: prefs.motion === 'elastic' ? 'elastic' : 'smooth',
  });
  return (
    <div ref={lens.ref} className={className} onPointerMove={lens.onPointerMove} onPointerLeave={lens.onPointerLeave}>
      {children}
    </div>
  );
}

/** Over the app and under the dialogs: the layer of the Agenda's card and the far view's list menu. */
const MENU_Z = 12000;

/**
 * The "⋯" menu of a film. Drawn in the body and placed from its button's
 * SCREEN rect, inside the app's window (`placePopover`, the Agenda's card):
 * a menu drawn in the card was cut by the window's edge and the library's
 * scroll (Tony, 2026-11-17), and `getBoundingClientRect` already counts the
 * board's zoom.
 */
export function FilmMenu({ film, t, categories, onMark, onNewCollection, onJoin, onSplit, onDeleteVideo }: FilmMenuProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  // A press outside closes it, the board's plane included: the house hook
  // listens to pointerdown, which the plane's pan never swallows.
  useDismissOnOutside(open, () => setOpen(false), [box, pop]);
  // Measured once drawn (hidden until then): its right edge on the button's,
  // the way a menu at the end of a card opens, pushed back inside the window,
  // and above the button when there is no room under it.
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const button = trigger.current;
    const panel = pop.current;
    if (!button || !panel) return;
    const screen = { w: window.innerWidth || 1280, h: window.innerHeight || 800 };
    const maxHeight = Math.min(PEEK_MAX_HEIGHT, screen.h - PEEK_SCREEN_MARGIN * 2);
    const r = button.getBoundingClientRect();
    const at = placePopover({ left: r.right - PEEK_WIDTH, top: r.top, bottom: r.bottom }, screen, Math.min(panel.scrollHeight, maxHeight));
    setPlace({ ...at, maxHeight });
  }, [open]);
  // A scroll or a resize moves the button away from the menu: it closes
  // rather than float. Scrolling the menu's own list is no reason to.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!(e.target instanceof Node && pop.current?.contains(e.target))) setOpen(false); };
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [open]);
  // Escape closes the menu only: stopped in capture, it never reaches the
  // film page's own Escape, which goes back to the library.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [open]);
  const category = film.collection?.kind === 'category' ? film.collection.id : null;
  const act = (fn: () => void) => () => { setOpen(false); fn(); };
  const create = async () => {
    if (!name.trim()) return;
    if (await onNewCollection(name.trim())) { setName(''); setOpen(false); }
  };
  return (
    <div className="rv-menu" ref={box}>
      <button ref={trigger} className="rv-icon" data-dock-lens="" aria-haspopup="menu" aria-expanded={open}
        aria-label={t('review.menu.label', { title: film.name })} title={t('review.menu.label', { title: film.name })}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        <ReviewIcon name="more" />
      </button>
      {open && createPortal(
        <div ref={pop} className="rv-root rv-menu-pop" role="menu" aria-label={t('review.menu.label', { title: film.name })}
          // The board's pan would take a press here for the start of a drag (the Agenda's card does the same).
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed', left: place?.left ?? 0, top: place?.top ?? 0, width: PEEK_WIDTH,
            maxHeight: place?.maxHeight, zIndex: MENU_Z, visibility: place ? 'visible' : 'hidden',
          }}>
          <div className="rv-menu-group" role="group" aria-label={t('review.menu.collection')}>
            <span className="lab">{t('review.menu.collection')}</span>
            {categories.map((c) => (
              <button key={c.id} role="menuitemradio" aria-checked={category === c.id} className={category === c.id ? 'chosen' : ''}
                onClick={act(() => onMark({ category: category === c.id ? null : c.id }))}>
                {c.name}
              </button>
            ))}
            <span className="rv-row rv-menu-new">
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
                placeholder={t('review.menu.newCollection')} aria-label={t('review.menu.newCollection')}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void create(); } }} />
              <button className="rv-icon" disabled={!name.trim()} aria-label={t('review.cat.add')} title={t('review.cat.add')} onClick={() => void create()}>
                <ReviewIcon name="plus" />
              </button>
            </span>
          </div>
          {onJoin && <button role="menuitem" onClick={act(onJoin)}>{t('review.menu.join')}</button>}
          {onSplit && <button role="menuitem" onClick={act(onSplit)}>{t('review.menu.split')}</button>}
          {onDeleteVideo && <button role="menuitem" className="rv-danger" onClick={act(onDeleteVideo)}><ReviewIcon name="trash" /> {t('review.menu.deleteVideo')}</button>}
        </div>,
        document.body,
      )}
    </div>
  );
}
