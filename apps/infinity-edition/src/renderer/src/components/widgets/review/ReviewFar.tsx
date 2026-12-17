// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewFar — the review window seen from afar (doc 196 §22, doc 59 §6): how
 * many films wait for a review, large enough to read across the board, and
 * the film being played, still playing (ReviewPlayer sits above this layer in
 * its far size). With nothing playing, the latest waiting films as a small
 * contact sheet. A press brings the camera to the window.
 *
 * Drawn over the still-mounted body, so its ground is --widget-panel-solid.
 *
 * @module widgets/review/ReviewFar
 */
import { requestWidgetFocus } from '../../canvas/canvasPan';
import { thumbUrl } from '../explorer/explorerView';
import type { PanelReview } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;

/** How many waiting films the far sheet shows. */
const SHEET_MAX = 6;

/**
 * The far layer. Renders nothing near.
 * `waiting` is null while the list is not read (or could not be): `note` says
 * so, never a "0 waiting" nobody counted.
 */
export function ReviewFar({ id, far, waiting, note, latest, playing, mkey, t }: {
  id: string | undefined; far: boolean; waiting: number | null; note: string | null; latest: readonly PanelReview[]; playing: boolean; mkey: string | null; t: T;
}) {
  if (!far) return null;
  const sheet = latest.slice(0, SHEET_MAX);
  return (
    <div className={`rv-far${playing ? ' playing' : ''}`} data-testid="review-far">
      <button type="button" className="rv-far-face" aria-label={t('review.far.open')} onClick={() => { if (id) requestWidgetFocus(id); }}>
        {waiting === null
          ? <span className="rv-far-count"><span>{note}</span></span>
          : (
            <span className="rv-far-count">
              <strong>{waiting}</strong>
              <span>{t('review.far.waiting')}</span>
            </span>
          )}
        {!playing && waiting !== null && mkey && sheet.length > 0 && (
          <span className="rv-far-sheet">
            {sheet.map((r) => (
              <img key={r.id} src={thumbUrl(r.file, mkey, 256, null)} alt="" draggable={false}
                onError={(e) => { e.currentTarget.dataset.failed = '1'; }} />
            ))}
          </span>
        )}
      </button>
    </div>
  );
}
