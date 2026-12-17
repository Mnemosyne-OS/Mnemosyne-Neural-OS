// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneLayers — who is in front of whom, in folders you can open, hide and
 * rearrange (doc 92 §17).
 *
 * The board's stacking order is the order of its array; this panel shows it as
 * a tree, front first, the way every layers panel has read since Photoshop 1.0.
 * Folders are `layerTree`'s: each row can be hidden with its eye, dragged into
 * or out of a folder, and stepped forward or back among its siblings. Clicking
 * a plane selects it on the board; clicking a folder brings its planes under
 * the eye.
 *
 * Thumbnails come from the pictures the board already read; a plane whose file
 * has not come back shows its words instead of an empty square, because a row
 * that says nothing cannot be picked out of a stack of forty.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronUp, ChevronDown, ChevronRight, ImageOff, GripVertical, Layers, Eye, EyeOff, Folder, FolderOpen,
  KeyRound, RefreshCw, FolderPlus, Ungroup, Trash2, ArrowUpDown,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import InfinityLoader from './InfinityLoader';
import type { Artboard } from './studioBoardStore';
import { buildRows, targetFor, type DropTarget, type LayerGroup, type LayerItem, type TreeRow } from './layerTree';

export interface PlaneLayersProps {
  /** In board order: first is at the BACK. */
  boards: Artboard[];
  /** The plan's folders. */
  groups: LayerGroup[];
  urls: Record<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** A folder's name was clicked: bring its planes under the eye. */
  onFocusGroup: (groupId: string) => void;
  /** Dropped somewhere in the tree. */
  onMove: (item: LayerItem, target: DropTarget) => void;
  /** One step toward the front (-1) or the back (+1) among its siblings. */
  onStep: (item: LayerItem, dir: -1 | 1) => void;
  /** The eye: shown ↔ hidden. */
  onToggleEye: (item: LayerItem) => void;
  /** A folder folded or unfolded in the panel. */
  onToggleFold: (groupId: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  /** A new empty folder; its id, so its name opens for typing (null = refused). */
  onNewFolder?: () => string | null;
  /** Removes a folder and keeps what it held. */
  onUngroup?: (groupId: string) => void;
  /** Removes a folder with every plane in it. Ctrl+Z brings it all back. */
  onDeleteFolder?: (groupId: string) => void;
  /** Turns a folder's order front for back (doc 92 §25). */
  onReverseFolder?: (groupId: string) => void;
  onClose: () => void;
  /** Rendered inside the palette: no frame and no title of its own. */
  embedded?: boolean;
  /**
   * Splitting the selected picture into layers, offered where people look for
   * layers. `blocked` is why it cannot run now ('' = it can), SHOWN under the
   * button rather than hidden in a tooltip.
   */
  split?: {
    blocked: string;
    onRun: () => void;
    /** When a split is running, since when (ms). null = none running. */
    runningSince?: number | null;
    /**
     * When the block is a missing key: the two gestures that fix it, offered
     * HERE, where the reason is read (not only under the route selector).
     */
    fix?: { onAddKey: () => void; onRecheck: () => void };
  };
}

const itemOf = (row: TreeRow): LayerItem =>
  (row.kind === 'plane' ? { kind: 'plane', id: row.board.id } : { kind: 'group', id: row.group.id });

const keyOf = (item: LayerItem): string => `${item.kind}:${item.id}`;

export default function PlaneLayers({
  boards, groups, urls, selectedId, onSelect, onFocusGroup, onMove, onStep, onToggleEye, onToggleFold,
  onRenameGroup, onNewFolder, onUngroup, onDeleteFolder, onReverseFolder, onClose, embedded = false, split,
}: PlaneLayersProps) {
  const { t } = useI18n();
  const rows = useMemo(() => buildRows(boards, groups), [boards, groups]);
  /** The row being dragged, and where the drop would land. */
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [over, setOver] = useState<{ row: number; band: 'above' | 'into' | 'below' } | null>(null);
  /** The folder whose name is being edited, and the draft. */
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** Read by the native listeners, which outlive a render's closure. */
  const dragRef = useRef<LayerItem | null>(null);
  const rowsRef = useRef<TreeRow[]>([]);
  rowsRef.current = rows;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  /**
   * 🚨 The drop is handled NATIVELY, here, and not with React's onDrop.
   *
   * The canvas root listens for dragover/drop to import files (CanvasCapture),
   * and React delegates its own events at the app ROOT, above the canvas: the
   * canvas's native listener fires BEFORE any React handler inside it, and the
   * capture flow would open over a gesture about ordering. Stopping the event on
   * this panel keeps the canvas out of it, so the move lives here too.
   */
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;

    const hit = (e: DragEvent): { index: number; target: DropTarget; band: 'above' | 'into' | 'below' } | null => {
      const node = (e.target as HTMLElement | null)?.closest?.('[data-row-index]');
      if (!(node instanceof HTMLElement)) return null;
      const index = Number(node.dataset.rowIndex);
      const row = rowsRef.current[index];
      if (!row) return null;
      const box = node.getBoundingClientRect();
      const target = targetFor(row, e.clientY, box.top, box.height);
      const band = row.kind === 'group' && target.parentId === row.group.id
        ? 'into'
        : (target.index > row.index ? 'below' : 'above');
      return { index, target, band };
    };

    const onOver = (e: DragEvent): void => {
      if (!dragRef.current) return;
      e.stopPropagation();
      // Without this, the drop is never legal and nothing lands.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const h = hit(e);
      setOver(h ? { row: h.index, band: h.band } : null);
    };

    const onDrop = (e: DragEvent): void => {
      const item = dragRef.current;
      if (!item) return;
      e.stopPropagation();
      e.preventDefault();
      const h = hit(e);
      dragRef.current = null;
      setDragKey(null);
      setOver(null);
      if (!h) return;
      // A row dropped into its own gap, on either side, has not moved.
      const self = rowsRef.current.find(r => keyOf(itemOf(r)) === keyOf(item));
      if (self && h.target.parentId === self.parentId
        && (h.target.index === self.index || h.target.index === self.index + 1)) return;
      onMoveRef.current(item, h.target);
    };

    el.addEventListener('dragover', onOver);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragover', onOver);
      el.removeEventListener('drop', onDrop);
    };
  }, []);

  /** How many siblings each parent has, to grey the step at either end. */
  const siblings = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.parentId ?? '', (m.get(r.parentId ?? '') ?? 0) + 1);
    return m;
  }, [rows]);

  const commitRename = (): void => {
    if (!editing) return;
    const name = editing.draft.trim();
    if (name) onRenameGroup(editing.id, name);
    setEditing(null);
  };

  return (
    <div ref={panelRef} style={embedded ? sectionBodyStyle : panelStyle} data-testid="plane-layers">
      {!embedded && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={titleStyle}>{t('imageStudio.layers')}</span>
          <button onClick={onClose} aria-label={t('imageStudio.close')} style={closeStyle}>×</button>
        </div>
      )}

      {split?.runningSince != null && (
        <InfinityLoader
          startedAt={split.runningSince}
          label={t('imageStudio.layersRunning')}
          detail={t('imageStudio.layersRunningDetail')}
        />
      )}
      {split && split.runningSince == null && (
        <>
          <button
            type="button"
            data-testid="layers-split"
            onClick={split.onRun}
            disabled={!!split.blocked}
            style={{ ...splitStyle, opacity: split.blocked ? 0.5 : 1, cursor: split.blocked ? 'default' : 'pointer' }}
          >
            <Layers size={12} /> {t('imageStudio.layersSplit')}
          </button>
          {split.blocked && <div style={emptyStyle}>{split.blocked}</div>}
          {split.blocked && split.fix && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" style={fixStyle} onClick={split.fix.onAddKey}>
                <KeyRound size={12} /> {t('imageStudio.addKey')}
              </button>
              <button type="button" style={fixStyle} onClick={split.fix.onRecheck}>
                <RefreshCw size={12} /> {t('imageStudio.recheckRoutes')}
              </button>
            </div>
          )}
        </>
      )}

      {onNewFolder && (
        <button
          type="button"
          data-testid="layers-new-folder"
          onClick={() => {
            const id = onNewFolder();
            // Its name opens for typing at once: a folder is named when it is made.
            if (id) setEditing({ id, draft: t('imageStudio.folderNewName') });
          }}
          style={fixStyle}
        >
          <FolderPlus size={12} /> {t('imageStudio.folderNew')}
        </button>
      )}

      {rows.length === 0 && <div style={emptyStyle}>{t('imageStudio.noLayers')}</div>}

      {rows.map((row, i) => {
        const item = itemOf(row);
        const key = keyOf(item);
        const isGroup = row.kind === 'group';
        const selected = !isGroup && row.board.id === selectedId;
        const last = (siblings.get(row.parentId ?? '') ?? 1) - 1;
        const ownHidden = isGroup ? !!row.group.hidden : !!row.board.hidden;
        const edge = over?.row === i ? over.band : null;
        return (
          <div
            key={key}
            data-testid={isGroup ? `layer-group-${row.group.id}` : `layer-${row.board.id}`}
            data-row-index={i}
            // 🪤 Not while its name is being edited: a draggable row gives the
            // mouse to the drag and the text cannot be selected (doc 96 §10).
            draggable={!(isGroup && editing?.id === row.group.id)}
            onDragStart={e => {
              dragRef.current = item;
              setDragKey(key);
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                // Chromium refuses to start a drag with an empty payload; the
                // item itself travels in the ref, not in here.
                e.dataTransfer.setData('text/plain', key);
              }
            }}
            onDragEnd={() => { dragRef.current = null; setDragKey(null); setOver(null); }}
            style={{
              ...rowStyle,
              marginLeft: row.depth * 12,
              opacity: dragKey === key ? 0.4 : row.shown ? 1 : 0.45,
              background: isGroup ? 'var(--bg-input)' : 'var(--bg-surface)',
              border: selected || edge === 'into'
                ? '1px solid var(--accent-violet, #7c4dff)'
                : '1px solid var(--border-subtle)',
              // The gap that would receive the drop, drawn as an edge.
              ...(edge === 'above' ? { boxShadow: 'inset 0 2px 0 var(--accent-violet, #7c4dff)' } : {}),
              ...(edge === 'below' ? { boxShadow: 'inset 0 -2px 0 var(--accent-violet, #7c4dff)' } : {}),
            }}
          >
            <span style={gripStyle} title={t('imageStudio.dragToOrder')} aria-hidden="true">
              <GripVertical size={12} />
            </span>
            <button
              type="button"
              onClick={() => onToggleEye(item)}
              aria-label={ownHidden ? t('imageStudio.layerShow') : t('imageStudio.layerHide')}
              title={ownHidden ? t('imageStudio.layerShow') : t('imageStudio.layerHide')}
              aria-pressed={!ownHidden}
              style={stepStyle}
            >
              {ownHidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>

            {isGroup ? (
              <>
                <button
                  type="button"
                  onClick={() => onToggleFold(row.group.id)}
                  aria-label={row.group.collapsed ? t('imageStudio.folderOpen') : t('imageStudio.folderFold')}
                  aria-expanded={!row.group.collapsed}
                  style={stepStyle}
                >
                  {row.group.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                </button>
                {editing?.id === row.group.id ? (
                  <input
                    autoFocus
                    value={editing.draft}
                    onChange={e => setEditing({ id: row.group.id, draft: e.target.value })}
                    onBlur={commitRename}
                    onKeyDown={e => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                    aria-label={t('imageStudio.folderRename')}
                    style={renameStyle}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onFocusGroup(row.group.id)}
                    onDoubleClick={() => setEditing({ id: row.group.id, draft: row.group.name })}
                    title={t('imageStudio.folderHint')}
                    style={pickStyle}
                  >
                    {row.group.collapsed ? <Folder size={14} /> : <FolderOpen size={14} />}
                    <span style={labelStyle}>{row.group.name || t('imageStudio.folderUntitled')}</span>
                    <span style={countStyle}>{row.count}</span>
                  </button>
                )}
                {onReverseFolder && row.count > 1 && (
                  <button
                    type="button"
                    data-testid={`folder-reverse-${row.group.id}`}
                    onClick={() => onReverseFolder(row.group.id)}
                    aria-label={t('imageStudio.folderReverse')}
                    title={t('imageStudio.folderReverse')}
                    style={stepStyle}
                  >
                    <ArrowUpDown size={13} />
                  </button>
                )}
                {onUngroup && (
                  <button
                    type="button"
                    data-testid={`folder-ungroup-${row.group.id}`}
                    onClick={() => onUngroup(row.group.id)}
                    aria-label={t('imageStudio.folderUngroup')}
                    title={t('imageStudio.folderUngroup')}
                    style={stepStyle}
                  >
                    <Ungroup size={13} />
                  </button>
                )}
                {onDeleteFolder && (
                  <button
                    type="button"
                    data-testid={`folder-delete-${row.group.id}`}
                    onClick={() => onDeleteFolder(row.group.id)}
                    // The count is IN the words: what goes with the folder is said
                    // before the click, not discovered after it.
                    aria-label={t('imageStudio.folderDelete', { count: row.count })}
                    title={t('imageStudio.folderDelete', { count: row.count })}
                    style={stepStyle}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => onSelect(row.board.id)}
                title={row.board.prompt}
                style={pickStyle}
              >
                {row.board.path && urls[row.board.path]
                  ? <img src={urls[row.board.path]} alt="" style={thumbStyle} />
                  : <span style={{ ...thumbStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ImageOff size={12} />
                  </span>}
                <span style={labelStyle}>{row.board.prompt || t('imageStudio.untitled')}</span>
              </button>
            )}

            {/* Up is toward the front, matching what the list shows. */}
            <button
              type="button"
              onClick={() => onStep(item, -1)}
              disabled={row.index === 0}
              aria-label={t('imageStudio.bringForward')}
              title={t('imageStudio.bringForward')}
              style={{ ...stepStyle, opacity: row.index === 0 ? 0.3 : 1 }}
            >
              <ChevronUp size={13} />
            </button>
            <button
              type="button"
              onClick={() => onStep(item, 1)}
              disabled={row.index >= last}
              aria-label={t('imageStudio.sendBackward')}
              title={t('imageStudio.sendBackward')}
              style={{ ...stepStyle, opacity: row.index >= last ? 0.3 : 1 }}
            >
              <ChevronDown size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

const fixStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 7,
  cursor: 'pointer', fontSize: 10.5,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const splitStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '5px 9px',
  borderRadius: 7, fontSize: 11, marginBottom: 4,
  background: 'var(--bg-surface)', border: '1px solid var(--accent-violet, #7c4dff)',
  color: 'var(--text-primary)',
};

/** As a section: the body only, sized by whatever holds it. */
const sectionBodyStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 4,
};

const panelStyle: React.CSSProperties = {
  position: 'absolute', top: 0, left: 0, bottom: 0, width: 210, zIndex: 40,
  display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto',
  padding: 10, boxSizing: 'border-box',
  background: 'var(--bg-panel)', borderRight: '1px solid var(--border-subtle)',
};

const titleStyle: React.CSSProperties = {
  flex: 1, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--text-secondary)',
};

const closeStyle: React.CSSProperties = {
  padding: '0 4px', borderRadius: 6, fontSize: 15, lineHeight: 1, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 2,
  padding: 3, borderRadius: 8,
};

const pickStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6,
  padding: 2, borderRadius: 6, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-primary)', textAlign: 'left',
};

const renameStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, fontSize: 10.5, padding: '3px 5px', borderRadius: 5,
  background: 'var(--bg-input)', border: '1px solid var(--accent-violet, #7c4dff)',
  color: 'var(--text-primary)',
};

const thumbStyle: React.CSSProperties = {
  width: 30, height: 30, flexShrink: 0, borderRadius: 5, objectFit: 'cover',
  background: 'var(--bg-void, rgba(0,0,0,0.2))', color: 'var(--text-muted)',
};

const labelStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, fontSize: 10.5, lineHeight: 1.25,
  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
};

const countStyle: React.CSSProperties = {
  fontSize: 9.5, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0,
};

const gripStyle: React.CSSProperties = {
  display: 'flex', color: 'var(--text-muted)', cursor: 'grab', flexShrink: 0,
};

const stepStyle: React.CSSProperties = {
  display: 'flex', padding: 2, borderRadius: 5, cursor: 'pointer', flexShrink: 0,
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

const emptyStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-muted)', padding: '8px 2px',
};
