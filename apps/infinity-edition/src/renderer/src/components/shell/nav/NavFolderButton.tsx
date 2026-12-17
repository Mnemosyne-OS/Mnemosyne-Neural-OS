// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Dock folder button — drop target that expands to show contained items.
 *
 * The popup opens outside the rail, on its inner side (folderPopupPlacement),
 * and is drawn as a window of the theme: the windows' own surface, blur and
 * shadow, so under Glass it is glass like them (field 2026-11-17).
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import { useNavSide } from '../../../theme/useNavSide';
import { titleBarBottom } from '../../ui/titleBarBottom';
import { folderPopupPlacement } from './folderPopupPlacement';
import { RAIL_MENU_SURFACE } from './railMenuSurface';
import { useI18n } from '../../../i18n/useI18n';
import type { DockFolder, DockItem } from '../../../lib/dockConfig';
import { useIconPack, renderFolderIcon, renderItemIcon } from '../../../theme/iconPacks';
import { useRailTooltip, railTooltipSide } from './Tooltip';
import { DockDropZone } from './DockDropZone';
import { FOLDER_DRAG_PREFIX } from './dockActiveState';
import { NAV_BUTTON_TRANSITION } from './dockLens';

interface NavFolderButtonProps {
  folder: DockFolder;
  activeCount: number;
  onItemClick: (item: DockItem) => void;
  isItemActive: (id: string) => boolean;
  onItemCtx: (e: React.MouseEvent, itemId: string) => void;
  onFolderCtx: (e: React.MouseEvent) => void;
  onDropItem: (itemId: string) => void;
  /** Drag-reorder of an item inside this folder (popup rows). */
  onReorderItem: (itemId: string, index: number) => void;
}

/** The popup's width, in px. */
const POPUP_WIDTH = 200;

export function NavFolderButton({ folder, activeCount, onItemClick, isItemActive, onItemCtx, onFolderCtx, onDropItem, onReorderItem }: NavFolderButtonProps) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const tip = useRailTooltip(railTooltipSide());
  const [open, setOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Reorder state for the popup list — armed while one of its rows is dragged.
  const [popupDragging, setPopupDragging] = useState(false);
  const [popupDropIndex, setPopupDropIndex] = useState<number | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  /** The untransformed slot of the button: the popup anchors here, never on
   *  the button the dock lens swells and slides (useDockLens). */
  const slotRef = useRef<HTMLDivElement>(null);
  const justDropped = useRef(false);
  const { side } = useNavSide();
  /** The popup's painted height once measured; an estimate places the first frame. */
  const [popupHeight, setPopupHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) { setPopupHeight(null); return; }
    const h = popupRef.current?.offsetHeight ?? 0;
    if (h > 0) setPopupHeight(prev => (prev === h ? prev : h));
  }, [open, folder.items.length]);

  useEffect(() => {
    if (!popupDragging) return;
    const clear = () => { setPopupDragging(false); setPopupDropIndex(null); };
    // Capture: a drop zone that stops propagation must not leave this armed
    // (same trap as the rail's outline in NavBar).
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clear, true);
    return () => { window.removeEventListener('dragend', clear, true); window.removeEventListener('drop', clear, true); };
  }, [popupDragging]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: PointerEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node) && btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const closeNow = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    // 🪤 pointerdown, NEVER mousedown: the canvas pan calls preventDefault() on
    // its pointerdown and suppresses the compatibility mouse events, so a click
    // on the plane emitted no mousedown and this popup stayed open.
    // Capture phase + window blur: same reasoning as the dock context menu —
    // canvas handlers stopPropagation, and clicks inside plugin iframes never
    // reach this document at all.
    document.addEventListener('pointerdown', handleClick, true);
    window.addEventListener('blur', closeNow);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', handleClick, true);
      window.removeEventListener('blur', closeNow);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const previewItems = folder.items.slice(0, 4);

  const view: FolderView = {
    t, pack, tip, folder, activeCount, open, setOpen, dragOver, setDragOver, popupDragging, setPopupDragging, popupDropIndex,
    setPopupDropIndex, popupRef, btnRef, slotRef, justDropped, side, popupHeight, previewItems, onItemClick, isItemActive, onItemCtx,
    onFolderCtx, onDropItem, onReorderItem,
  };

  return (
    <div ref={slotRef} style={{ position: 'relative' }}>
      {folderButton(view)}

      {open && btnRef.current && folderPopup(view)}
      {!open && tip.node}
    </div>
  );
}

// ── Context Menu ────────────────────────────────────────────────────────────

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the button and its popup read. */
interface FolderView extends Omit<NavFolderButtonProps, 'folder'> {
  t: Translate;
  pack: ReturnType<typeof useIconPack>['pack'];
  tip: ReturnType<typeof useRailTooltip>;
  folder: DockFolder;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  dragOver: boolean;
  setDragOver: (v: boolean) => void;
  popupDragging: boolean;
  setPopupDragging: (v: boolean) => void;
  popupDropIndex: number | null;
  setPopupDropIndex: Dispatch<SetStateAction<number | null>>;
  popupRef: RefObject<HTMLDivElement>;
  btnRef: RefObject<HTMLButtonElement>;
  slotRef: RefObject<HTMLDivElement>;
  justDropped: MutableRefObject<boolean>;
  side: ReturnType<typeof useNavSide>['side'];
  popupHeight: number | null;
  previewItems: DockItem[];
}

/** The folder button: a drag source, a drop target, its hover and its look. */
function folderButton(view: FolderView): JSX.Element {
  const { tip, folder, activeCount, open, setOpen, dragOver, setDragOver, btnRef, justDropped, onFolderCtx, onDropItem } = view;
  return (
    <button
      ref={btnRef}
      onClick={() => { tip.hide(); if (justDropped.current) return; setOpen(v => !v); }}
      onContextMenu={onFolderCtx}
      aria-label={folder.name}
      // The lens transforms THIS button, never the wrapper above it: the
      // folder popup is `position:fixed` inside the wrapper, and a transformed
      // ancestor would make it fixed to the wrapper instead of the window.
      data-dock-lens=""
      draggable
      onDragStart={e => {
        tip.hide();
        setOpen(false);
        e.dataTransfer.setData('text/plain', `${FOLDER_DRAG_PREFIX}${folder.id}`);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOver(true); tip.hide(); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        e.stopPropagation(); // don't bubble to the rail's root drop handler (moveToRoot)
        setDragOver(false);
        justDropped.current = true;
        setTimeout(() => { justDropped.current = false; }, 200);
        const itemId = e.dataTransfer.getData('text/plain');
        // Folders can't nest — a dragged folder landing here is ignored.
        if (itemId && !itemId.startsWith(FOLDER_DRAG_PREFIX)) onDropItem(itemId);
      }}
      style={{
        width: '36px', height: '36px', borderRadius: '8px',
        background: dragOver ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)' : open ? 'var(--nav-btn-active)' : activeCount > 0 ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 6%, transparent)' : 'transparent',
        border: `1px solid ${dragOver ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 50%, transparent)' : open ? 'var(--border-subtle)' : activeCount > 0 ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : 'transparent'}`,
        cursor: 'pointer',
        display: folder.icon ? 'flex' : 'grid',
        ...(folder.icon
          ? { alignItems: 'center', justifyContent: 'center', fontSize: '16px' }
          : { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', padding: '5px', gap: '1px' }
        ),
        transition: NAV_BUTTON_TRANSITION, position: 'relative',
      }}
      onMouseEnter={e => { if (!dragOver) e.currentTarget.style.background = 'var(--nav-btn-hover)'; if (!open) tip.show(e, folder.name); }}
      onMouseLeave={e => {
        if (!dragOver) e.currentTarget.style.background = open ? 'var(--nav-btn-active)' : activeCount > 0 ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 6%, transparent)' : 'transparent';
        tip.hide();
      }}
    >
      {folderFace(view)}
      {activeCount > 0 && (
        <span style={{
          position: 'absolute', right: '2px', top: '2px',
          minWidth: '12px', height: '12px', borderRadius: '6px',
          background: 'var(--nav-dot-active)',
          fontSize: '7px', fontWeight: 700, color: '#000',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '0 2px', lineHeight: 1,
        }}>{activeCount}</span>
      )}
    </button>
  );
}

/** The face of the button: its icon, or the first four items and the empty slots. */
function folderFace(view: FolderView): JSX.Element {
  const { pack, folder, activeCount, previewItems, isItemActive } = view;
  return (
    folder.icon ? (
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: activeCount > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>{renderFolderIcon(folder.icon, pack, 16, folder.iconColor)}</span>
    ) : (
      <>
        {previewItems.map((item, i) => (
          <span key={item.id || i} style={{
            fontSize: '9px', lineHeight: '12px',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: isItemActive(item.id) ? 'var(--text-primary)' : 'var(--text-muted)',
            opacity: isItemActive(item.id) ? 1 : 0.5,
          }}>{renderItemIcon(item, pack, 11)}</span>
        ))}
        {Array.from({ length: Math.max(0, 4 - previewItems.length) }).map((_, i) => (
          <span key={`e-${i}`} />
        ))}
      </>
    )
  );
}

/** The popup, placed from the slot, never from the swollen button. */
function folderPopup(view: FolderView): JSX.Element | null {
  const { t, pack, folder, popupDragging, popupDropIndex, setPopupDropIndex, popupRef, btnRef, slotRef, side, popupHeight, onReorderItem } = view;
  // The slot, not the button: a swollen button would place the popup a
  // few px off, and it would jump on the next render once the lens relaxed.
  const anchorEl = slotRef.current ?? btnRef.current;
  if (!anchorEl) return null;
  const r = anchorEl.getBoundingClientRect();
  const railEl = anchorEl.closest<HTMLElement>('[data-testid="nav"]');
  const rail = railEl ? railEl.getBoundingClientRect() : r;
  const pos = folderPopupPlacement({
    side,
    anchor: r,
    rail,
    width: POPUP_WIDTH,
    height: popupHeight ?? 46 + Math.max(1, folder.items.length) * 34,
    viewportW: window.innerWidth,
    viewportH: window.innerHeight,
    viewportTop: titleBarBottom(),
  });
  return (
  // `data-dock-popup`: the popup is a DOM child of the dock, so its pointer
  // events bubble to the lens, and on a bottom rail its last rows lie over
  // the rail itself. The lens treats a pointer in here as off the dock.
  <div ref={popupRef} data-dock-popup="" style={{
    position: 'fixed',
    left: pos.left,
    top: pos.top,
    maxHeight: pos.maxHeight,
    overflowY: 'auto',
    width: POPUP_WIDTH,
    // A window of the theme: its surface (glass at half strength under
    // Glass, opaque elsewhere and in light mode), its blur, its shadow.
    ...RAIL_MENU_SURFACE,
    border: '1px solid var(--border-subtle)', borderRadius: '10px',
    padding: '8px', zIndex: 10000,
    // No flex gap: the DockDropZones between rows provide the 2px spacing
    // (and a taller drag hit-area for reordering).
    display: 'flex', flexDirection: 'column',
  }}>
    <div style={{
      fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase',
      color: 'var(--text-muted)', padding: '2px 6px 6px',
      borderBottom: '1px solid var(--border-subtle)', marginBottom: '4px',
    display: 'flex', alignItems: 'center', gap: '6px',
    }}>{folder.icon && <span style={{ display: 'inline-flex', alignItems: 'center' }}>{renderFolderIcon(folder.icon, pack, 13, folder.iconColor)}</span>}{folder.name}</div>

    {folder.items.length === 0 && (
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', padding: '10px 0' }}>
        {t('shell.folder_empty')}
      </div>
    )}
    {folder.items.map((item, i) => popupRow(view, item, i))}
    {folder.items.length > 0 && (
      <DockDropZone
        index={folder.items.length}
        active={popupDropIndex === folder.items.length}
        enabled={popupDragging}
        hitSize={10}
        gapSize={2}
        onHover={setPopupDropIndex}
        onLeave={(idx) => setPopupDropIndex(prev => (prev === idx ? null : prev))}
        onDropAt={(e, idx) => {
          setPopupDropIndex(null);
          const raw = e.dataTransfer.getData('text/plain');
          if (raw && !raw.startsWith(FOLDER_DRAG_PREFIX)) onReorderItem(raw, idx);
        }}
      />
    )}
  </div>
  );
}

/** One row of the popup, with the drop zone before it. */
function popupRow(view: FolderView, item: DockItem, i: number): JSX.Element {
  const { pack, popupDragging, setPopupDragging, popupDropIndex, setPopupDropIndex, onItemClick, isItemActive, onItemCtx, onReorderItem } = view;
  const active = isItemActive(item.id);
  return (
    <Fragment key={item.id}>
    <DockDropZone
      index={i}
      active={popupDropIndex === i}
      enabled={popupDragging}
      hitSize={10}
      gapSize={2}
      onHover={setPopupDropIndex}
      onLeave={(idx) => setPopupDropIndex(prev => (prev === idx ? null : prev))}
      onDropAt={(e, idx) => {
        setPopupDropIndex(null);
        const raw = e.dataTransfer.getData('text/plain');
        if (raw && !raw.startsWith(FOLDER_DRAG_PREFIX)) onReorderItem(raw, idx);
      }}
    />
    <button
      onClick={() => onItemClick(item)}
      onContextMenu={(e) => onItemCtx(e, item.id)}
      draggable
      onDragStart={e => {
        setPopupDragging(true);
        e.dataTransfer.setData('text/plain', item.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px',
        padding: '6px 8px', borderRadius: '6px',
        background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)' : 'transparent',
        border: `1px solid ${active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)' : 'transparent'}`,
        cursor: 'pointer', transition: 'all 150ms ease-out',
        width: '100%', textAlign: 'left',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)' : 'var(--nav-btn-hover)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)' : 'transparent'; }}
    >
      <span style={{ fontSize: '14px', width: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: active ? 'var(--text-primary)' : 'var(--text-muted)' }}>{renderItemIcon(item, pack, 15)}</span>
      <span style={{ fontSize: '12px', color: active ? 'var(--text-primary)' : 'var(--text-secondary)', flex: 1 }}>{item.label}</span>
      {active && <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: 'var(--nav-dot-active)', flexShrink: 0 }} />}
    </button>
    </Fragment>
  );
}
