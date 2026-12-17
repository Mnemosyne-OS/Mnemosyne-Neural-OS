// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Right-click context menu for dock items/folders — unpin, folder
 * create/rename/delete, emoji picker.
 *
 * 🚨 Where it OPENS is decided by the house brick (`placeContextMenu`), not by
 * arithmetic written here. This file used to clamp one axis and one variant at a
 * time: the tall panels flipped above the cursor in the lower half of the screen,
 * and nothing at all watched the horizontal axis or the short menus. The rail
 * moves — it docks to any of the four edges — so every one of those gaps is a
 * real position for this menu:
 *   • rail RIGHT  → `left: x + 4` put a 280px panel a quarter of the way off screen
 *   • rail BOTTOM → the item menu opened downwards, below the bottom of the window
 * Both were only invisible because the rail ships on the left.
 *
 * 🪤 The width is known per variant but the height is not, so the first paint is
 * placed on an ESTIMATE and re-placed against the measured box immediately after.
 * Placing on the estimate alone would be a number nobody measured.
 */
import { useEffect, useState, useLayoutEffect, useRef, type MutableRefObject } from 'react';
import { placeContextMenu } from '../../ui/contextMenuPlacement';
import { titleBarBottom } from '../../ui/titleBarBottom';
import { RAIL_MENU_SURFACE } from './railMenuSurface';
import { useI18n } from '../../../i18n/useI18n';
import type { DockConfig, DockFolder, DockItem } from '../../../lib/dockConfig';
import { ALL_BUILTIN_ITEMS, getAllDockedIds } from '../../../lib/dockConfig';
import { boardName, openDeclaredBoard, readBoards, type DeclaredBoard } from '../../../lib/cartridgeBoard';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { useIconPack, renderIcon, renderItemIcon, renderFolderIcon, FOLDER_ICON_KEYS, DEFAULT_FOLDER_ICON, ICON_COLOR_SWATCHES } from '../../../theme/iconPacks';

interface DockContextMenuProps {
  menu: { x: number; y: number; kind: 'item' | 'folder' | 'dock'; itemId?: string; folderId?: string };
  dockConfig: DockConfig;
  onUnpin: (id: string) => void;
  onAddItem: (item: DockItem, index?: number) => void;
  onCreateFolder: (name: string, items: DockItem[], icon?: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onSetFolderIcon: (folderId: string, icon: string) => void;
  onSetFolderColor: (folderId: string, color?: string) => void;
  onSetItemIcon: (itemId: string, iconKey?: string) => void;
  onSetItemColor: (itemId: string, color?: string) => void;
  onSetItemLaunchMode: (itemId: string, mode: 'widget' | 'standalone') => void;
  /** One-shot launch in an explicit mode — does NOT change the item's configured launchMode. */
  onLaunchItem: (itemId: string, mode: 'widget' | 'standalone') => void;
  /** Restore the first-install dock. Two-click confirm — it discards an arrangement. */
  onResetDock: () => void;
  onClose: () => void;
}

export function DockContextMenu(p: DockContextMenuProps) {
  const { menu, dockConfig, onClose } = p;
  const { t, lang } = useI18n();
  const { pack } = useIconPack();
  const [folderName, setFolderName] = useState('');
  const [folderIcon, setFolderIcon] = useState(DEFAULT_FOLDER_ICON);
  const [renameTo, setRenameTo] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [editingIcon, setEditingIcon] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // The boards the right-clicked cartridge DECLARES (doc 143 §7.1), read from its installed
  // manifest when the menu opens. `null` while it is read: the entries appear when it answers,
  // and a read that fails offers none (and says so in the console), never a guessed list.
  const boardPlugin = menu.kind === 'item' && menu.itemId ? pluginIdOf(dockConfig, menu.itemId) : null;
  const [boards, setBoards] = useState<DeclaredBoard[] | null>(null);
  const [boardBusy, setBoardBusy] = useState(false);
  const [boardNote, setBoardNote] = useState<string | null>(null);
  const [boardFull, setBoardFull] = useState(false);
  useEffect(() => readBoardsOf(boardPlugin, setBoards), [boardPlugin]);
  const openBoard = (boardId: string, here: boolean) => openBoardWith(
    { boardPlugin, boardBusy, setBoardBusy, setBoardNote, setBoardFull, onClose, t }, boardId, here,
  );

  // The box as it really is, once it exists. `null` = first paint, so the
  // estimates below stand in — never a measured zero.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => measureBox(boxRef, setBox), []);

  /** Where this variant may sit, given what it is worth before it is measured. */
  const placed = (estWidth: number, estHeight: number): React.CSSProperties => {
    const spot = placeContextMenu({
      x: menu.x + 4, y: menu.y,
      width: box?.w ?? estWidth,
      height: box?.h ?? estHeight,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      viewportTop: titleBarBottom(),
    });
    return { left: spot.left, top: spot.top, maxHeight: spot.maxHeight, overflowY: 'auto' };
  };

  const c: MenuCtx = {
    ...p, t, lang, pack, folderName, setFolderName, folderIcon, setFolderIcon, renameTo, setRenameTo, renaming, setRenaming,
    editingIcon, setEditingIcon, confirmDelete, setConfirmDelete, confirmReset, setConfirmReset,
    boards, boardBusy, boardNote, boardFull, openBoard, boxRef, placed,
  };
  if (menu.kind === 'dock') return dockMenu(c);
  if (menu.kind === 'folder' && menu.folderId) return folderMenu(c, menu.folderId);
  if (menu.kind === 'item' && menu.itemId) return itemMenu(c, menu.itemId);
  return null;
}

type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type LaunchMode = 'widget' | 'standalone';

/** What opening a board reads and sets. */
interface BoardDeps {
  boardPlugin: string | null;
  boardBusy: boolean;
  setBoardBusy: Setter<boolean>;
  setBoardNote: Setter<string | null>;
  setBoardFull: Setter<boolean>;
  onClose: () => void;
  t: ReturnType<typeof useI18n>['t'];
}

/** What the menus read: the props, and the menu's own state. */
interface MenuCtx extends DockContextMenuProps {
  t: ReturnType<typeof useI18n>['t'];
  lang: ReturnType<typeof useI18n>['lang'];
  pack: ReturnType<typeof useIconPack>['pack'];
  folderName: string;
  setFolderName: Setter<string>;
  folderIcon: string;
  setFolderIcon: Setter<string>;
  renameTo: string;
  setRenameTo: Setter<string>;
  renaming: boolean;
  setRenaming: Setter<boolean>;
  editingIcon: boolean;
  setEditingIcon: Setter<boolean>;
  confirmDelete: boolean;
  setConfirmDelete: Setter<boolean>;
  confirmReset: boolean;
  setConfirmReset: Setter<boolean>;
  boards: DeclaredBoard[] | null;
  boardBusy: boolean;
  boardNote: string | null;
  boardFull: boolean;
  openBoard: (boardId: string, here: boolean) => void;
  boxRef: MutableRefObject<HTMLDivElement | null>;
  placed: (estWidth: number, estHeight: number) => React.CSSProperties;
}

/** The boards the right-clicked cartridge declares, read from its installed manifest. */
function readBoardsOf(boardPlugin: string | null, setBoards: Setter<DeclaredBoard[] | null>): (() => void) | undefined {
  if (!boardPlugin) return;
  let alive = true;
  withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled').then(
    (res) => {
      if (!alive) return;
      const p = res?.success ? ((res.plugins ?? []) as Array<{ id: string; manifest?: Record<string, unknown> }>).find(x => x.id === boardPlugin) : undefined;
      setBoards(p?.manifest ? readBoards(p.manifest) : []);
    },
    (err: unknown) => { if (alive) { console.warn('[DockContextMenu] boards unreadable:', err); setBoards([]); } },
  );
  return () => { alive = false; };
}

/** Opens a declared board; what went wrong is said here, in the menu that was pressed. */
function openBoardWith(d: BoardDeps, boardId: string, here: boolean): void {
  const { boardPlugin, boardBusy, setBoardBusy, setBoardNote, setBoardFull, onClose, t } = d;
  if (!boardPlugin || boardBusy) return;
  setBoardBusy(true);
  setBoardNote(null);
  openDeclaredBoard(boardPlugin, boardId, here).then((outcome) => {
    setBoardBusy(false);
    if (outcome === 'opened') { onClose(); return; }
    // the license wall is up and says why: the menu steps aside instead of saying « full »
    if (outcome === 'license') { onClose(); return; }
    console.warn('[DockContextMenu] board not opened:', boardPlugin, boardId, outcome);
    // said HERE, in the menu that was pressed (doc 143 §6.6)
    if (outcome === 'full') { setBoardFull(true); setBoardNote(t('shell.board_full')); }
    else if (outcome === 'ambiguous') setBoardNote(t('shell.board_ambiguous'));
    else setBoardNote(t('shell.board_failed', { why: outcome }));
  }, (err: unknown) => {
    setBoardBusy(false);
    setBoardNote(t('shell.board_failed', { why: err instanceof Error ? err.message : String(err) }));
  });
}

/** Reads the box as it really is, and again whenever it grows under its own rows. */
function measureBox(boxRef: MutableRefObject<HTMLDivElement | null>, setBox: Setter<{ w: number; h: number } | null>): (() => void) | undefined {
  const el = boxRef.current;
  if (!el) return;
  const read = () => {
    const r = el.getBoundingClientRect();
    // 🎭 A box of zero is an element that has not been laid out, not a menu
    // the size of a point. Believing it would place every variant flush
    // against the cursor, which is off the edge on two of the four sides.
    if (r.width <= 0 || r.height <= 0) return;
    setBox(prev => (prev && prev.w === r.width && prev.h === r.height ? prev : { w: r.width, h: r.height }));
  };
  read();
  // The panel grows under its own rows (an icon editor opens, a confirm
  // appears): a single read at mount would keep placing it for the height it
  // no longer has.
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(read);
  ro.observe(el);
  return () => ro.disconnect();
}

/** A window of the theme, as every menu of the rail (railMenuSurface). */
const MENU_STYLE: React.CSSProperties = {
  position: 'fixed',
  minWidth: '180px',
  // A window of the theme, as every menu of the rail (railMenuSurface).
  ...RAIL_MENU_SURFACE,
  border: '1px solid var(--border-subtle)', borderRadius: '8px',
  padding: '6px', zIndex: 10002,
  display: 'flex', flexDirection: 'column', gap: '2px',
};

const BTN_STYLE: React.CSSProperties = {
  padding: '6px 10px', borderRadius: '5px', fontSize: '11px',
  background: 'transparent', border: 'none', cursor: 'pointer',
  color: 'var(--text-primary)', textAlign: 'left', width: '100%',
};

const hoverOn = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'var(--nav-btn-hover)'; };
const hoverOff = (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; };

/** A row of colour swatches (+ a 'none' reset) shared by the folder and item icon editors. */
function colorRow(t: MenuCtx['t'], current: string | undefined, onPick: (c?: string) => void): JSX.Element {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
      <button title={t('shell.icon_default')} onClick={() => onPick(undefined)} style={{
        width: '20px', height: '20px', borderRadius: '50%', cursor: 'pointer', background: 'transparent', padding: 0,
        border: `1px solid ${!current ? 'var(--accent)' : 'var(--border-subtle)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '9px',
      }}>✕</button>
      {ICON_COLOR_SWATCHES.map(c => (
        <button key={c} title={c} onClick={() => onPick(c)} style={{
          width: '20px', height: '20px', borderRadius: '50%', cursor: 'pointer', background: c, padding: 0,
          border: `2px solid ${current === c ? 'var(--text-primary)' : 'transparent'}`,
        }} />
      ))}
    </div>
  );
}

/** Right-click on the empty dock: add a removed app back, or make a folder. */
function dockMenu(c: MenuCtx): JSX.Element {
  const { dockConfig, t, boxRef, placed } = c;
  const dockedIds = getAllDockedIds(dockConfig);
  const missing = ALL_BUILTIN_ITEMS.filter(i => !dockedIds.has(i.id));
  // The menu can get tall (widget list + new-folder picker). Anchor its TOP to the
  // cursor in the upper half, or flip to anchor its BOTTOM in the lower half, and cap
  // the height with an internal scroll so the whole thing is always reachable.
  // An app picked here goes to the END of the dock and opens (NavBar's
  // addAndLaunch). It used to slot back at its catalogue position, in the
  // middle of a long dock, where nobody saw it arrive (field 2026-11-18).
  const dockMenuStyle: React.CSSProperties = {
    ...MENU_STYLE,
    minWidth: '280px', padding: '8px',
    ...placed(280, 520),
  };
  return (
    <div data-dock-ctx ref={boxRef} style={dockMenuStyle}>
      {/* Re-add a built-in widget the user previously removed from the dock. */}
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
        {t('shell.add_widget')}
      </div>
      {missingList(c, missing)}

      <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '2px 0 6px' }} />

      {newFolder(c)}

      {/* Back to the first-install dock. Two clicks: this discards an
          arrangement the user built by hand, and there is no undo. It unpins
          only — nothing is uninstalled, and cartridges can be re-pinned from
          MnemoHub. `resetConfig` existed from the start with no caller; the
          arrangement was only escapable through DevTools. */}
      <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '8px 0 6px' }} />
      {resetButton(c)}
    </div>
  );
}

/** The apps removed from the dock, each a click from coming back. */
function missingList(c: MenuCtx, missing: DockItem[]): JSX.Element {
  const { onAddItem, onClose, t, pack } = c;
  if (missing.length === 0) return (
    <div style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '2px 6px 6px' }}>
      {t('shell.all_widgets_present')}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', maxHeight: '152px', overflowY: 'auto', marginBottom: '6px' }}>
      {missing.map(item => (
        <button key={item.id} data-dock-add={item.id} style={{ ...BTN_STYLE, display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 8px' }}
          onClick={() => { onAddItem(item); onClose(); }}
          onMouseEnter={hoverOn} onMouseLeave={hoverOff}
        >
          <span style={{ width: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            {renderIcon(item.id, item.icon, pack, 15)}
          </span>
          <span style={{ flex: 1 }}>{item.label}</span>
          <span style={{ color: 'var(--text-muted)' }}>+</span>
        </button>
      ))}
    </div>
  );
}

/** A new folder: its name, its icon, the create button. */
function newFolder(c: MenuCtx): JSX.Element {
  const { onCreateFolder, onClose, t, pack, folderName, setFolderName, folderIcon, setFolderIcon } = c;
  return (
    <>
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
        {t('shell.new_folder')}
      </div>
      <input
        autoFocus placeholder={t('shell.folder_name')} value={folderName}
        onChange={e => setFolderName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && folderName.trim()) { onCreateFolder(folderName.trim(), [], folderIcon); onClose(); }
          if (e.key === 'Escape') onClose();
        }}
        style={{
          width: '100%', padding: '5px 8px', borderRadius: '5px', fontSize: '11px',
          background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)', outline: 'none', marginBottom: '6px',
          boxSizing: 'border-box',
        }}
      />
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '2px',
        marginBottom: '6px', maxHeight: '132px', overflowY: 'auto', padding: '2px',
      }}>
        {FOLDER_ICON_KEYS.map(key => (
          <button key={key} onClick={() => setFolderIcon(key)} style={{
            width: '28px', height: '28px', borderRadius: '5px', fontSize: '14px',
            background: folderIcon === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : 'transparent',
            border: `1px solid ${folderIcon === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)' : 'transparent'}`,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 100ms', color: 'var(--text-primary)',
          }}>{renderFolderIcon(key, pack, 15)}</button>
        ))}
      </div>
      <button
        disabled={!folderName.trim()}
        onClick={() => { onCreateFolder(folderName.trim(), [], folderIcon); onClose(); }}
        style={{
          ...BTN_STYLE, textAlign: 'center', fontWeight: 500,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
          background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)',
          color: 'var(--accent-violet, #7c4dff)', opacity: folderName.trim() ? 1 : 0.4,
        }}
      ><span style={{ display: 'flex', alignItems: 'center' }}>{renderFolderIcon(folderIcon, pack, 14)}</span>{t('shell.folder_create')} "{folderName || '…'}"</button>
    </>
  );
}

/** Back to the first-install dock, in two clicks. */
function resetButton(c: MenuCtx): JSX.Element {
  const { onResetDock, onClose, t, confirmReset, setConfirmReset } = c;
  return (
    <button
      onClick={() => {
        if (!confirmReset) { setConfirmReset(true); return; }
        onResetDock();
        onClose();
      }}
      onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      style={{
        ...BTN_STYLE, textAlign: 'center',
        color: confirmReset ? 'var(--accent-danger-text, #ff5555)' : 'var(--text-muted)',
        border: `1px solid ${confirmReset ? 'var(--accent-danger-border, rgba(255,68,68,0.25))' : 'transparent'}`,
      }}
    >{confirmReset ? t('shell.dock_reset_confirm') : t('shell.dock_reset')}</button>
  );
}

/** Right-click on a folder: rename, customize, delete. */
function folderMenu(c: MenuCtx, folderId: string): JSX.Element {
  const { dockConfig, renaming, editingIcon, boxRef, placed } = c;
  const fid = folderId;
  const entry = dockConfig.entries.find(e => e.kind === 'folder' && e.folder.id === fid);
  const folderData = entry?.kind === 'folder' ? entry.folder : null;

  // The icon editor is tall — anchor to the cursor's top, or flip to its bottom in
  // the lower half, and cap with scroll so it stays on screen.
  const containerStyle: React.CSSProperties = editingIcon
    ? { ...MENU_STYLE, ...placed(224, 380) }
    : { ...MENU_STYLE, ...placed(180, 160) };

  return (
    <div data-dock-ctx ref={boxRef} style={containerStyle}>
      {renaming ? (
        renameRow(c, fid)
      ) : editingIcon ? (
        folderIconEditor(c, fid, folderData)
      ) : (
        folderActions(c, fid, folderData)
      )}
    </div>
  );
}

/** Renaming a folder in place. */
function renameRow(c: MenuCtx, fid: string): JSX.Element {
  const { onRenameFolder, onClose, renameTo, setRenameTo } = c;
  return (
    <div style={{ padding: '2px', display: 'flex', gap: '4px' }}>
      <input autoFocus value={renameTo} onChange={e => setRenameTo(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && renameTo.trim()) { onRenameFolder(fid, renameTo.trim()); onClose(); }
          if (e.key === 'Escape') onClose();
        }}
        style={{ flex: 1, padding: '4px 6px', borderRadius: '4px', fontSize: '11px', background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', outline: 'none' }}
      />
      <button onClick={() => { if (renameTo.trim()) { onRenameFolder(fid, renameTo.trim()); onClose(); }}}
        style={{ ...BTN_STYLE, width: 'auto', padding: '4px 8px', background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)', color: 'var(--accent-violet, #7c4dff)' }}
      >OK</button>
    </div>
  );
}

/** A folder's icon and colour. */
function folderIconEditor(c: MenuCtx, fid: string, folderData: DockFolder | null): JSX.Element {
  const { onSetFolderIcon, onSetFolderColor, t, pack } = c;
  return (
    <div style={{ padding: '2px', minWidth: '224px' }}>
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px', padding: '0 4px' }}>
        {t('shell.customize')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '2px', maxHeight: '196px', overflowY: 'auto' }}>
        {FOLDER_ICON_KEYS.map(key => (
          <button key={key} onClick={() => onSetFolderIcon(fid, key)} style={{
            width: '28px', height: '28px', borderRadius: '5px',
            background: folderData?.icon === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : 'transparent',
            border: `1px solid ${folderData?.icon === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)' : 'transparent'}`,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 100ms', color: 'var(--text-primary)',
          }}>{renderFolderIcon(key, pack, 15, folderData?.iconColor)}</button>
        ))}
      </div>
      {colorRow(t, folderData?.iconColor, (c) => onSetFolderColor(fid, c))}
    </div>
  );
}

/** A folder's actions: rename, customize, delete in two clicks. */
function folderActions(c: MenuCtx, fid: string, folderData: DockFolder | null): JSX.Element {
  const { onDeleteFolder, onClose, t, pack, setRenameTo, setRenaming, setEditingIcon, confirmDelete, setConfirmDelete } = c;
  return (
    <>
      <button style={BTN_STYLE} onClick={() => { setRenaming(true); setRenameTo(folderData?.name ?? ''); }}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >✏ {t('shell.folder_rename')}</button>
      <button style={{ ...BTN_STYLE, display: 'flex', alignItems: 'center', gap: '8px' }} onClick={() => setEditingIcon(true)}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >
        <span style={{ display: 'flex', alignItems: 'center', width: '14px', justifyContent: 'center' }}>{renderFolderIcon(folderData?.icon, pack, 13)}</span>
        {t('shell.customize')}
      </button>
      <button
        style={{
          ...BTN_STYLE, color: 'var(--accent-danger-text)',
          background: confirmDelete ? 'rgba(255,60,60,0.12)' : 'transparent',
          border: confirmDelete ? '1px solid rgba(255,60,60,0.35)' : '1px solid transparent',
          fontWeight: confirmDelete ? 600 : 400,
        }}
        onClick={() => { if (confirmDelete) { onDeleteFolder(fid); onClose(); } else { setConfirmDelete(true); } }}
        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,60,60,0.12)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = confirmDelete ? 'rgba(255,60,60,0.12)' : 'transparent'; }}
      >✕ {confirmDelete ? t('shell.folder_delete_confirm') : t('shell.folder_delete')}</button>
    </>
  );
}

/** Right-click on an item: boards, launches, its icon, unpin. */
function itemMenu(c: MenuCtx, itemId: string): JSX.Element {
  const { dockConfig, onUnpin, onClose, t, pack, editingIcon, setEditingIcon, boards, boxRef, placed } = c;
  const isNotes = itemId === 'notes';
  const currentItem = findDockItem(dockConfig, itemId);
  if (editingIcon) return itemIconEditor(c, itemId, currentItem);

  // Launch-mode switcher — plugin cartridges render through the same iframe
  // host on the canvas and in a dedicated window, so EVERY plugin icon can
  // switch (items pinned before appTarget existed carry stale metadata, so
  // gating on appTarget === 'both' would hide the option from legacy pins).
  const canSwitchLaunch = currentItem?.type === 'plugin';
  const effectiveMode: 'widget' | 'standalone' =
    currentItem?.launchMode === 'widget' ? 'widget' : 'standalone';
  return (
    <div data-dock-ctx ref={boxRef} style={{ ...MENU_STYLE, ...placed(180, 220) }}>
      {isNotes && (
        <button style={{ ...BTN_STYLE, fontWeight: 500 }} onClick={() => { window.mnemo.plugins.launchWindow('infinity-notes').catch(console.error); onClose(); }}
          onMouseEnter={hoverOn} onMouseLeave={hoverOff}
        >❐ {t('shell.open_standalone')}</button>
      )}
      {canSwitchLaunch && boards && boards.length > 0 && boardsBlock(c, boards)}
      {canSwitchLaunch && launchBlock(c, itemId, effectiveMode)}
      <button style={{ ...BTN_STYLE, display: 'flex', alignItems: 'center', gap: '8px' }} onClick={() => setEditingIcon(true)}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >
        <span style={{ display: 'flex', alignItems: 'center', width: '14px', justifyContent: 'center' }}>{currentItem ? renderItemIcon(currentItem, pack, 13) : '◆'}</span>
        {t('shell.customize')}
      </button>
      <button style={BTN_STYLE} onClick={() => { onUnpin(itemId); onClose(); }}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >⊖ {t('shell.remove_from_dock')}</button>
    </div>
  );
}

/** The dock item behind an id, top level or inside a folder. */
function findDockItem(dockConfig: DockConfig, itemId: string): DockItem | undefined {
  let currentItem: DockItem | undefined;
  for (const e of dockConfig.entries) {
    if (e.kind === 'item' && e.item.id === itemId) { currentItem = e.item; break; }
    if (e.kind === 'folder') { const f = e.folder.items.find(i => i.id === itemId); if (f) { currentItem = f; break; } }
  }
  return currentItem;
}

/** An item's icon and colour, and their reset. */
function itemIconEditor(c: MenuCtx, itemId: string, currentItem: DockItem | undefined): JSX.Element {
  const { onSetItemIcon, onSetItemColor, onClose, t, pack, boxRef, placed } = c;
  const hasOverride = !!(currentItem?.iconKey || currentItem?.iconColor);
  return (
    <div data-dock-ctx ref={boxRef} style={{ ...MENU_STYLE, minWidth: '224px', ...placed(224, 380) }}>
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px', padding: '0 4px' }}>
        {t('shell.customize')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '2px', maxHeight: '196px', overflowY: 'auto' }}>
        {FOLDER_ICON_KEYS.map(key => (
          <button key={key} onClick={() => onSetItemIcon(itemId, key)} style={{
            width: '28px', height: '28px', borderRadius: '5px',
            background: currentItem?.iconKey === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : 'transparent',
            border: `1px solid ${currentItem?.iconKey === key ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)' : 'transparent'}`,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 100ms', color: 'var(--text-primary)',
          }}>{renderFolderIcon(key, pack, 15, currentItem?.iconColor)}</button>
        ))}
      </div>
      {colorRow(t, currentItem?.iconColor, (c) => onSetItemColor(itemId, c))}
      <button style={{ ...BTN_STYLE, marginTop: '6px', textAlign: 'center', opacity: hasOverride ? 1 : 0.4 }}
        disabled={!hasOverride}
        onClick={() => { onSetItemIcon(itemId, undefined); onSetItemColor(itemId, undefined); onClose(); }}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >↺ {t('shell.icon_default')}</button>
    </div>
  );
}

/** The boards the cartridge declares, and what opening one said. */
function boardsBlock(c: MenuCtx, boards: DeclaredBoard[]): JSX.Element {
  const { t, lang, boardBusy, boardNote, boardFull, openBoard } = c;
  return (
    <>
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '4px 10px 2px' }}>
        {t('shell.boards')}
      </div>
      {boards.map(b => (
        <div key={b.id}>
          <button style={{ ...BTN_STYLE, fontWeight: 500, display: 'flex', alignItems: 'center', gap: '8px', opacity: boardBusy ? 0.5 : 1 }}
            disabled={boardBusy} onClick={() => openBoard(b.id, false)} onMouseEnter={hoverOn} onMouseLeave={hoverOff}
          ><span style={{ width: '14px', display: 'flex', justifyContent: 'center' }}>⊞</span>{boardName(b, lang)}</button>
          {boardFull && (
            <button style={{ ...BTN_STYLE, display: 'flex', alignItems: 'center', gap: '8px', opacity: boardBusy ? 0.5 : 1 }}
              disabled={boardBusy} onClick={() => openBoard(b.id, true)} onMouseEnter={hoverOn} onMouseLeave={hoverOff}
            ><span style={{ width: '14px', display: 'flex', justifyContent: 'center' }}>↧</span>{t('shell.board_here', { name: boardName(b, lang) })}</button>
          )}
        </div>
      ))}
      {boardNote && <div role="status" style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '4px 10px', maxWidth: '220px' }}>{boardNote}</div>}
      <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '4px 0' }} />
    </>
  );
}

/** Open once in the other mode, and the launch mode itself. */
function launchBlock(c: MenuCtx, itemId: string, effectiveMode: LaunchMode): JSX.Element {
  const { onLaunchItem, onClose, t } = c;
  return (
    <>
      {/* One-shot: open in the OTHER mode right now, without changing the
          icon's configured behavior. */}
      <button
        style={{ ...BTN_STYLE, fontWeight: 500, display: 'flex', alignItems: 'center', gap: '8px' }}
        onClick={() => {
          onLaunchItem(itemId, effectiveMode === 'widget' ? 'standalone' : 'widget');
          onClose();
        }}
        onMouseEnter={hoverOn} onMouseLeave={hoverOff}
      >
        <span style={{ width: '14px', display: 'flex', justifyContent: 'center' }}>
          {effectiveMode === 'widget' ? '❐' : '▦'}
        </span>
        {effectiveMode === 'widget' ? t('shell.open_once_window') : t('shell.open_once_canvas')}
      </button>
      <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '4px 0' }} />
      <div style={{ fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '4px 10px 2px' }}>
        {t('shell.launch_mode')}
      </div>
      {launchModeButton(c, itemId, effectiveMode, 'widget', '▦', t('shell.launch_canvas'))}
      {launchModeButton(c, itemId, effectiveMode, 'standalone', '❐', t('shell.launch_window'))}
      <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '4px 0' }} />
    </>
  );
}

/** One launch mode: picked, it is the item's from now on. */
function launchModeButton(c: MenuCtx, itemId: string, effectiveMode: LaunchMode, mode: LaunchMode, icon: string, label: string): JSX.Element {
  const { onSetItemLaunchMode, onClose } = c;
  const active = effectiveMode === mode;
  return (
    <button
      style={{
        ...BTN_STYLE, display: 'flex', alignItems: 'center', gap: '8px',
        background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)' : 'transparent',
        border: `1px solid ${active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)' : 'transparent'}`,
      }}
      onClick={() => { onSetItemLaunchMode(itemId, mode); onClose(); }}
      onMouseEnter={e => { if (!active) hoverOn(e); }}
      onMouseLeave={e => { if (!active) hoverOff(e); }}
    >
      <span style={{ width: '14px', display: 'flex', justifyContent: 'center' }}>{icon}</span>
      <span style={{ flex: 1 }}>{label}</span>
      {active && <span style={{ color: 'var(--accent)', fontSize: '10px' }}>●</span>}
    </button>
  );
}


// ── Preset Menu ─────────────────────────────────────────────────────────────

/** The cartridge id behind a dock item (top level or in a folder), or null when it is not a cartridge. */
function pluginIdOf(dockConfig: DockConfig, itemId: string): string | null {
  for (const e of dockConfig.entries) {
    const item = e.kind === 'item' ? (e.item.id === itemId ? e.item : undefined) : e.folder.items.find(i => i.id === itemId);
    if (item) return item.type === 'plugin' ? (item.pluginId || item.id) : null;
  }
  return null;
}
