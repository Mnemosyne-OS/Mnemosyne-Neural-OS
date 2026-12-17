// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerTile — one file on the explorer's wall (doc 174).
 *
 * The thumbnail comes from main (`mnemo-media://t/…`). When main has none (an
 * mp3, a PDF, Linux), an image falls back to the file itself — Chromium draws
 * WebP, GIF, AVIF and SVG — and anything else shows its type and its name.
 * A tile never stays an empty hole.
 *
 * ∞ is drawn only on a file that is IN memory. A video in a watched folder
 * gets nothing: DocWatch does not read it, and saying otherwise would be the
 * app lying about what it remembers.
 *
 * @module components/widgets/explorer/ExplorerTile
 */
import { useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { Check, EyeOff, File, FileText, Film, Music, Play, Volume2 } from 'lucide-react';
import { mediaUrl, thumbUrl, THUMB_SIDE, type ExplorerFileRow, type ExplorerSize } from './explorerView';
import { badge, CHOSEN, MEMORY, NEVER, tileBase, tileChosen } from './explorerStyles';

interface Props {
  file: ExplorerFileRow;
  mediaKey: string;
  size: ExplorerSize;
  chosen: boolean;
  /** The sound the music bar plays (§14). */
  playing?: boolean;
  /** Layout style from the parent (flex basis for the mosaic, aspect for the grid). */
  style: CSSProperties;
  showName: boolean;
  memoryLabel: string;
  playingLabel?: string;
  onAspect: (path: string, aspect: number) => void;
  onPick: (e: MouseEvent) => void;
  onOpen: () => void;
  onDragStart?: (e: DragEvent) => void;
  /** The right-click: the parent decides whether this file has a menu. */
  onMenu?: (e: MouseEvent) => void;
}

/** A small original image is safe to draw whole; a 40 MB photo is not a thumbnail. */
const ORIGINAL_FALLBACK_MAX = 8 * 1024 * 1024;

export default function ExplorerTile(props: Props) {
  const { file, mediaKey, size, chosen } = props;
  const [stage, setStage] = useState<'thumb' | 'original' | 'icon'>('thumb');
  const canOriginal = file.kind === 'image' && file.size !== null && file.size <= ORIGINAL_FALLBACK_MAX;
  const src = stage === 'thumb'
    ? thumbUrl(file.path, mediaKey, THUMB_SIDE[size], file.mtime)
    : stage === 'original' ? mediaUrl(file.path, mediaKey) : null;
  const TypeIcon = file.kind === 'video' ? Film : file.kind === 'audio' ? Music : file.kind === 'doc' ? FileText : File;

  return (
    <button
      type="button"
      className="mnemo-explorer-tile"
      aria-label={file.name}
      aria-pressed={chosen}
      title={file.name}
      draggable={!!props.onDragStart}
      onDragStart={props.onDragStart}
      onClick={props.onPick}
      onDoubleClick={props.onOpen}
      onContextMenu={props.onMenu}
      style={{ ...tileBase, ...(chosen ? tileChosen : {}), ...props.style }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            if (w > 0 && h > 0) props.onAspect(file.path, w / h);
          }}
          onError={() => setStage(stage === 'thumb' && canOriginal ? 'original' : 'icon')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
        />
      ) : (
        <span style={{
          position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 8, padding: 10, color: file.kind === 'audio' ? MEMORY : 'var(--text-muted)', textAlign: 'center',
        }}>
          <TypeIcon size={size === 's' ? 20 : 28} />
          <span style={{
            fontSize: 11, color: 'var(--text-secondary)', overflow: 'hidden', display: '-webkit-box',
            WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', wordBreak: 'break-word',
          }}>{file.name}</span>
        </span>
      )}
      {file.kind === 'video' && src && (
        <span aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <span style={{ ...badge, position: 'static', width: 36, height: 36, borderRadius: 18 }}><Play size={16} /></span>
        </span>
      )}
      {file.memory === 'mem' && (
        <span title={props.memoryLabel} style={{ ...badge, top: 6, left: 6, color: MEMORY }}>∞</span>
      )}
      {file.memory === 'excluded' && (
        <span title={props.memoryLabel} style={{ ...badge, top: 6, left: 6, color: NEVER }}><EyeOff size={11} /></span>
      )}
      {props.playing && (
        <span title={props.playingLabel} style={{ ...badge, bottom: 6, right: 6, color: MEMORY }}><Volume2 size={12} /></span>
      )}
      {chosen && (
        <span aria-hidden="true" style={{ ...badge, top: 6, right: 6, background: CHOSEN, color: 'var(--bg-void)', border: 'none' }}>
          <Check size={12} strokeWidth={3} />
        </span>
      )}
      {props.showName && src && (
        <span style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, padding: '5px 8px', fontSize: 11, textAlign: 'left',
          background: 'color-mix(in srgb, var(--bg-void) 70%, transparent)', color: 'var(--text-primary)',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>{file.name}</span>
      )}
    </button>
  );
}
