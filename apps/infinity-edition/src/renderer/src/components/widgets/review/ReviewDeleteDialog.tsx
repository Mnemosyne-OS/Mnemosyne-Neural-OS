// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReviewDeleteDialog — removing a film from the review panel (doc 196 §14).
 *
 *  - Every version of the film goes, with its voice notes, to the system trash.
 *  - The videos go too only when the box is ticked (with the smaller copies
 *    the encoding queue made); main keeps one that another review still
 *    shows, or that sits outside the send folders, and the dialog says which
 *    were kept and why.
 *  - The film's script is never deleted, and the dialog says so: it lives in
 *    the film's own folder, which several films can share (doc 196 §19).
 *  - Escape or a click outside cancels; nothing moves before "Delete".
 *
 * @module widgets/review/ReviewDeleteDialog
 */
import { useEffect, useState } from 'react';
import { filmFiles, withDeadline, type PanelReview } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;
type Kept = { file: string; reason: string };

/** The file name at the end of a path, for the list of what was kept. */
function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

/**
 * The dialog that removes a film, or one video of a film, from the review panel: every version in `chain` at once.
 * The videos go only when the box is ticked, and it lists the ones main kept.
 */
export function ReviewDeleteDialog({ chain, t, onCancel, onDeleted, title: given }: {
  chain: PanelReview[]; t: T; onCancel: () => void; onDeleted: (ids: string[]) => void;
  /** The name the dialog asks about: a whole film's (doc 244 §6), else the last version's title. */
  title?: string;
}) {
  const [withVideos, setWithVideos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState<{ removed: string[]; kept: Kept[] } | null>(null);
  const files = filmFiles(chain);
  const title = given ?? chain[chain.length - 1]?.title ?? '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await withDeadline(window.mnemo.review.delete({ ids: chain.map((r) => r.id), withVideos }), 60_000);
      if (!res.success || !res.data) { setError(res.error ?? 'FAILED'); return; }
      const { removed, failed, keptVideos } = res.data;
      if (failed.length) setError(t('review.delete.someFailed', { count: failed.length }));
      // A kept video is worth one more look before the dialog closes.
      if (failed.length || (withVideos && keptVideos.length)) setKept({ removed, kept: keptVideos });
      else onDeleted(removed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rv-modal-back" onClick={() => { if (busy) return; if (kept) onDeleted(kept.removed); else onCancel(); }}>
      <div className="rv-modal hud" role="dialog" aria-modal="true" aria-label={t('review.delete.title', { title })}
        onClick={(e) => e.stopPropagation()}>
        <h3 className="rv-title">{t('review.delete.title', { title })}</h3>
        {!kept && (
          <>
            <p>{t('review.delete.body', { count: chain.length })}</p>
            <label className="rv-check">
              <input type="checkbox" checked={withVideos} onChange={(e) => setWithVideos(e.target.checked)} disabled={busy} />
              {t('review.delete.withVideos', { count: files.length })}
            </label>
            {withVideos && (
              <ul className="rv-files lab">{files.map((f) => <li key={f}>{baseName(f)}</li>)}</ul>
            )}
            <p className="lab">{t('review.delete.trashNote')}</p>
            <p className="lab">{t('review.delete.script')}</p>
            <div className="rv-row">
              <span className="rv-grow" />
              <button onClick={onCancel} disabled={busy}>{t('review.delete.cancel')}</button>
              <button className="rv-danger" onClick={() => void run()} disabled={busy}>{t('review.delete.confirm')}</button>
            </div>
          </>
        )}
        {kept && (
          <>
            {kept.kept.length > 0 && (
              <>
                <p>{t('review.delete.keptTitle', { count: kept.kept.length })}</p>
                <ul className="rv-files lab">
                  {kept.kept.map((k) => <li key={k.file}>{baseName(k.file)} · {t(`review.delete.kept.${k.reason}`)}</li>)}
                </ul>
              </>
            )}
            <div className="rv-row">
              <span className="rv-grow" />
              <button className="primary" onClick={() => onDeleted(kept.removed)}>{t('review.delete.done')}</button>
            </div>
          </>
        )}
        {error && <p className="rv-error" role="alert">{t('review.delete.failed', { error })}</p>}
      </div>
    </div>
  );
}
