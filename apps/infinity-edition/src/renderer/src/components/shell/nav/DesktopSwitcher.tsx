// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DesktopSwitcher — the pager at the top of the rail: which world you are in.
 *
 * It sits ABOVE the dock and outside the collapsible tools group on purpose.
 * The dock answers "what is in this world"; this answers "which world" — a
 * question you ask constantly, so it must never be two clicks deep.
 *
 * A chip carries its number, not its name: at 26px a name is three clipped
 * letters, and the number is what the pager keys move through. The name lives
 * in the tooltip and in the rename box.
 *
 * 🪤 The dot on an inactive chip means "there are open windows over there". It
 * is a measured count, never a guess — a desktop with nothing in it wears
 * nothing, which is how an empty world is told apart from a full one at a
 * glance.
 *
 * On a short rail (a narrow window docked top/bottom, a short one docked on a
 * side) and past three worlds, the chips fold into `‹ 2/9 ›`: a step either
 * way, the full list on the pill, the add button inside that list. Still one
 * click to any world, which is the promise above.
 *
 * On a wide rail the person may fold them anyway: a small switch after the
 * chips (and after the pager once folded), remembered per viewer. Where the
 * screen already folds them the switch is not drawn, since unfolding would
 * push the dock off the rail.
 *
 * @module components/shell/nav/DesktopSwitcher
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { placeContextMenu } from '../../ui/contextMenuPlacement';
import { titleBarBottom } from '../../ui/titleBarBottom';
import { RAIL_MENU_SURFACE } from './railMenuSurface';
import { railPopupAnchorFor, type RailPopupPos } from './railPopupAnchor';
import { readNavSide } from '../../../theme/useNavSide';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useRailTooltip, railTooltipSide } from './Tooltip';
import { FoldChevron } from './FoldChevron';
import { railFoldDirection } from './railFoldDirection';

/** What the rail needs to know about a desktop — never the whole world. */
export interface DesktopChip {
  id: string;
  name: string;
  openWindows: number;
  /**
   * Whether this desktop draws the agent cards no desktop answers for.
   *
   * Already RESOLVED by the caller (`showsUnroutedCards`), not re-derived here:
   * the rail must not hold a second copy of that rule, or the switch and the
   * plane would disagree about the same desktop at the same second.
   */
  showsUnrouted: boolean;
}

interface DesktopSwitcherProps {
  desktops: DesktopChip[];
  activeId: string;
  /** False at the cap — the add button is then not rendered at all. */
  canAdd: boolean;
  /**
   * The free cap is reached without a license: the + stays, wears a lock, and
   * its press (onCreate) raises the license wall. A button that vanished would
   * leave the person to guess why.
   */
  addLocked?: boolean;
  vertical: boolean;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /**
   * Say whether this desktop shows the cards nobody claims.
   *
   * Absent = no row is drawn, which is the case on a shell that has never held
   * an agent card: a control about cards that cannot exist is noise, and the
   * host's gate is one-way, so the row cannot vanish on someone who has hidden
   * cards and wants them back.
   */
  onToggleUnrouted?: (id: string, show: boolean) => void;
  /**
   * Force the folded pager on or off. Absent = decided by the screen
   * (`useShortRail`); tests and hosts that know better pass it.
   */
  compact?: boolean;
}

const CHIP = 26;

/**
 * Below this, nine chips push the dock off the rail (field 2026-11-03, a
 * ~1 080px window: the pager alone took a third of the bar). The rail runs
 * along the window's width on top/bottom and along its height on the sides.
 */
const SHORT_RAIL_WIDTH = 1400;
const SHORT_RAIL_HEIGHT = 900;
/** Up to this many worlds the chips fit anywhere: folding them would only hide them. */
const CHIPS_ALWAYS_FIT = 3;

function readMedia(query: string): boolean {
  try { return window.matchMedia?.(query).matches === true; }
  catch (err) { console.warn('[DesktopSwitcher] media query unreadable:', err); return false; }
}

/** Whether the window leaves the rail too little room for one chip per world. */
function useShortRail(vertical: boolean): boolean {
  const query = vertical
    ? `(max-height: ${SHORT_RAIL_HEIGHT - 1}px)`
    : `(max-width: ${SHORT_RAIL_WIDTH - 1}px)`;
  const [short, setShort] = useState(() => readMedia(query));
  useEffect(() => {
    setShort(readMedia(query));
    const mq = window.matchMedia?.(query);
    if (!mq?.addEventListener) return;
    const sync = () => setShort(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [query]);
  return short;
}

/**
 * The person's own choice to fold the chips on a wide rail. A per-viewer
 * convenience, so localStorage is the right home: lost storage only means the
 * chips come back unfolded.
 */
const FOLDED_KEY = 'mnemo:desktops-folded';

function readFoldedChoice(): boolean {
  try { return localStorage.getItem(FOLDED_KEY) === 'true'; }
  catch (err) { console.warn('[DesktopSwitcher] fold choice unreadable:', err); return false; }
}

function writeFoldedChoice(folded: boolean): void {
  try { localStorage.setItem(FOLDED_KEY, String(folded)); }
  catch (err) { console.warn('[DesktopSwitcher] fold choice not saved:', err); }
}

/** The desktops list's width, in px. */
const DESKTOP_LIST_W = 200;

export function DesktopSwitcher({
  desktops, activeId, canAdd, addLocked = false, vertical, onSwitch, onCreate, onRename, onRemove,
  onToggleUnrouted, compact,
}: DesktopSwitcherProps) {
  const { t } = useI18n();
  const shortRail = useShortRail(vertical);
  /** The screen leaves no room for the chips: folded, and no way to unfold. */
  const screenFolds = shortRail && desktops.length > CHIPS_ALWAYS_FIT;
  const [foldChoice, setFoldChoice] = useState(readFoldedChoice);
  const folded = compact ?? (screenFolds || foldChoice);
  /** The fold switch only exists where the person's choice decides something. */
  const canToggleFold = compact === undefined && !screenFolds && desktops.length > 1;
  const toggleFold = () => {
    const next = !foldChoice;
    setFoldChoice(next);
    writeFoldedChoice(next);
    tip.hide();
  };
  /** The folded pager's list of every world, anchored under its pill. */
  const [list, setList] = useState<RailPopupPos | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const closeList = useCallback(() => setList(null), []);
  // The pill is "inside": its own click toggles the list, and a pointerdown on
  // it must not close the list a beat before that click opens it again.
  useDismissOnOutside(!!list, closeList, [listRef, pillRef]);
  // The chips sit in the rail, so they get the rail's bubble — see PresetMenu.
  const tip = useRailTooltip(railTooltipSide());
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [draftName, setDraftName] = useState('');
  /** Two-step delete: the first click arms it and shows what it will close. */
  const [armed, setArmed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const confirmRef = useRef<HTMLButtonElement>(null);
  /**
   * The menu's MEASURED size. It grows under its own rows — arming the delete
   * adds a sentence and a second button — so a position computed once at open
   * for the height it had then left the confirm button below the screen on a
   * rail docked at the bottom, where nothing could click it.
   */
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  const closeMenu = useCallback(() => { setMenu(null); setArmed(false); setBox(null); }, []);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      // 🎭 A box of zero is an element not laid out yet, not a menu the size of
      // a point (same rule as DockContextMenu).
      if (r.width <= 0 || r.height <= 0) return;
      setBox(prev => (prev && prev.w === r.width && prev.h === r.height ? prev : { w: r.width, h: r.height }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [menu]);

  // On a window too short for the whole menu it scrolls past its cap: the
  // button that finishes the gesture is brought into view the moment it exists.
  useLayoutEffect(() => {
    if (armed) confirmRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [armed]);

  // The dismiss rule (pointerdown, never mousedown) lives in the hook: it was
  // copied into four menus before anyone noticed why it had to be that event.
  useDismissOnOutside(!!menu, closeMenu, [menuRef]);

  const openMenu = (e: React.MouseEvent, chip: DesktopChip) => {
    e.preventDefault();
    setDraftName(chip.name);
    setArmed(false);
    setMenu({ id: chip.id, x: e.clientX, y: e.clientY });
  };

  const label = (chip: DesktopChip, index: number) =>
    chip.name || t('desktops.untitled', { n: index + 1 });

  const commitRename = () => {
    if (!menu) return;
    onRename(menu.id, draftName);
    closeMenu();
  };

  const target = menu ? desktops.find(d => d.id === menu.id) ?? null : null;
  const isLast = desktops.length <= 1;

  const chipStyle = (active: boolean): CSSProperties => ({
    width: CHIP, height: CHIP, padding: 0, borderRadius: 8, flexShrink: 0,
    position: 'relative',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 11, fontVariantNumeric: 'tabular-nums',
    cursor: 'pointer',
    border: `1px solid ${active ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
    background: active
      ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
      : 'transparent',
    color: active ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
    transition: 'color 160ms, border-color 160ms, background 160ms',
  });

  const listRowStyle = (active: boolean): CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 8,
    height: 30, padding: '0 8px', borderRadius: 7, flexShrink: 0,
    fontSize: 12, cursor: 'pointer',
    border: `1px solid ${active ? 'var(--accent-violet, #7c4dff)' : 'transparent'}`,
    background: active
      ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
      : 'transparent',
    color: active ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
  });

  /*
   * The folded pager: ‹ 2/9 › — the world you are in, a step either way, and
   * the whole list one click on the pill. Same `onSwitch` as a chip, so the
   * switch, its camera and its refusals are the chips' own.
   */
  const activeIndex = Math.max(0, desktops.findIndex(d => d.id === activeId));
  const activeChip = desktops[activeIndex];
  const prevChip = desktops[activeIndex - 1];
  const nextChip = desktops[activeIndex + 1];
  const arrowStyle = (enabled: boolean): CSSProperties => ({
    ...chipStyle(false),
    width: vertical ? CHIP : 18, height: vertical ? 18 : CHIP,
    border: 'none', fontSize: 13,
    cursor: enabled ? 'pointer' : 'default',
    opacity: enabled ? 1 : 0.3,
  });
  const foldedPager = activeChip ? (
    <>
      <button
        data-testid="desktop-prev"
        disabled={!prevChip}
        onClick={() => { if (prevChip) onSwitch(prevChip.id); }}
        onMouseEnter={e => tip.show(e, t('desktops.previous'))}
        onMouseLeave={tip.hide}
        aria-label={t('desktops.previous')}
        style={arrowStyle(!!prevChip)}
      >{vertical ? '˄' : '‹'}</button>
      <button
        ref={pillRef}
        data-testid="desktop-pill"
        aria-haspopup="menu"
        aria-expanded={!!list}
        onClick={() => {
          if (list) { closeList(); return; }
          // Off the rail, on the board's side, whatever edge it is docked to
          // (railPopupAnchor): « right of it or under it » put the list back
          // on a rail docked right or at the bottom (verifier, 2026-11-17).
          if (pillRef.current) setList(railPopupAnchorFor(pillRef.current, readNavSide(), DESKTOP_LIST_W, titleBarBottom()));
        }}
        onContextMenu={e => openMenu(e, activeChip)}
        onMouseEnter={e => tip.show(e, `${label(activeChip, activeIndex)} — ${t('desktops.all')}`)}
        onMouseLeave={tip.hide}
        aria-label={`${label(activeChip, activeIndex)} — ${t('desktops.all')}`}
        style={{
          ...chipStyle(true),
          width: vertical ? CHIP + 6 : 'auto', padding: vertical ? 0 : '0 7px',
          fontSize: vertical ? 10 : 11,
        }}
      >{activeIndex + 1}/{desktops.length}</button>
      <button
        data-testid="desktop-next"
        disabled={!nextChip}
        onClick={() => { if (nextChip) onSwitch(nextChip.id); }}
        onMouseEnter={e => tip.show(e, t('desktops.next'))}
        onMouseLeave={tip.hide}
        aria-label={t('desktops.next')}
        style={arrowStyle(!!nextChip)}
      >{vertical ? '˅' : '›'}</button>
    </>
  ) : null;

  /*
   * Fold / unfold, the person's choice on a rail wide enough for both. Same
   * arrow as the system tools' toggle (FoldChevron), pointing the way the chips
   * will move: the pager sits at the rail's START, so it spreads toward the
   * end and folds back toward the start (railFoldDirection).
   */
  const foldLabel = folded ? t('desktops.unfold') : t('desktops.fold');
  const foldButton = canToggleFold ? (
    <button
      data-testid="desktop-fold"
      aria-pressed={folded}
      onClick={toggleFold}
      onMouseEnter={e => tip.show(e, foldLabel)}
      onMouseLeave={tip.hide}
      aria-label={foldLabel}
      style={{ ...arrowStyle(true), color: 'var(--text-muted)' }}
    >
      <FoldChevron dir={railFoldDirection({ vertical, anchor: 'start', open: !folded })} />
    </button>
  ) : null;

  return (
    <>
      <div
        data-testid="desktop-switcher"
        role="group"
        aria-label={t('desktops.title')}
        style={{
          display: 'flex',
          flexDirection: vertical ? 'column' : 'row',
          alignItems: 'center',
          gap: 3,
          ...(vertical ? { marginBottom: 8 } : { marginRight: 8 }),
          flexShrink: 0,
        }}
      >
        {folded ? <>{foldedPager}{foldButton}</> : (<>
        {desktops.map((chip, i) => {
          const active = chip.id === activeId;
          return (
            <button
              key={chip.id}
              data-testid={`desktop-chip-${chip.id}`}
              onClick={() => onSwitch(chip.id)}
              onContextMenu={e => openMenu(e, chip)}
              onMouseEnter={e => tip.show(e, active ? `${label(chip, i)} — ${t('desktops.current')}` : label(chip, i))}
              onMouseLeave={tip.hide}
              aria-label={label(chip, i)}
              aria-current={active ? 'true' : undefined}
              style={chipStyle(active)}
            >
              {i + 1}
              {!active && chip.openWindows > 0 && (
                <span
                  data-testid={`desktop-dot-${chip.id}`}
                  aria-hidden="true"
                  style={{
                    position: 'absolute', right: 3, bottom: 3,
                    width: 4, height: 4, borderRadius: '50%',
                    background: 'var(--text-muted)',
                  }}
                />
              )}
            </button>
          );
        })}

        {canAdd && (
          <button
            data-testid="desktop-add"
            onClick={onCreate}
            onMouseEnter={e => tip.show(e, t(addLocked ? 'desktops.newLocked' : 'desktops.new'))}
            onMouseLeave={tip.hide}
            aria-label={t(addLocked ? 'desktops.newLocked' : 'desktops.new')}
            style={{ ...chipStyle(false), fontSize: 14, color: 'var(--text-muted)' }}
          >
            +
            {addLocked && (
              <span
                data-testid="desktop-add-lock"
                aria-hidden="true"
                style={{ position: 'absolute', right: -3, bottom: -4, fontSize: 9, lineHeight: 1 }}
              >🔒</span>
            )}
          </button>
        )}
        {foldButton}
        </>)}
        {tip.node}
      </div>

      {list && createPortal(
        <div
          ref={listRef}
          data-testid="desktop-list"
          role="menu"
          aria-label={t('desktops.all')}
          style={{
            position: 'fixed',
            left: list.left, top: list.top, bottom: list.bottom, maxHeight: list.maxHeight,
            overflowY: 'auto',
            boxSizing: 'border-box',
            width: DESKTOP_LIST_W, zIndex: 12000,
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: 6, borderRadius: 10,
            ...RAIL_MENU_SURFACE,
            border: '1px solid var(--border-subtle)',
          }}
        >
          {desktops.map((chip, i) => {
            const active = chip.id === activeId;
            return (
              <button
                key={chip.id}
                role="menuitem"
                data-testid={`desktop-row-${chip.id}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => { closeList(); onSwitch(chip.id); }}
                // The rename/delete menu is still one right-click away, row by row.
                onContextMenu={e => { closeList(); openMenu(e, chip); }}
                style={listRowStyle(active)}
              >
                <span style={{ width: 16, textAlign: 'right', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{i + 1}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>
                  {label(chip, i)}
                </span>
                {!active && chip.openWindows > 0 && (
                  <span
                    data-testid={`desktop-row-dot-${chip.id}`}
                    aria-hidden="true"
                    style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--text-muted)', flexShrink: 0 }}
                  />
                )}
              </button>
            );
          })}
          {canAdd && (
            <button
              role="menuitem"
              data-testid="desktop-list-add"
              onClick={() => { closeList(); onCreate(); }}
              style={{ ...listRowStyle(false), color: 'var(--text-muted)' }}
            >
              <span style={{ width: 16, textAlign: 'right', flexShrink: 0 }}>+</span>
              <span style={{ flex: 1, textAlign: 'left' }}>
                {t(addLocked ? 'desktops.newLocked' : 'desktops.new')}
              </span>
              {addLocked && <span aria-hidden="true" style={{ fontSize: 10 }}>🔒</span>}
            </button>
          )}
        </div>,
        document.body,
      )}

      {menu && target && createPortal(
        <div
          ref={menuRef}
          data-testid="desktop-menu"
          style={{
            position: 'fixed',
            // The house brick decides, on the MEASURED box once there is one:
            // the rail sits on any of four edges, and the estimate below is only
            // what the first paint is worth (the unrouted row and its hint are
            // ~70px that a shell with no agent cards does not have).
            ...(() => {
              const spot = placeContextMenu({
                x: menu.x + 4, y: menu.y,
                width: box?.w ?? 224,
                height: box?.h ?? (onToggleUnrouted ? 240 : 170),
                viewportW: window.innerWidth,
                viewportH: window.innerHeight,
                viewportTop: titleBarBottom(),
              });
              return { left: spot.left, top: spot.top, maxHeight: spot.maxHeight };
            })(),
            overflowY: 'auto',
            boxSizing: 'border-box',
            width: 224, zIndex: 12000,
            display: 'flex', flexDirection: 'column', gap: 8,
            padding: 10, borderRadius: 10,
            ...RAIL_MENU_SURFACE,
            border: '1px solid var(--border-subtle)',
          }}
        >
          <input
            autoFocus
            value={draftName}
            onChange={e => setDraftName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') commitRename();
            }}
            placeholder={t('desktops.namePlaceholder')}
            aria-label={t('desktops.rename')}
            maxLength={24}
            style={{
              width: '100%', boxSizing: 'border-box',
              padding: '6px 8px', borderRadius: 8, fontSize: 12,
              background: 'var(--bg-void)', color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          />
          <button
            onClick={commitRename}
            style={{
              padding: '6px 8px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
              background: 'transparent', color: 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >{t('desktops.rename')}</button>

          <div style={{ height: 1, background: 'var(--border-subtle)' }} />

          {/* Whether the agent cards nobody claims land here (doc 110 §14.6).
              A desktop kept for a client or a trade has no git root, so nothing
              can ever bind it to a project — without this it was drawn every
              homeless card, on every one of those desktops at once. */}
          {onToggleUnrouted && (
            <>
              {/* 🎭 A native checkbox, not `HairlineToggle`: doc 59 §3.3 keeps the
                  switch for an app FEATURE on/off and an option inside a form —
                  which this menu is, name field and all — as a checkbox. It also
                  keeps `HairlineToggle` out of the eager boot graph, where
                  importing it here had put it (198 > the 197 ceiling). */}
              <label
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
                  fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.3,
                }}
              >
                <input
                  type="checkbox"
                  data-testid={`desktop-unrouted-${target.id}`}
                  checked={target.showsUnrouted}
                  onChange={() => onToggleUnrouted(target.id, !target.showsUnrouted)}
                  style={{ flexShrink: 0, cursor: 'pointer', accentColor: 'var(--accent-violet, #7c4dff)' }}
                />
                {t('desktops.unrouted')}
              </label>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                {t('desktops.unroutedHint')}
              </span>

              <div style={{ height: 1, background: 'var(--border-subtle)' }} />
            </>
          )}

          {armed ? (
            <>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                {target.openWindows > 0
                  ? t('desktops.deleteWithWindows', { n: target.openWindows })
                  : t('desktops.deleteEmpty')}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  ref={confirmRef}
                  data-testid="desktop-delete-confirm"
                  onClick={() => { onRemove(target.id); closeMenu(); }}
                  style={{
                    flex: 1, padding: '6px 8px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    background: 'transparent', color: 'var(--accent-danger)',
                    border: '1px solid var(--accent-danger-border)',
                  }}
                >{t('desktops.delete')}</button>
                <button
                  onClick={() => setArmed(false)}
                  style={{
                    flex: 1, padding: '6px 8px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    background: 'transparent', color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >{t('desktops.cancel')}</button>
              </div>
            </>
          ) : (
            <button
              data-testid="desktop-delete"
              disabled={isLast}
              onClick={() => setArmed(true)}
              title={isLast ? t('desktops.deleteLast') : undefined}
              style={{
                padding: '6px 8px', borderRadius: 8, fontSize: 12,
                cursor: isLast ? 'not-allowed' : 'pointer',
                background: 'transparent',
                color: isLast ? 'var(--text-muted)' : 'var(--accent-danger)',
                border: `1px solid ${isLast ? 'var(--border-subtle)' : 'var(--accent-danger-border)'}`,
              }}
            >{t('desktops.delete')}</button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
