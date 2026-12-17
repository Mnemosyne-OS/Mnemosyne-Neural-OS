// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerFiles — the wall of the explorer: sub-folders, then the files, in
 * one of four layouts (doc 174 §10, lots 1 and 4).
 *
 *  - mosaic: justified rows, each tile as wide as its picture (CSS flex: the
 *    tile grows by its aspect ratio, a spacer absorbs the last row);
 *  - grid: squares;
 *  - list: one line per file, its size and date;
 *  - timeline: the mosaic, cut by month of modification, undated files last.
 *
 * The aspect of a tile is learned from its thumbnail as it loads: before that
 * it wears its kind's default shape.
 *
 * @module components/widgets/explorer/ExplorerFiles
 */
import { useMemo, type DragEvent, type MouseEvent } from 'react';
import { EyeOff, File, FileText, Film, Folder, ImageIcon, Music, Volume2 } from 'lucide-react';
import ExplorerTile from './ExplorerTile';
import {
  CELL, defaultAspect, formatBytes, formatDate, groupAnchor, groupByMonth, mosaicTileStyle, ROW_HEIGHT, thumbUrl,
  type ExplorerFileRow, type ExplorerLayout, type ExplorerSize, type FileMemory, type FolderMemory,
} from './explorerView';
import { glass, MEMORY, NEVER, tileChosen } from './explorerStyles';

interface Props {
  files: ExplorerFileRow[];
  folders: Array<{ name: string; path: string; memory: FolderMemory }> | null;
  layout: ExplorerLayout;
  size: ExplorerSize;
  mediaKey: string;
  chosen: ReadonlySet<string>;
  /** The sound the music bar plays (§14), marked on its tile. */
  playingPath: string | null;
  aspects: ReadonlyMap<string, number>;
  lang: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  onAspect: (path: string, aspect: number) => void;
  onPick: (path: string, e: MouseEvent) => void;
  onOpen: (path: string) => void;
  onOpenFolder: (path: string) => void;
  onDragStart: (path: string, e: DragEvent) => void;
  /** The right-click on a file (doc 245 §11.1: « Make a video » on a note). */
  onMenu?: (path: string, e: MouseEvent) => void;
}

const memoryKey = (m: FileMemory | FolderMemory) => `explorer.mem.${m}`;

function MemoryGlyph({ memory, title }: { memory: FileMemory | FolderMemory; title: string }) {
  if (memory === 'mem') return <span title={title} style={{ color: MEMORY, fontSize: 14, lineHeight: 1 }}>∞</span>;
  if (memory === 'excluded') return <span title={title} style={{ color: NEVER, display: 'inline-flex' }}><EyeOff size={12} /></span>;
  return <span aria-hidden="true" style={{ width: 12 }} />;
}

export default function ExplorerFiles(props: Props) {
  const { files, folders, layout, size, mediaKey, chosen, aspects, lang, t } = props;
  const groups = useMemo(() => (layout === 'timeline' ? groupByMonth(files, lang) : []), [files, layout, lang]);

  const tile = (f: ExplorerFileRow, styleFor: 'mosaic' | 'grid') => {
    const ar = aspects.get(f.path) ?? defaultAspect(f.kind);
    const style = styleFor === 'mosaic'
      ? (() => { const m = mosaicTileStyle(ar, ROW_HEIGHT[size]); return { flexGrow: m.flexGrow, flexBasis: m.flexBasis, height: m.height }; })()
      : { aspectRatio: '1 / 1' };
    return (
      <ExplorerTile
        key={f.path}
        file={f}
        mediaKey={mediaKey}
        size={size}
        chosen={chosen.has(f.path)}
        style={style}
        showName={styleFor === 'grid' && size !== 's'}
        memoryLabel={t(memoryKey(f.memory))}
        playing={f.path === props.playingPath}
        playingLabel={t('explorer.player.nowPlaying')}
        onAspect={props.onAspect}
        onPick={(e) => props.onPick(f.path, e)}
        onOpen={() => props.onOpen(f.path)}
        onDragStart={f.kind === 'image' ? (e) => props.onDragStart(f.path, e) : undefined}
        onMenu={props.onMenu ? (e) => props.onMenu?.(f.path, e) : undefined}
      />
    );
  };

  const mosaic = (list: ExplorerFileRow[]) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {list.map(f => tile(f, 'mosaic'))}
      <span aria-hidden="true" style={{ flexGrow: 9999, flexBasis: 0, height: 0 }} />
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {folders && folders.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 190px), 1fr))', gap: 8 }}>
          {folders.map(f => (
            <button
              key={f.path}
              type="button"
              className="mnemo-explorer-tile"
              title={f.path}
              onClick={() => props.onOpenFolder(f.path)}
              style={{ ...glass, display: 'flex', alignItems: 'center', gap: 9, height: 44, padding: '0 11px', borderRadius: 11, cursor: 'pointer', textAlign: 'left', minWidth: 0 }}
            >
              <Folder size={16} style={{ color: 'var(--text-secondary)', flex: '0 0 auto' }} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5 }}>{f.name}</span>
              <MemoryGlyph memory={f.memory} title={t(memoryKey(f.memory))} />
            </button>
          ))}
        </div>
      )}

      {layout === 'mosaic' && mosaic(files)}

      {layout === 'grid' && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${CELL[size]}px, 1fr))`, gap: 8 }}>
          {files.map(f => tile(f, 'grid'))}
        </div>
      )}

      {layout === 'timeline' && groups.map(g => (
        <section key={g.key} id={groupAnchor(g.key)} style={{ scrollMarginTop: 8 }}>
          <h3 style={{ margin: '6px 2px 8px', fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span style={{ textTransform: 'capitalize' }}>{g.key === 'unknown' ? t('explorer.unknownDate') : g.label}</span>
            <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text-muted)' }}>{t('explorer.fileCount', { count: g.files.length })}</span>
          </h3>
          {mosaic(g.files)}
        </section>
      ))}

      {layout === 'list' && (
        <div role="list" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {files.map(f => {
            const Icon = f.kind === 'video' ? Film : f.kind === 'audio' ? Music : f.kind === 'doc' ? FileText : f.kind === 'image' ? ImageIcon : File;
            const on = chosen.has(f.path);
            const playing = f.path === props.playingPath;
            return (
              <button
                key={f.path}
                type="button"
                role="listitem"
                aria-pressed={on}
                className="mnemo-explorer-tile"
                draggable={f.kind === 'image'}
                onDragStart={f.kind === 'image' ? (e) => props.onDragStart(f.path, e) : undefined}
                onClick={(e) => props.onPick(f.path, e)}
                onDoubleClick={() => props.onOpen(f.path)}
                onContextMenu={props.onMenu ? (e) => props.onMenu?.(f.path, e) : undefined}
                style={{
                  display: 'grid', gridTemplateColumns: '40px minmax(0, 1fr) 90px 110px 20px', alignItems: 'center', gap: 12,
                  height: 48, padding: '0 10px', borderRadius: 9, textAlign: 'left', cursor: 'pointer',
                  background: 'transparent', border: '1px solid transparent', color: 'var(--text-primary)',
                  ...(on ? { ...tileChosen, border: tileChosen.border } : {}),
                }}
              >
                <span style={{ width: 40, height: 32, borderRadius: 6, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-void)', color: 'var(--text-muted)' }}>
                  {f.kind === 'image' || f.kind === 'video'
                    ? <img src={thumbUrl(f.path, mediaKey, 96, f.mtime)} alt="" loading="lazy" draggable={false} onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    : <Icon size={15} />}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {playing && <Volume2 size={13} aria-label={t('explorer.player.nowPlaying')} style={{ color: MEMORY, flex: '0 0 auto' }} />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</span>
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatBytes(f.size, lang)}</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatDate(f.mtime, lang)}</span>
                <MemoryGlyph memory={f.memory} title={t(memoryKey(f.memory))} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
