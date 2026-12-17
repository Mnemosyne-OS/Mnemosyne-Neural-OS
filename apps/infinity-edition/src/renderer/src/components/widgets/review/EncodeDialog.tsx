// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EncodeDialog — "a lighter copy of this film" (doc 196 §20): the size it must
 * stay under, an optional ceiling on the picture, and what main plans for it,
 * read before the job joins the queue.
 *
 *  - The plan is asked 400 ms after the last change (ffprobe on the film):
 *    the picture height, the bitrates, or "too small: at least N MB".
 *  - A film already under the size is said so and cannot be queued: a
 *    "lighter" copy must never weigh as much or more (doc 196 §21, D1).
 *  - Without ffmpeg the dialog says where it is installed, and adds nothing.
 *  - Escape or a click outside closes it; nothing is queued before "Add".
 *
 * @module widgets/review/EncodeDialog
 */
import { useEffect, useRef, useState } from 'react';
import { formatBytes } from '../explorer/explorerView';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import {
  formatDuration, HEIGHT_OPTIONS, parseTargetMB, SIZE_PRESETS, withDeadline, type FfmpegState, type PanelReview,
} from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;
type Plan = { seconds: number; width: number; height: number; sourceBytes: number | null; plan: { videoKbps: number; audioKbps: number; height: number | null } };
type PlanState = { kind: 'idle' } | { kind: 'asking' } | { kind: 'ok'; data: Plan } | { kind: 'tooSmall'; minMB: number } | { kind: 'error'; error: string };

/** How long the field rests before the plan is asked again. */
const PLAN_DEBOUNCE_MS = 400;
/** Refusals of `encodeQueue:add` that have their own sentence. */
const ADD_ERRORS = new Set(['ALREADY_UNDER', 'NOT_A_VIDEO']);

/** Asks a lighter copy of one review's film: the size, the ceiling, main's plan, then the queue. */
export function EncodeDialog({ review, t, lang, onClose, onQueued }: {
  review: Pick<PanelReview, 'id' | 'title'>; t: T; lang: string; onClose: () => void; onQueued: (reused: boolean) => void;
}) {
  const [text, setText] = useState('16');
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  const [plan, setPlan] = useState<PlanState>({ kind: 'idle' });
  const [ffmpeg, setFfmpeg] = useState<FfmpegState | null>(null);
  /** The film's short side (its "p"), from the first plan main answered. */
  const [sourceShort, setSourceShort] = useState<number | null>(null);
  /** The queue could not be read: the dialog says so instead of showing nothing. */
  const [queueError, setQueueError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  const target = parseTargetMB(text);

  useEffect(() => {
    let live = true;
    withDeadline(window.mnemo.encodeQueue.list())
      .then((res) => {
        if (!live) return;
        if (res.success && res.data) setFfmpeg(res.data.ffmpeg);
        else setQueueError(res.error ?? 'FAILED');
      })
      .catch((err: unknown) => {
        console.warn('[encode] queue not read:', err);
        if (live) setQueueError(err instanceof Error ? err.message : String(err));
      });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  useEffect(() => {
    if (target === null || ffmpeg !== 'ready') { setPlan({ kind: 'idle' }); return; }
    const n = ++asked.current;
    setPlan({ kind: 'asking' });
    const timer = window.setTimeout(() => {
      withDeadline(window.mnemo.encodeQueue.plan({ reviewId: review.id, targetMB: target, maxHeight }))
        .then((res) => {
          if (n !== asked.current) return;
          if (res.success && res.data) {
            setPlan({ kind: 'ok', data: res.data });
            setSourceShort(Math.min(res.data.width, res.data.height));
          }
          else if (res.error === 'TOO_SMALL' && typeof res.minMB === 'number') setPlan({ kind: 'tooSmall', minMB: res.minMB });
          else setPlan({ kind: 'error', error: res.error ?? 'FAILED' });
        })
        .catch((err: unknown) => { if (n === asked.current) setPlan({ kind: 'error', error: err instanceof Error ? err.message : String(err) }); });
    }, PLAN_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [review.id, target, maxHeight, ffmpeg]);

  const add = async () => {
    if (target === null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await withDeadline(window.mnemo.encodeQueue.add({ reviewId: review.id, targetMB: target, maxHeight }));
      if (res.success && res.data) onQueued(res.data.reused);
      else setError(ADD_ERRORS.has(res.error ?? '') ? t(`review.encode.err.${res.error}`) : res.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const ok = plan.kind === 'ok' ? plan.data : null;
  const alreadyUnder = ok && target !== null && ok.sourceBytes !== null && ok.sourceBytes <= target * 1_048_576;
  // The "p" is the short side: a vertical Short of 1080 × 1920 is 1080p, and its 720p is 720 × 1280.
  // Kept once known: the next plan being asked never brings back the heights the film is already under.
  const short = sourceShort;
  const heights = HEIGHT_OPTIONS.filter((h) => short === null || h < short);
  // A ceiling the film is already under caps nothing: it goes back to automatic.
  useEffect(() => {
    if (maxHeight !== null && short !== null && maxHeight >= short) setMaxHeight(null);
  }, [maxHeight, short]);

  return (
    <div className="rv-modal-back" onClick={() => { if (!busy) onClose(); }}>
      <div className="rv-modal hud" role="dialog" aria-modal="true" aria-label={t('review.encode.title', { title: review.title })}
        onClick={(e) => e.stopPropagation()}>
        <h3 className="rv-title">{t('review.encode.title', { title: review.title })}</h3>
        {ffmpeg === 'missing' && (
          <div className="rv-col">
            <p>{t('review.encode.noFfmpeg')}</p>
            <div className="rv-row">
              <button className="primary" onClick={() => { openSettingsAt({ page: 'video' }); onClose(); }}>{t('review.encode.openSettings')}</button>
            </div>
          </div>
        )}
        {ffmpeg === 'unsupported' && <p>{t('review.encode.unsupported')}</p>}
        {queueError && <p className="rv-error" role="alert">{t('review.queue.error', { error: queueError })}</p>}
        {ffmpeg === 'ready' && (
          <>
            <label className="rv-col">
              <span className="lab">{t('review.encode.size')}</span>
              <input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={target === null}
                onKeyDown={(e) => { if (e.key === 'Enter' && target !== null && plan.kind === 'ok' && !alreadyUnder) void add(); }} />
            </label>
            <div role="group" aria-label={t('review.encode.presets')} className="rv-chips">
              {SIZE_PRESETS.map((n) => (
                <button key={n} className={`chip-tile${target === n ? ' chosen' : ''}`} aria-pressed={target === n} onClick={() => setText(String(n))}>
                  {t('review.encode.mb', { n })}
                </button>
              ))}
            </div>
            <label className="rv-row">
              <span className="lab">{t('review.encode.height')}</span>
              <select value={maxHeight ?? ''} onChange={(e) => setMaxHeight(e.target.value === '' ? null : Number(e.target.value))}>
                <option value="">{t('review.encode.auto')}</option>
                {heights.map((h) => <option key={h} value={h}>{`${h}p`}</option>)}
              </select>
            </label>
            <p className="lab rv-plan" role="status">
              {target === null && t('review.encode.badSize')}
              {target !== null && plan.kind === 'asking' && t('review.encode.planning')}
              {plan.kind === 'tooSmall' && t('review.encode.tooSmall', { min: plan.minMB })}
              {plan.kind === 'error' && t('review.encode.planFailed', { error: plan.error })}
              {ok && (
                <>
                  {t('review.encode.source', { duration: formatDuration(ok.seconds), height: short ?? ok.height, size: ok.sourceBytes === null ? '—' : formatBytes(ok.sourceBytes, lang) })}
                  <br />
                  {ok.plan.audioKbps > 0
                    ? t('review.encode.plan', { height: `${ok.plan.height ?? short ?? ok.height}p`, video: ok.plan.videoKbps, audio: ok.plan.audioKbps })
                    : t('review.encode.planSilent', { height: `${ok.plan.height ?? short ?? ok.height}p`, video: ok.plan.videoKbps })}
                  {alreadyUnder && <><br />{t('review.encode.alreadyUnder')}</>}
                </>
              )}
            </p>
            <p className="lab">{t('review.encode.hint')}</p>
          </>
        )}
        {error && <p className="rv-error" role="alert">{t('review.encode.addFailed', { error })}</p>}
        <div className="rv-row">
          <span className="rv-grow" />
          <button onClick={onClose} disabled={busy}>{t('review.encode.cancel')}</button>
          {ffmpeg === 'ready' && (
            <button className="primary" disabled={busy || target === null || plan.kind === 'tooSmall' || plan.kind === 'error' || !!alreadyUnder} onClick={() => void add()}>{t('review.encode.add')}</button>
          )}
        </div>
      </div>
    </div>
  );
}
