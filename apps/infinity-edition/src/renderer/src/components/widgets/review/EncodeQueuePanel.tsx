// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EncodeQueuePanel — the encoding queue (doc 196 §20): the copy being made,
 * how far it is and the time left, the ones waiting, the ones finished.
 *
 *  - It follows main's `encodeQueue:changed` (every second while a job runs),
 *    never a poll of its own.
 *  - Three states: reading, unreadable, the queue (rule 11).
 *  - The time left is main's measure; before there is one, the panel says
 *    it is being measured, never a guess.
 *  - A finished copy: its real size against the size asked (and SAYS when it
 *    is over), its folder, the clipboard, a drag to another app.
 *  - Shown in the review window and in its own board window.
 *
 * @module widgets/review/EncodeQueuePanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBytes } from '../explorer/explorerView';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { ReviewIcon } from './ReviewIcon';
import { copyFilm, dragFilmOut, openFilmFolder } from './filmActions';
import { formatDuration, MAX_TRIES, queueParts, withDeadline, type FfmpegState, type PanelJob } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;
type Load = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; jobs: PanelJob[]; ffmpeg: FfmpegState };

/** The refusals and failures that have their own words. */
const KNOWN_ERRORS = new Set(['MISSING', 'UNKNOWN_REVIEW', 'INTERRUPTED', 'TIMEOUT', 'NO_OUTPUT', 'BAD_SOURCE', 'NOT_A_VIDEO']);

/** The queue as a list: the running copy, the waiting ones, the finished ones, each with its gestures. */
export function EncodeQueuePanel({ t, lang, onOpenReview }: { t: T; lang: string; onOpenReview?: (reviewId: string) => void }) {
  const [load, setLoad] = useState<Load>({ state: 'reading' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Whether the panel is still on screen: an answer after it closed is dropped. */
  const live = useRef(true);
  const refresh = useCallback(async () => {
    try {
      const res = await withDeadline(window.mnemo.encodeQueue.list());
      if (!live.current) return;
      if (res.success && res.data) setLoad({ state: 'ready', jobs: res.data.jobs as PanelJob[], ffmpeg: res.data.ffmpeg });
      else setLoad({ state: 'error', error: res.error ?? 'FAILED' });
    } catch (err) {
      if (live.current) setLoad({ state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    live.current = true;
    void refresh();
    const off = window.mnemo.encodeQueue.onChanged((e) => setLoad({ state: 'ready', jobs: e.jobs as PanelJob[], ffmpeg: e.ffmpeg }));
    return () => { live.current = false; off(); };
  }, [refresh]);

  const cancel = async (id: string) => {
    setError(null);
    try {
      const res = await withDeadline(window.mnemo.encodeQueue.cancel({ id }));
      if (!res.success) setError(t('review.queue.actionFailed', { error: res.error ?? 'FAILED' }));
    } catch (err) {
      setError(t('review.queue.actionFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };
  const clear = async () => {
    setError(null);
    try {
      const res = await withDeadline(window.mnemo.encodeQueue.clear());
      if (!res.success) setError(t('review.queue.actionFailed', { error: res.error ?? 'FAILED' }));
    } catch (err) {
      setError(t('review.queue.actionFailed', { error: err instanceof Error ? err.message : String(err) }));
    }
  };
  const folder = async (j: PanelJob) => {
    setError(null);
    const res = await openFilmFolder({ id: j.reviewId, ...(j.out ? { copy: j.out } : {}) });
    if (!res.ok) setError(t('review.folder.failed', { error: res.error }));
  };
  const copy = async (j: PanelJob) => {
    setError(null);
    setNotice(null);
    const res = await copyFilm({ id: j.reviewId, ...(j.out ? { copy: j.out } : {}) });
    if (res.ok) setNotice(t(res.data === 'file' ? 'review.share.copiedFile' : 'review.share.copiedPath'));
    else setError(t('review.share.failed', { error: res.error }));
  };

  if (load.state === 'reading') return <p className="lab rv-pad">{t('review.queue.loading')}</p>;
  if (load.state === 'error') {
    return (
      <p className="rv-pad rv-error" role="alert">{t('review.queue.error', { error: load.error })}
        <button onClick={() => void refresh()}>{t('review.retry')}</button>
      </p>
    );
  }

  const { running, waiting, finished } = queueParts(load.jobs);
  const failure = (j: PanelJob) => {
    if (j.error === 'TOO_SMALL' && j.minMB !== undefined) return t('review.queue.tooSmall', { min: j.minMB });
    const code = j.error ?? 'FAILED';
    return t('review.queue.failed', { error: KNOWN_ERRORS.has(code) ? t(`review.queue.err.${code}`) : code });
  };

  return (
    <section className="rv-queue" aria-label={t('review.queue.label')}>
      {load.ffmpeg === 'missing' && (
        <div className="rv-row hud rv-queue-warn">
          <span className="rv-grow">{t('review.encode.noFfmpeg')}</span>
          <button className="primary" onClick={() => openSettingsAt({ page: 'video' })}>{t('review.encode.openSettings')}</button>
        </div>
      )}
      {load.ffmpeg === 'unsupported' && <p className="lab hud rv-queue-warn">{t('review.encode.unsupported')}</p>}
      {notice && <p className="lab rv-ok" role="status">{notice}</p>}
      {error && <p className="rv-error" role="alert">{error}</p>}
      {load.jobs.length === 0 && <p className="lab">{t('review.queue.empty')}</p>}

      {running && (
        <div className="rv-job rv-job-running hud" data-job={running.id}>
          <div className="rv-row">
            <span className="rv-state rv-state-waiting">{t('review.queue.running')}</span>
            <strong className="rv-grow rv-job-title">{running.title}</strong>
            <span className="lab">{t('review.queue.target', { mb: running.targetMB })}</span>
          </div>
          <div className="rv-bar" role="progressbar" aria-label={t('review.queue.progress', { title: running.title })}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((running.progress ?? 0) * 100)}>
            <span style={{ width: `${Math.round((running.progress ?? 0) * 100)}%` }} />
          </div>
          <div className="rv-row lab">
            <span>{Math.round((running.progress ?? 0) * 100)} %</span>
            <span>{running.etaSeconds !== undefined ? t('review.queue.eta', { time: formatDuration(running.etaSeconds) }) : t('review.queue.etaUnknown')}</span>
            {running.speed !== undefined && <span>{t('review.queue.speed', { x: running.speed.toFixed(1) })}</span>}
            {running.attempt > 1 && <span>{t('review.queue.try', { n: running.attempt, max: MAX_TRIES })}</span>}
            {running.plan && <span>{`${running.plan.height ?? running.sourceHeight ?? ''}p · ${running.encoder ?? ''}`}</span>}
            <span className="rv-grow" />
            <button className="rv-danger" onClick={() => void cancel(running.id)}>{t('review.queue.cancel')}</button>
          </div>
          <p className="lab">{t('review.queue.keepsRunning')}</p>
        </div>
      )}

      {waiting.length > 0 && (
        <>
          <h4 className="rv-shelf-name">{t('review.queue.waiting')} <span className="rv-count">{waiting.length}</span></h4>
          <ul className="rv-jobs">
            {waiting.map((j) => (
              <li key={j.id} className="rv-job hud" data-job={j.id}>
                <div className="rv-row">
                  <span className="rv-grow rv-job-title">{j.title}</span>
                  <span className="lab">{t('review.queue.target', { mb: j.targetMB })}{j.maxHeight ? ` · ${j.maxHeight}p` : ''}</span>
                  <button onClick={() => void cancel(j.id)}>{t('review.queue.remove')}</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {finished.length > 0 && (
        <>
          <div className="rv-row">
            <h4 className="rv-shelf-name rv-grow">{t('review.queue.finished')} <span className="rv-count">{finished.length}</span></h4>
            <button onClick={() => void clear()}>{t('review.queue.clear')}</button>
          </div>
          <ul className="rv-jobs">
            {finished.map((j) => (
              <li key={j.id} className="rv-job hud" data-job={j.id}>
                <div className="rv-row">
                  <span className={`rv-state rv-state-${j.state === 'done' ? (j.over ? 'changes' : 'approved') : j.state === 'failed' ? 'rejected' : 'waiting'}`}>
                    {t(`review.queue.state.${j.state}`)}
                  </span>
                  {onOpenReview
                    ? <button className="rv-link rv-grow rv-job-title" onClick={() => onOpenReview(j.reviewId)}>{j.title}</button>
                    : <span className="rv-grow rv-job-title">{j.title}</span>}
                </div>
                {j.state === 'done' && j.bytes !== undefined && (
                  <div className="rv-row">
                    <span className={`lab${j.over ? ' rv-warn' : ''}`}>
                      {j.over
                        ? t('review.queue.over', { size: formatBytes(j.bytes, lang), mb: j.targetMB, n: j.attempt })
                        : t('review.queue.done', { size: formatBytes(j.bytes, lang), mb: j.targetMB })}
                    </span>
                    <span className="rv-grow" />
                    <button className="rv-icon" aria-label={t('review.folder.hint')} title={t('review.folder.hint')} onClick={() => void folder(j)}><ReviewIcon name="folder" /></button>
                    <button className="rv-icon" aria-label={t('review.share.copyHint')} title={t('review.share.copyHint')} onClick={() => void copy(j)}><ReviewIcon name="copy" /></button>
                    {j.out && (
                      <span className="rv-icon rv-drag-out" role="img" draggable aria-label={t('review.share.drag')} title={t('review.share.drag')}
                        onDragStart={(e) => dragFilmOut(e, { id: j.reviewId, ...(j.out ? { copy: j.out } : {}) }, (code) => setError(t('review.share.failed', { error: code })))}>
                        <ReviewIcon name="drag" />
                      </span>
                    )}
                  </div>
                )}
                {j.state === 'failed' && <p className="rv-error">{failure(j)}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
