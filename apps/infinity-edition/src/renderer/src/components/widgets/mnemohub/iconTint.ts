// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The colour of an app's icon, read from its pixels, for the store card's band.
 *
 * The band makes cards recognisable from across the grid: the eye finds the
 * orange card before it reads "Melete". The colour is MEASURED from the icon
 * (a data-URI image, or the emoji drawn on a canvas), never invented: an icon
 * with no colourful pixel (grey, monochrome, unreadable) gets no band, which
 * is a complete answer — a hue derived from the id would paint a colour the
 * icon does not have.
 */
import { useEffect, useState } from 'react';

/** Side of the square the icon is drawn into before sampling. */
const SAMPLE = 24;
/** Below this alpha a pixel is background, not icon. */
const MIN_ALPHA = 128;
/** Below this saturation (0..1) a pixel is grey and says nothing about hue. */
const MIN_SATURATION = 0.25;

/**
 * The saturation-weighted mean colour of the opaque, colourful pixels of an
 * RGBA buffer, as `rgb(r, g, b)`; `null` when no pixel is colourful.
 */
export function tintFromPixels(data: ArrayLike<number>): string | null {
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < MIN_ALPHA) continue;
    const pr = data[i] ?? 0, pg = data[i + 1] ?? 0, pb = data[i + 2] ?? 0;
    const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat < MIN_SATURATION) continue;
    r += pr * sat; g += pg * sat; b += pb * sat; w += sat;
  }
  if (w === 0) return null;
  return `rgb(${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)})`;
}

/** One answer per icon for the session: the pixels of an icon do not change. */
const cache = new Map<string, string | null>();

/**
 * Measurements run ONE at a time, each when the window is idle.
 *
 * Every card mounted its measurement at once when the Hub opened: ~30 image
 * decodes, canvas draws and pixel reads inside the same frames that lay the
 * grid out — a 161 ms task when the Hub opened (renderer profile, packaged
 * E43, 2026-10-06). The band is decoration and arrives a moment later.
 */
let line: Promise<void> = Promise.resolve();
function whenIdle(): Promise<void> {
  return new Promise(resolve => {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === 'function') ric(() => resolve(), { timeout: 500 });
    else setTimeout(resolve, 0);
  });
}
function queued<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(whenIdle).then(job);
  // The line never rejects, so one unreadable icon cannot stall the others.
  line = run.then(() => undefined, () => undefined);
  return run;
}

/** Draws the icon on a small canvas and reads its tint; `null` on any failure. */
async function measure(iconUrl: string | undefined, emoji: string | undefined): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE;
  canvas.height = SAMPLE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  if (iconUrl) {
    const img = new Image();
    img.decoding = 'async';
    img.src = iconUrl;
    await img.decode();
    ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
  } else if (emoji) {
    ctx.font = `${SAMPLE - 4}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, SAMPLE / 2, SAMPLE / 2);
  } else {
    return null;
  }
  return tintFromPixels(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data);
}

/** The icon's tint, `null` until measured and when there is none to read. */
export function useIconTint(iconUrl: string | undefined, emoji: string | undefined): string | null {
  const key = iconUrl || emoji || '';
  const [tint, setTint] = useState<string | null>(() => cache.get(key) ?? null);
  useEffect(() => {
    if (!key) return;
    if (cache.has(key)) { setTint(cache.get(key) ?? null); return; }
    let alive = true;
    // Another card with the same icon may have measured it while this one waited.
    queued(() => (cache.has(key) ? Promise.resolve(cache.get(key) ?? null) : measure(iconUrl, emoji)))
      .catch((err: unknown) => {
        // An icon that cannot be decoded only loses its band; say why once.
        console.warn('[MnemoHub] icon tint unreadable:', err instanceof Error ? err.message : String(err));
        return null;
      })
      .then(result => {
        cache.set(key, result);
        if (alive) setTint(result);
      });
    return () => { alive = false; };
  }, [key, iconUrl, emoji]);
  return tint;
}
