// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cometLayer — draws the comets on a 2D canvas laid over the brain (doc 173 §8).
 *
 * The site's drawing (proto-cerveau/socle.js `drawComet`): a trail of ten
 * segments that thicken towards the head, a bright head while it flies, a flash
 * where it lands. Added here: a halo around the window when the first comet of
 * a volley lands, drawn just OUTSIDE its frame (the backdrop is under the
 * window, so a halo inside would be hidden).
 *
 * At night the comets add light ('lighter'), by day they are ink: light added
 * to a light ground does not show, the same rule as the brain's points.
 *
 * Nothing is drawn while no volley flies: the caller clears once and stops.
 *
 * @module components/canvas/brain/cometLayer
 */
import {
  bezier, cometPath, cometProgress, firstLanding, FLASH, HALO_S, TRAIL,
  type Point, type Rect, type Volley,
} from './brainComets';
import { easeOutCubic } from '@mnemosyne_os/avatar/brainBackdropModel';

/** How the comets look: read from the `--brain-*` variables by the caller. */
export interface CometLook {
  /** One colour per engine region. */
  colors: readonly string[];
  /** The glow colour (`--brain-glow`): the bright core of a head at night. */
  glow: string;
  /** A light ground: ink instead of light. */
  day: boolean;
  /** The effects' intensity, 0..1 (the settings' slider); 1 when absent. */
  strength?: number;
}

export interface CometLayer {
  readonly canvas: HTMLCanvasElement;
  /** CSS pixels and the screen's pixel ratio (capped here). */
  resize(width: number, height: number, pixelRatio: number): void;
  /**
   * Draw `volleys` at `now`. `anchor` is a region on screen, `rectOf` a
   * window's box, both in this canvas's CSS pixels.
   */
  draw(volleys: readonly Volley[], now: number, look: CometLook, anchor: (region: number) => Point, rectOf: (target: string) => Rect | null): void;
  clear(): void;
  dispose(): void;
}

/** The site caps its trails canvas at 1.5: thin lines gain nothing above. */
const MAX_PIXEL_RATIO = 1.5;
const SEGMENTS = 10;

/** A 2D canvas on top of `host`, pointer-transparent. Null when 2D is unavailable. */
export function createCometLayer(host: HTMLElement): CometLayer | null {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    console.warn('[brain] no 2D context: the comets stay off');
    return null;
  }
  host.appendChild(canvas);
  let width = 1, height = 1, ratio = 1;
  // The intensity of the draw in progress: every alpha below is scaled by it.
  let strength = 1;

  function resize(w: number, h: number, pixelRatio: number): void {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    ratio = Math.min(MAX_PIXEL_RATIO, pixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }

  function clear(): void {
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  function comet(start: Point, ctrl: Point, end: Point, p: number, color: string, look: CometLook): void {
    if (!ctx) return;
    const head = Math.min(1, p);
    const tail = Math.max(0, head - TRAIL);
    let prev = bezier(start, ctrl, end, easeOutCubic(tail));
    ctx.strokeStyle = color;
    for (let i = 1; i <= SEGMENTS; i++) {
      const q = bezier(start, ctrl, end, easeOutCubic(tail + (head - tail) * (i / SEGMENTS)));
      ctx.globalAlpha = ((i / SEGMENTS) * 0.85) * strength;
      ctx.lineWidth = 0.6 + 2.2 * (i / SEGMENTS);
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      prev = q;
    }
    if (p < 1) {
      // The head: a bright core at night; by day a light core would vanish.
      ctx.globalAlpha = strength; ctx.fillStyle = look.day ? color : look.glow;
      ctx.beginPath(); ctx.arc(prev.x, prev.y, look.day ? 2.2 : 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = (look.day ? 0.25 : 0.5) * strength; ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(prev.x, prev.y, 5, 0, Math.PI * 2); ctx.fill();
    } else if (p < 1 + FLASH) {
      const f = 1 - (p - 1) / FLASH;
      ctx.globalAlpha = (f) * strength; ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(end.x, end.y, 3 + 9 * (1 - f), 0, Math.PI * 2); ctx.fill();
    }
  }

  function halo(rect: Rect, age: number, color: string): void {
    if (!ctx) return;
    const k = age / HALO_S;
    const out = 3 + 10 * easeOutCubic(k);
    ctx.globalAlpha = ((1 - k) * 0.9) * strength;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const x = rect.left - out, y = rect.top - out, w = rect.width + out * 2, h = rect.height + out * 2;
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 14 + out);
    else ctx.rect(x, y, w, h);
    ctx.stroke();
  }

  function draw(volleys: readonly Volley[], now: number, look: CometLook, anchor: (region: number) => Point, rectOf: (target: string) => Rect | null): void {
    if (!ctx) return;
    clear();
    // The intensity scales every alpha this layer sets.
    strength = Math.max(0, Math.min(1, look.strength ?? 1));
    if (strength <= 0) return;
    ctx.globalCompositeOperation = look.day ? 'source-over' : 'lighter';
    ctx.lineCap = 'round';
    for (const v of volleys) {
      if (v.start === null) continue;
      const rect = rectOf(v.target);
      if (!rect) continue;
      const color = look.colors[v.region];
      if (!color) continue;
      const start = anchor(v.region);
      for (const c of v.comets) {
        const p = cometProgress(v, c, now);
        if (p === null || p <= 0 || p >= 1 + FLASH) continue;
        const path = cometPath(start, rect, c);
        comet(path.start, path.ctrl, path.end, p, color, look);
      }
      const landed = firstLanding(v);
      if (landed !== null && now >= landed && now - landed < HALO_S) halo(rect, now - landed, color);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  return {
    canvas,
    resize,
    draw,
    clear,
    dispose() { canvas.remove(); },
  };
}
