// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlacementOverlay — the crosshair between "put this on the board" and where.
 *
 * Armed by a widget (the studio's "on the board" button), it takes over the
 * canvas until the human clicks a spot or gives up. The picture follows the
 * cursor at its real size for the current zoom, because the question being
 * answered is "does it fit HERE", and a dot cannot answer that.
 *
 * Escape and a right-click both cancel, since both already mean "not that" on
 * this canvas.
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { getCanvasPan, getCanvasZoom } from '../canvasPan';
import { addImageItem, PHOTO_DEFAULT_W, STICKER_DEFAULT_W } from './useOrnaments';
import {
  PLACEMENT_EVENT, cancelPlacement, getPendingPlacement, screenToWorld,
  type PendingPlacement,
} from './stickerPlacement';

export default function PlacementOverlay({ canvasRef }: { canvasRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<PendingPlacement | null>(getPendingPlacement);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The store is a module singleton; this is the ornaments subscription idiom.
  useEffect(() => {
    const sync = () => setPending(getPendingPlacement());
    window.addEventListener(PLACEMENT_EVENT, sync);
    return () => window.removeEventListener(PLACEMENT_EVENT, sync);
  }, []);

  // Escape gives up. Registered only while aiming, so it never competes with
  // the other things Escape closes on this canvas.
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancelPlacement();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pending]);

  // A notice outlives the overlay, so it clears itself.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  const place = useCallback((e: React.MouseEvent) => {
    if (!pending) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    // Without the canvas there is no world to place into; say so rather than
    // dropping the item at an arbitrary origin.
    if (!rect) {
      setNotice(t('imageStudio.placeFailed'));
      cancelPlacement();
      return;
    }
    const at = screenToWorld({ x: e.clientX, y: e.clientY }, rect, getCanvasPan(), getCanvasZoom());
    const ok = addImageItem(pending.kind, pending.path, at);
    setNotice(t(ok ? 'imageStudio.placed' : 'imageStudio.canvasFull'));
    cancelPlacement();
  }, [pending, canvasRef, t]);

  if (!pending) {
    return notice ? <div style={noticeStyle}>{notice}</div> : null;
  }

  const width = (pending.kind === 'photos' ? PHOTO_DEFAULT_W : STICKER_DEFAULT_W) * getCanvasZoom();

  return (
    <>
      <div
        data-testid="placement-overlay"
        onMouseMove={e => setCursor({ x: e.clientX, y: e.clientY })}
        onClick={place}
        onContextMenu={e => { e.preventDefault(); cancelPlacement(); }}
        style={{
          position: 'fixed', inset: 0, zIndex: 12000, cursor: 'crosshair',
          // No veil: the point of aiming is to see the board you are aiming at.
          background: 'transparent',
        }}
      >
        {cursor && pending.previewUrl && (
          <img
            src={pending.previewUrl}
            alt=""
            style={{
              position: 'fixed',
              left: cursor.x - width / 2,
              top: cursor.y - width / 2,
              width,
              opacity: 0.75,
              pointerEvents: 'none',
              borderRadius: 6,
              // The mark under the cursor is the picture at the size it will
              // land at, so "does it fit here" is answered before the click.
              filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.35))',
            }}
          />
        )}
      </div>
      <div style={hintStyle}>
        <span>{pending.label ? `${t('imageStudio.placeHint')} · ${pending.label}` : t('imageStudio.placeHint')}</span>
        <button onClick={() => cancelPlacement()} style={cancelStyle}>{t('imageStudio.placeCancel')}</button>
      </div>
    </>
  );
}

const hintStyle: React.CSSProperties = {
  position: 'fixed', bottom: 22, left: '50%', transform: 'translateX(-50%)', zIndex: 12001,
  display: 'flex', alignItems: 'center', gap: 10,
  padding: '8px 14px', borderRadius: 999, fontSize: 12,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
  pointerEvents: 'auto',
};

const cancelStyle: React.CSSProperties = {
  padding: '3px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

const noticeStyle: React.CSSProperties = {
  ...hintStyle,
  zIndex: 12000,
};
