// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * studioImageOps — the pixel arithmetic the studio does itself.
 *
 * Cutting a rectangle, painting a mask and putting a redrawn zone back over an
 * original are all arithmetic on bytes that are already decoded in this window.
 * Sending them to a Python sidecar to wait behind a matte would be theatre, and
 * it would make a manual crop impossible without the image engine installed.
 *
 * Everything here works in FRACTIONS of the image, because the picture is
 * displayed at whatever width the panel happens to be and every operation has
 * to mean the same thing on the full-resolution file.
 */
import { filterCss, isAdjusted, type PlaneAdjust } from './planeFilters';
import type { CropRect } from './cropGeometry';

const PNG_PREFIX = 'data:image/png;base64,';

/** The base64 payload of a data URL, without its header. */
export function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : '';
}

/** The mime type a data URL declares, or PNG when it declares nothing. */
export function mimeOf(dataUrl: string): string {
  const m = /^data:([^;,]+)[;,]/.exec(dataUrl);
  return m?.[1] ?? 'image/png';
}

/** Decodes a data URL into an image, or rejects rather than resolving empty. */
export function decode(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('DECODE_FAILED'));
    img.src = dataUrl;
  });
}

function context(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('NO_CANVAS');
  return { canvas, ctx };
}

/** A rectangle of fractions, in the picture's own pixels. */
export function pixelRect(rect: CropRect, w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  return {
    sx: Math.round(rect.x * w),
    sy: Math.round(rect.y * h),
    sw: Math.max(1, Math.round(rect.w * w)),
    sh: Math.max(1, Math.round(rect.h * h)),
  };
}

/** Cuts the frame the human drew, at the picture's own resolution. */
export async function cropToDataUrl(dataUrl: string, rect: CropRect): Promise<string> {
  const img = await decode(dataUrl);
  const { sx, sy, sw, sh } = pixelRect(rect, img.naturalWidth, img.naturalHeight);
  const { canvas, ctx } = context(sw, sh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  // PNG, so a generation with transparency keeps it.
  return canvas.toDataURL('image/png');
}

/**
 * The mask an inpainting model expects: white where it may draw, black elsewhere.
 *
 * Same pixel dimensions as the picture. A mask at any other size is silently
 * rescaled by the provider and the zone lands somewhere else.
 */
export async function maskFromZone(dataUrl: string, rect: CropRect): Promise<string> {
  const img = await decode(dataUrl);
  const { canvas, ctx } = context(img.naturalWidth, img.naturalHeight);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { sx, sy, sw, sh } = pixelRect(rect, img.naturalWidth, img.naturalHeight);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx, sy, sw, sh);
  return canvas.toDataURL('image/png');
}

/**
 * Puts a redrawn zone back over the original, keeping every pixel outside it.
 *
 * This is what makes "modify this zone" true on a route with no mask input: the
 * model redraws the whole frame, and only the rectangle the human drew is taken
 * from that answer. The picture outside the zone is byte-for-byte the original,
 * which is the promise the tool made.
 *
 * The redraw rarely comes back at the same size, so the zone is read from it in
 * ITS proportions rather than its pixels.
 */
export async function recomposeZone(originalUrl: string, redrawUrl: string, rect: CropRect): Promise<string> {
  const [original, redraw] = await Promise.all([decode(originalUrl), decode(redrawUrl)]);
  const { canvas, ctx } = context(original.naturalWidth, original.naturalHeight);
  ctx.drawImage(original, 0, 0);
  const dst = pixelRect(rect, original.naturalWidth, original.naturalHeight);
  const src = pixelRect(rect, redraw.naturalWidth, redraw.naturalHeight);
  ctx.drawImage(redraw, src.sx, src.sy, src.sw, src.sh, dst.sx, dst.sy, dst.sw, dst.sh);
  return canvas.toDataURL('image/png');
}

/**
 * How a plane SITS on the board: what the studio shows without touching bytes.
 *
 * Rotation, mirrors and adjustments are layout everywhere else in the studio,
 * and that promise is written on the panels. Baking is the deliberate act that
 * ends it for ONE picture, and it ends it the way the manual crop does: by
 * writing a NEW file next to the old one. The original is never re-encoded, so
 * nothing a person arranged can quietly destroy what the model produced.
 */
export interface PlaneLayout {
  rot: number;
  flipX: boolean;
  flipY: boolean;
  adjust: PlaneAdjust;
}

/**
 * Whether anything was actually arranged.
 *
 * A neutral plane baked writes a second copy of a file that already exists,
 * which costs disk and puts a plane on the board that says nothing new.
 */
export function hasLayout(layout: PlaneLayout): boolean {
  return layout.rot !== 0 || layout.flipX || layout.flipY || isAdjusted(layout.adjust);
}

/**
 * The pixel size a turned picture needs.
 *
 * 🪤 A square turned 45 degrees sweeps a box root-two wider than itself: keeping
 * the original size clips the corners of the very picture someone turned on
 * purpose. Same arithmetic as the board export, at the file's own resolution.
 *
 * 🪤 `Math.cos(Math.PI / 2)` is 6.1e-17 rather than zero, so a quarter turn
 * would otherwise ceil its way to one extra pixel of transparent edge, on every
 * bake, forever. The epsilon is what keeps a 90 degree turn exact.
 */
export function bakedSize(w: number, h: number, rot: number): { w: number; h: number } {
  const rad = (rot * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const snap = (v: number): number => Math.max(1, Math.ceil(v - 1e-6));
  return { w: snap(w * cos + h * sin), h: snap(w * sin + h * cos) };
}

/**
 * Paints one picture with its layout, centred in the box it needs.
 *
 * Apart from the canvas that holds it so the geometry can be checked without a
 * DOM, and it uses the SAME filter string the board paints with: one
 * interpretation of an adjustment, never a second one that drifts.
 */
export function paintLayout(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  size: { w: number; h: number },
  out: { w: number; h: number },
  layout: PlaneLayout,
): void {
  ctx.save();
  ctx.translate(out.w / 2, out.h / 2);
  ctx.rotate((layout.rot * Math.PI) / 180);
  ctx.scale(layout.flipX ? -1 : 1, layout.flipY ? -1 : 1);
  const filter = filterCss(layout.adjust);
  if (filter) ctx.filter = filter;
  ctx.drawImage(source, -size.w / 2, -size.h / 2, size.w, size.h);
  ctx.restore();
}

/**
 * The arrangement, become pixels: a new picture at the file's own resolution.
 *
 * PNG, always. A turned picture has transparent corners, and a JPEG has no
 * transparency: the corners of a rotated photograph would come back black.
 */
export async function bakeLayout(dataUrl: string, layout: PlaneLayout): Promise<string> {
  const img = await decode(dataUrl);
  const size = { w: img.naturalWidth, h: img.naturalHeight };
  const out = bakedSize(size.w, size.h, layout.rot);
  const { canvas, ctx } = context(out.w, out.h);
  paintLayout(ctx, img, size, out, layout);
  return canvas.toDataURL('image/png');
}

/** True when a string is a PNG data URL the host will accept. */
export function isPngDataUrl(v: string): boolean {
  return v.startsWith(PNG_PREFIX);
}
