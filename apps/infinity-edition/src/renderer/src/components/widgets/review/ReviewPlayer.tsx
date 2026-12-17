// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewPlayer — a film played where the person is (doc 196 §22): docked at
 * the bottom of the library, enlarged over it, or shown large in the window's
 * far view, without leaving the library.
 *
 *  - 🚨 ONE video element, whatever the size or the distance: the player is
 *    rendered at a fixed place in the window and only its class changes
 *    (dock / large / far). A remount would restart the film each time the
 *    board pulls away; "the playback follows" is this element staying alive.
 *  - Enlarged, a click on the dark ground around the film brings it back to
 *    the dock (full views close on a click anywhere, skill style-cartouche).
 *  - The video's own controls give fullscreen.
 *
 * @module widgets/review/ReviewPlayer
 */
import { useState } from 'react';
import { mediaUrl } from '../explorer/explorerView';
import { ReviewIcon } from './ReviewIcon';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The film being played. */
export interface NowPlaying {
  /** The version played (its file). */
  reviewId: string;
  /** The film (its first version), to open it in the review view. */
  root: string;
  file: string;
  title: string;
}

export type PlayerSize = 'dock' | 'large';

/** The window's one player. Renders nothing when nothing plays. */
export function ReviewPlayer({ item, mkey, size, far, t, onSize, onClose, onOpen }: {
  item: NowPlaying | null; mkey: string | null; size: PlayerSize; far: boolean; t: T;
  onSize: (s: PlayerSize) => void; onClose: () => void; onOpen: (root: string) => void;
}) {
  /** The file the video element could not read: said in words, never a spinner that turns forever. */
  const [failedFile, setFailedFile] = useState<string | null>(null);
  if (!item || !mkey) return null;
  const mode = far ? 'far' : size;
  const failed = failedFile === item.file;
  return (
    <div className={`rv-player rv-player-${mode}`} role="region" aria-label={t('review.player.label')} data-player={mode}
      onClick={(e) => { if (!far && size === 'large' && e.target === e.currentTarget) onSize('dock'); }}>
      <div className="rv-player-box hud">
        <div className="rv-player-head">
          <span className="rv-player-title" title={item.title}>{item.title}</span>
          <button className="rv-icon" aria-label={t('review.player.open')} title={t('review.player.open')} onClick={() => onOpen(item.root)}>
            <ReviewIcon name="open" />
          </button>
          {size === 'dock'
            ? <button className="rv-icon" aria-label={t('review.player.enlarge')} title={t('review.player.enlarge')} onClick={() => onSize('large')}><ReviewIcon name="expand" /></button>
            : <button className="rv-icon" aria-label={t('review.player.shrink')} title={t('review.player.shrink')} onClick={() => onSize('dock')}><ReviewIcon name="collapse" /></button>}
          <button className="rv-icon" aria-label={t('review.player.close')} title={t('review.player.close')} onClick={onClose}>
            <ReviewIcon name="close" />
          </button>
        </div>
        {failed && <p className="rv-error rv-player-failed" role="alert">{t('review.player.failed')}</p>}
        <video className="rv-player-video" src={mediaUrl(item.file, mkey)} controls autoPlay playsInline
          onError={() => setFailedFile(item.file)} />
      </div>
    </div>
  );
}
