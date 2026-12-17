// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerLightbox — one file at the size of the screen (doc 174 §10, lot 1;
 * skill style-cartouche §5).
 *
 * The control bar sits at the top, centred; ✕ sits in the top-right corner;
 * a click ANYWHERE closes, the picture included. Only the controls keep their
 * click. ← → move through the folder's pictures and films, Échap closes. A sound
 * plays in the music bar instead (§14).
 *
 * ⚠️ One written exception to « the picture included »: a `<video>`
 * element. Its play, seek and volume controls are drawn INSIDE the
 * element, so a click on them is a click on the element, and closing there
 * would make a film impossible to pause. The element keeps its click; the
 * black around it still closes.
 *
 * Portaled to `document.body`: inside the plane it would be painted at the
 * board's zoom (doc 59 §6.7).
 *
 * @module components/widgets/explorer/ExplorerLightbox
 */
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, FileWarning, MessageSquareShare, X } from 'lucide-react';
import { MENU_Z } from '../../ui/ContextMenuShell';
import { mediaUrl, type ExplorerFileRow } from './explorerView';
import { useReleaseMedia } from './useReleaseMedia';
import { filmHandlers, type FilmLink } from './filmLink';

interface Props {
  items: ExplorerFileRow[];
  index: number;
  /** False where the chat cannot read the image (outside its fence). */
  canSendToChat: boolean;
  mediaKey: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  onIndex: (index: number) => void;
  onClose: () => void;
  onOpenWith: (file: ExplorerFileRow) => void;
  onSendToChat: (file: ExplorerFileRow) => void;
  /** A film tells the window it plays: the music waits. */
  film?: FilmLink;
}

/** Above every window and menu of the shell. */
const LIGHTBOX_Z = MENU_Z + 500;

const lightGlass: CSSProperties = {
  background: 'var(--lightbox-glass)',
  border: '1px solid var(--lightbox-edge)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 var(--lightbox-edge)',
  color: 'var(--lightbox-text)',
};
const barButton: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  height: 34, minWidth: 34, padding: '0 10px', borderRadius: 10, cursor: 'pointer',
  background: 'transparent', border: '1px solid transparent', color: 'var(--lightbox-text)', fontSize: 12.5,
};

const keep = (e: MouseEvent) => e.stopPropagation();

export default function ExplorerLightbox({ items, index, canSendToChat, mediaKey, t, onIndex, onClose, onOpenWith, onSendToChat, film }: Props) {
  const file = items[index] ?? null;
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  // A codec Chromium refuses (.wmv, .avi, some .mkv) is said, never a silent black player.
  const [failed, setFailed] = useState<string | null>(null);
  const src = file ? mediaUrl(file.path, mediaKey) : null;
  useReleaseMedia(mediaRef, src);

  // Latest values for the one listener, so it is attached once.
  const live = useRef({ index, count: items.length, onIndex, onClose });
  live.current = { index, count: items.length, onIndex, onClose };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = live.current;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); s.onClose(); return; }
      // A focused player seeks with the arrows: they are its keys, not the folder's.
      if (document.activeElement instanceof HTMLMediaElement) return;
      if (e.key === 'ArrowRight' && s.index < s.count - 1) { e.preventDefault(); e.stopPropagation(); s.onIndex(s.index + 1); }
      if (e.key === 'ArrowLeft' && s.index > 0) { e.preventDefault(); e.stopPropagation(); s.onIndex(s.index - 1); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (!file || !src) return null;
  const broken = failed === file.path;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: LIGHTBOX_Z, background: 'var(--lightbox-veil)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-out',
      }}
    >
      {broken && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, color: 'var(--lightbox-text)', textAlign: 'center', padding: 24 }}>
          <FileWarning size={48} />
          <div style={{ fontSize: 15 }}>{file.name}</div>
          <div style={{ fontSize: 13, opacity: 0.8 }}>{t('explorer.unplayable')}</div>
        </div>
      )}
      {!broken && file.kind === 'image' && (
        <img
          key={file.path}
          src={src}
          alt={file.name}
          draggable={false}
          onError={() => setFailed(file.path)}
          style={{ maxWidth: '96vw', maxHeight: 'calc(100vh - 110px)', objectFit: 'contain', marginTop: 40 }}
        />
      )}
      {!broken && file.kind === 'video' && (
        <video
          key={file.path}
          ref={(el) => { mediaRef.current = el; }}
          src={src}
          controls
          autoPlay
          {...filmHandlers(film, file.path)}
          onError={() => setFailed(file.path)}
          onClick={keep}
          style={{ maxWidth: '96vw', maxHeight: 'calc(100vh - 110px)', marginTop: 40, cursor: 'default' }}
        />
      )}
      <div
        onClick={keep}
        style={{
          ...lightGlass, position: 'fixed', top: 14, left: '50%', transform: 'translateX(-50%)',
          display: 'flex', alignItems: 'center', gap: 4, padding: 4, borderRadius: 14, cursor: 'default',
          maxWidth: 'calc(100vw - 120px)',
        }}
      >
        <button
          type="button"
          style={barButton}
          disabled={index === 0}
          title={t('explorer.previous')}
          aria-label={t('explorer.previous')}
          onClick={() => onIndex(index - 1)}
        ><ChevronLeft size={17} /></button>
        <span style={{ fontSize: 12.5, fontVariantNumeric: 'tabular-nums', padding: '0 6px', whiteSpace: 'nowrap' }}>
          {index + 1} / {items.length}
        </span>
        <button
          type="button"
          style={barButton}
          disabled={index >= items.length - 1}
          title={t('explorer.next')}
          aria-label={t('explorer.next')}
          onClick={() => onIndex(index + 1)}
        ><ChevronRight size={17} /></button>
        <span style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, padding: '0 8px', opacity: 0.85 }}>
          {file.name}
        </span>
        {file.kind === 'image' && canSendToChat && !broken && (
          <button type="button" style={barButton} title={t('explorer.sendToChat')} aria-label={t('explorer.sendToChat')} onClick={() => onSendToChat(file)}>
            <MessageSquareShare size={15} />
          </button>
        )}
        <button type="button" style={barButton} title={t('explorer.openWith')} aria-label={t('explorer.openWith')} onClick={() => onOpenWith(file)}>
          <ExternalLink size={15} />
        </button>
      </div>

      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        title={t('explorer.close')}
        aria-label={t('explorer.close')}
        style={{ ...lightGlass, ...barButton, position: 'fixed', top: 14, right: 14, borderRadius: 12, border: '1px solid var(--lightbox-edge)' }}
      ><X size={17} /></button>
    </div>,
    document.body,
  );
}
