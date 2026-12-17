// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * thumbDraw — how a thumbnail is drawn from a frame of the film and its title
 * (doc 244 §9, the first of the three ways). Pure arithmetic plus one drawing
 * function that only talks to a 2D context, so a test can drive it.
 *
 *  - The size follows the video's shape: 1280 × 720 for a landscape video
 *    (what YouTube asks), 1080 × 1920 for a Short, 1080 × 1080 for a square.
 *  - The frame fills the picture, cropped in the middle (cover).
 *  - The title wraps on at most three lines, in the system font, bold.
 *  - 🎨 The three styles' colours are written here on purpose: they are the
 *    picture's content, read on a platform, not the window's theme (same
 *    reason as the flags of LangFlag.tsx).
 *
 * @module widgets/review/thumbDraw
 */
import type { VideoFormat } from './reviewFilms';

export type ThumbPosition = 'top' | 'bottom';
export type ThumbTextSize = 'small' | 'medium' | 'large';
export type ThumbStyle = 'white' | 'yellow' | 'band';

export const THUMB_POSITIONS: readonly ThumbPosition[] = ['top', 'bottom'];
export const THUMB_SIZES: readonly ThumbTextSize[] = ['small', 'medium', 'large'];
export const THUMB_STYLES: readonly ThumbStyle[] = ['white', 'yellow', 'band'];

export interface ThumbText {
  value: string;
  position: ThumbPosition;
  size: ThumbTextSize;
  style: ThumbStyle;
}

/** The picture's size for a video shape; an unknown shape follows the frame's own. */
export function thumbSize(format: VideoFormat | null, srcW: number, srcH: number): { w: number; h: number } {
  const shape = format ?? (srcW > 0 && srcH > 0
    ? (srcH > srcW * 1.1 ? 'portrait' : srcW > srcH * 1.1 ? 'landscape' : 'square')
    : 'landscape');
  if (shape === 'portrait') return { w: 1080, h: 1920 };
  if (shape === 'square') return { w: 1080, h: 1080 };
  return { w: 1280, h: 720 };
}

/** The part of the frame that fills the picture, cropped in the middle. */
export function coverRect(srcW: number, srcH: number, outW: number, outH: number): { sx: number; sy: number; sw: number; sh: number } {
  if (srcW <= 0 || srcH <= 0) return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  const scale = Math.max(outW / srcW, outH / srcH);
  const sw = outW / scale;
  const sh = outH / scale;
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh };
}

/** Lines of `text` that fit `maxWidth`, word by word; a word longer than a line keeps a line of its own. At most `maxLines`, the last one cut with "…". */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (!line || measure(next) <= maxWidth) line = next;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`;
  while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

/** The text height for a size, as a share of the picture's short side. */
const SIZE_SHARE: Record<ThumbTextSize, number> = { small: 0.08, medium: 0.11, large: 0.15 };
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The 2D context calls the drawing uses (a canvas's, or a test's). */
export type ThumbContext = Pick<CanvasRenderingContext2D,
  'drawImage' | 'fillRect' | 'fillText' | 'strokeText' | 'measureText' | 'save' | 'restore'>
  & { font: string; fillStyle: string | CanvasGradient | CanvasPattern; strokeStyle: string | CanvasGradient | CanvasPattern; lineWidth: number; lineJoin: CanvasLineJoin; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline };

/**
 * Draws the thumbnail: the frame cropped to fill `out`, then the title in the
 * chosen place, size and style. An empty title draws the frame alone.
 */
export function drawThumb(ctx: ThumbContext, frame: CanvasImageSource, srcW: number, srcH: number, out: { w: number; h: number }, text: ThumbText): void {
  const r = coverRect(srcW, srcH, out.w, out.h);
  ctx.drawImage(frame, r.sx, r.sy, r.sw, r.sh, 0, 0, out.w, out.h);
  const value = text.value.trim();
  if (!value) return;
  const px = Math.round(Math.min(out.w, out.h) * SIZE_SHARE[text.size]);
  const margin = Math.round(out.w * 0.05);
  ctx.save();
  ctx.font = `800 ${px}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lines = wrapLines(value, out.w - margin * 2, (s) => ctx.measureText(s).width);
  const lineH = Math.round(px * 1.15);
  const block = lines.length * lineH;
  const top = text.position === 'top' ? margin : out.h - margin - block;
  if (text.style === 'band') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillRect(0, top - Math.round(px * 0.35), out.w, block + Math.round(px * 0.7));
  }
  lines.forEach((line, i) => {
    const y = top + i * lineH + lineH / 2;
    if (text.style === 'band') {
      ctx.fillStyle = '#111111';
    } else {
      ctx.lineWidth = Math.max(4, Math.round(px * 0.14));
      ctx.strokeStyle = '#000000';
      ctx.strokeText(line, out.w / 2, y);
      ctx.fillStyle = text.style === 'yellow' ? '#FFD400' : '#FFFFFF';
    }
    ctx.fillText(line, out.w / 2, y);
  });
  ctx.restore();
}
