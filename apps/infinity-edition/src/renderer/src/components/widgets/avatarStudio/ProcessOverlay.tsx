// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProcessOverlay — a picture becoming a face, drawn on the Avatar Studio's stage
 * as it happens (doc 181 §6). Only what the steps really produced: the picture,
 * the subject cut out, the face's points set down one after the other, the frame
 * classified into skin and hair. When the face is read, the overlay fades and the
 * particles gather on the stage behind it.
 *
 * The reading itself takes a second once the picture is cut out: the steps are
 * then SHOWN one after the other, each long enough for the eye to follow, and the
 * particles wait for the last one (onDone). The data shown is the read's own.
 *
 * @module widgets/avatarStudio/ProcessOverlay
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { ProcessView } from './processView';

/** The points are set down over this long, so the eye can follow them. */
const POINTS_SPREAD_MS = 1100;
/** The frame's classification wipes in from the top over this long. */
const MAP_WIPE_MS = 900;
/** The map stays whole this long before the particles take over. */
const MAP_HOLD_MS = 400;

/** When the map begins to show: once its points have all been set down. */
const mapStartOf = (v: ProcessView): number | null =>
  v.classified ? Math.max(v.classified.at, (v.points?.at ?? 0) + POINTS_SPREAD_MS) : null;

/** An image from a data URL, loaded once per URL. */
function useImage(src: string | undefined): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) { setImg(null); return; }
    let cancelled = false;
    const el = new Image();
    el.onload = () => { if (!cancelled) setImg(el); };
    el.onerror = () => console.warn('[ProcessOverlay] a picture could not be decoded');
    el.src = src;
    return () => { cancelled = true; };
  }, [src]);
  return img;
}

/** A box of `w`×`h` fitted whole inside `bw`×`bh`, centred. */
function fit(w: number, h: number, bw: number, bh: number) {
  const k = Math.min(bw / w, bh / h);
  return { x: (bw - w * k) / 2, y: (bh - h * k) / 2, k };
}

/** The map's own canvas, built once per classification (`for`). */
interface MapCache { canvas: HTMLCanvasElement | null; for: Uint8Array | null }

/** The decoded pictures the overlay draws, the cut-out first. */
interface Pictures { photo: HTMLImageElement | null; matte: HTMLImageElement | null }

/**
 * One frame of the overlay: the map once its turn has come, the picture and
 * its points before. Returns whether something still moves (another frame).
 */
function drawOverlay(
  canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, v: ProcessView, accent: string,
  pictures: Pictures, map: MapCache, onMapShown: () => void,
): boolean {
  const dpr = window.devicePixelRatio || 1;
  const bw = canvas.clientWidth, bh = canvas.clientHeight;
  if (canvas.width !== Math.round(bw * dpr) || canvas.height !== Math.round(bh * dpr)) {
    canvas.width = Math.round(bw * dpr); canvas.height = Math.round(bh * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  const t = performance.now();
  let animating = false;

  const mapStart = mapStartOf(v);
  if (v.classified && mapStart !== null && t >= mapStart) {
    // The frame, aligned on the eyes: its pixels, then skin and hair in the HUD's colours, wiping down.
    const c = v.classified;
    onMapShown();
    if (map.for !== c.px) {
      map.for = c.px;
      map.canvas = buildMapCanvas(c);
    }
    animating = drawMapWipe(ctx, c, map.canvas, (t - mapStart) / MAP_WIPE_MS, bw, bh, accent);
  } else {
    animating = drawPictureAndPoints(ctx, v, pictures, t, bw, bh, accent);
    // The map is read already: keep drawing until its turn comes.
    if (mapStart !== null) animating = true;
  }
  return animating;
}

/** The classified frame as a picture of its own: skin and hair in light, the ground clear. */
function buildMapCanvas(c: NonNullable<ProcessView['classified']>): HTMLCanvasElement {
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = c.width; mapCanvas.height = c.height;
  const mctx = mapCanvas.getContext('2d');
  if (mctx) {
    const out = mctx.createImageData(c.width, c.height);
    for (let i = 0; i < c.px.length; i++) {
      const kind = c.px[i] ?? 0, o = i * 4;
      const r = c.rgba[o] ?? 0, g = c.rgba[o + 1] ?? 0, b = c.rgba[o + 2] ?? 0;
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      // Skin: cyan light; hair: violet light; the ground: almost nothing.
      if (kind === 1) { out.data[o] = lum * 0.35; out.data[o + 1] = lum * 0.9; out.data[o + 2] = lum; out.data[o + 3] = 235; }
      else if (kind === 2) { out.data[o] = lum * 0.75 + 40; out.data[o + 1] = lum * 0.4; out.data[o + 2] = lum + 60; out.data[o + 3] = 235; }
      else { out.data[o + 3] = 0; }
    }
    mctx.putImageData(out, 0, 0);
  }
  return mapCanvas;
}

/** The map wiping down from the top (`progress` 0..1+); true while the wipe is under way. */
function drawMapWipe(
  ctx: CanvasRenderingContext2D, c: NonNullable<ProcessView['classified']>, mapCanvas: HTMLCanvasElement | null,
  progress: number, bw: number, bh: number, accent: string,
): boolean {
  let animating = false;
  const f = fit(c.width, c.height, bw, bh * 0.86);
  const wipe = Math.min(1, progress);
  if (wipe < 1) animating = true;
  if (mapCanvas) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, c.width * f.k, c.height * f.k * wipe);
    ctx.clip();
    ctx.drawImage(mapCanvas, f.x, f.y, c.width * f.k, c.height * f.k);
    ctx.restore();
    // The wipe's edge: a line of light.
    if (wipe < 1) {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(f.x, f.y + c.height * f.k * wipe - 1, c.width * f.k, 2);
      ctx.globalAlpha = 1;
    }
  }
  return animating;
}

/** The picture (the cut-out when there is one), then its points set down; true while points remain to set. */
function drawPictureAndPoints(
  ctx: CanvasRenderingContext2D, v: ProcessView, { photo, matte }: Pictures,
  t: number, bw: number, bh: number, accent: string,
): boolean {
  let animating = false;
  const pic = matte ?? photo;
  if (pic) {
    const f = fit(pic.naturalWidth, pic.naturalHeight, bw, bh * 0.86);
    ctx.globalAlpha = v.points ? 0.55 : 0.9;
    ctx.drawImage(pic, f.x, f.y, pic.naturalWidth * f.k, pic.naturalHeight * f.k);
    ctx.globalAlpha = 1;
    if (v.points && photo) {
      // The points are on the picture's pixels: the photo and its matte share them.
      const p = fit(v.points.width, v.points.height, bw, bh * 0.86);
      const shown = Math.min(v.points.list.length, Math.floor(v.points.list.length * (t - v.points.at) / POINTS_SPREAD_MS));
      if (shown < v.points.list.length) animating = true;
      ctx.fillStyle = accent;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 6;
      for (let i = 0; i < shown; i++) {
        const pt = v.points.list[i];
        if (!pt) continue;
        ctx.fillRect(p.x + pt[0] * p.k - 1, p.y + pt[1] * p.k - 1, 2, 2);
      }
      ctx.shadowBlur = 0;
    }
  }
  return animating;
}

type StepState = 'done' | 'now' | 'next' | 'skipped';

export function ProcessOverlay({ view, onDone }: { view: ProcessView; onDone?: () => void }) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const photo = useImage(view.photo);
  const matte = useImage(view.matte);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [now, setNow] = useState(() => performance.now());
  // What the eye has been shown: the map has begun, the whole read has played.
  const [mapShown, setMapShown] = useState(false);
  const [finished, setFinished] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // A new read starts from the top.
  useEffect(() => { setMapShown(false); setFinished(false); }, [view.startedAt]);
  // The face read: once its map has played, the particles take over.
  useEffect(() => {
    if (!view.spec) return;
    const end = (mapStartOf(view) ?? performance.now()) + MAP_WIPE_MS + MAP_HOLD_MS;
    const id = setTimeout(() => { setFinished(true); onDoneRef.current?.(); }, Math.max(0, end - performance.now()));
    return () => clearTimeout(id);
    // The read's steps are fixed once its face is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.spec]);

  // The seconds an image model has been drawing: a real clock, ticking once a second.
  useEffect(() => {
    if (view.step !== 'generating') return;
    const id = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(id);
  }, [view.step]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const accent = getComputedStyle(canvas).getPropertyValue('--as-hud').trim() || '#6fd6e8';
    let raf = 0;
    const map: MapCache = { canvas: null, for: null };

    const draw = () => {
      if (drawOverlay(canvas, ctx, viewRef.current, accent, { photo, matte }, map, () => setMapShown(true))) raf = requestAnimationFrame(draw);
    };
    draw();
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); draw(); });
    ro.observe(canvas);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [view.photo, view.matte, view.points, view.classified, photo, matte]);

  const order = ['photo', 'matte', 'points', 'map', 'particles'] as const;
  // The step under way: the picture, the cut-out, the points, the map, the particles gathering.
  const reached = finished ? 4 : mapShown ? 3 : view.step === 'reading' || view.points ? 2 : view.photo ? 1 : 0;
  const state = (i: number): StepState => {
    // Theia could not cut the subject out: the colours alone decided, and the list says so.
    if (i === 1 && reached > 1 && !view.matte) return 'skipped';
    return i < reached ? 'done' : i === reached ? 'now' : 'next';
  };

  return (
    <div className={`as-process${finished ? ' as-process-done' : ''}`} data-testid="process-overlay" data-step={view.step}>
      <canvas ref={canvasRef} className="as-process-canvas" aria-hidden />
      <ol className="as-steps" aria-label={t('avatarStudio.proc.title')}>
        {view.step === 'generating' && (
          <li data-state="now"><span className="as-step-mark" />{t('avatarStudio.proc.generating')} · {t('avatarStudio.proc.seconds', { s: Math.max(0, Math.round((now - view.startedAt) / 1000)) })}</li>
        )}
        {order.map((id, i) => (
          <li key={id} data-state={state(i)}>
            <span className="as-step-mark">{state(i) === 'done' ? '✓' : state(i) === 'skipped' ? '–' : ''}</span>
            {t(`avatarStudio.proc.${id}`)}
            {id === 'points' && view.points ? ` · ${view.points.list.length}` : ''}
          </li>
        ))}
      </ol>
    </div>
  );
}
