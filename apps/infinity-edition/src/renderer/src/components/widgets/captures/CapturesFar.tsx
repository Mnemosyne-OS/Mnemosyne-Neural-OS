// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CapturesFar — the Captures window seen from afar (doc 220 §8, doc 59 §6):
 * the burst. The latest captures as a tight contact sheet, the ones nobody
 * opened yet outlined, and the count of new ones large enough to read from
 * the other side of the board. A press anywhere brings the camera to it.
 *
 * Drawn over the still-mounted body, so its ground is --widget-panel-solid.
 *
 * @module widgets/captures/CapturesFar
 */
import { useI18n } from '../../../i18n/useI18n';
import { useFarView } from '../../../hooks/useFarView';
import { requestWidgetFocus } from '../../canvas/canvasPan';
import { thumbUrl } from '../explorer/explorerView';
import { BURST_MAX, burstOf, picturePath, type CaptureItem } from './capturesModel';

/** The burst: the latest captures from afar, the new ones outlined. */
export default function CapturesFar({ id, items, mkey }: { id: string; items: readonly CaptureItem[]; mkey: string | null }) {
  const { t } = useI18n();
  const far = useFarView(id);
  if (!far) return null;
  const { tiles, fresh, total } = burstOf(items, BURST_MAX);
  return (
    <div className="cap-far" data-testid="captures-far">
      <button type="button" className="cap-far-face" onClick={() => requestWidgetFocus(id)}>
        <div className="cap-far-count">
          <strong>{fresh}</strong>
          <span>{t('captures.far.fresh', { n: fresh })}</span>
          <span className="cap-far-total">{t('captures.far.total', { n: total })}</span>
        </div>
        {tiles.length === 0 ? (
          <p className="cap-far-empty">{t('captures.empty')}</p>
        ) : (
          <div className="cap-far-sheet">
            {tiles.map((c) => (
              <div key={c.id} className={`cap-far-tile${c.status === 'new' ? ' is-new' : ''}`}>
                {mkey ? <img src={thumbUrl(picturePath(c), mkey, 256, c.createdAt)} alt="" draggable={false} /> : null}
                {c.marks.length ? <span className="cap-far-marks">{c.marks.length}</span> : null}
              </div>
            ))}
          </div>
        )}
      </button>
    </div>
  );
}
