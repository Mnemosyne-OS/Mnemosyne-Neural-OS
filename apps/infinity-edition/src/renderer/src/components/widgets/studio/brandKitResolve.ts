// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brandKitResolve — turning a kit's file paths into bytes a model can be shown.
 *
 * A kit stores WHERE its pictures are, never the pictures themselves: a logo
 * lives in a vault, gets re-exported, gets replaced, and a copy frozen inside
 * localStorage would quietly become last month's brand. So every generation
 * reads them again.
 *
 * Two rules do the work here.
 *
 * 🚨 A REFERENCE THAT CANNOT BE READ STOPS THE CALL. Dropping it and drawing
 * with the rest costs money and returns a picture missing a piece of its brand
 * — which looks completely fine, which is why nobody would ever notice. The
 * refusal names the file so the human can fix the kit.
 *
 * 🪤 Transparency is not decoration on a logo. Re-encoding everything as JPEG
 * would put a white box behind every mark, and the model would honour the box.
 * So the alpha channel decides the format: anything with a transparent pixel
 * stays PNG, everything else becomes a JPEG that fits.
 *
 * @module studio/brandKitResolve
 */
import { decode, mimeOf, base64Of } from './studioImageOps';
import type { KitPick } from './brandKit';

/** One picture, in the shape the host's generator takes. */
export interface ResolvedRef {
  data: string;
  mimeType: string;
  /** The file it came from — the strip labels the picture with it. */
  filePath: string;
}

/**
 * The long side a reference is scaled down to.
 *
 * A reference is looked AT, not reproduced: 1024px is more than any model
 * reads from it, and it keeps a four-picture kit inside the request body the
 * gate accepts. The ladder below is what a stubborn PNG walks down.
 */
const REF_SIDES = [1024, 768, 512];
/** Per picture, base64 characters — the gate's own ceiling for a list entry. */
const REF_MAX_CHARS = 1_000_000;
/** JPEG quality for a reference. Below this, banding starts telling the model
 *  about artefacts instead of about the brand. */
const REF_JPEG_Q = 0.86;

/** True as soon as one pixel is not fully opaque. */
function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const { data } = ctx.getImageData(0, 0, w, h);
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 255) < 255) return true;
  }
  return false;
}

/**
 * Scales one decoded picture down to a data URL small enough to travel.
 *
 * Returns null when even the smallest step is too big — a refusal, never a
 * silently-worse picture.
 */
export function shrinkForReference(img: HTMLImageElement): string | null {
  const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  for (const side of REF_SIDES) {
    const scale = longest > side ? side / longest : 1;
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    // The format follows the picture, not our convenience: a mark with holes
    // in it must keep them (see the module note).
    const url = hasAlpha(ctx, w, h)
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', REF_JPEG_Q);
    if (base64Of(url).length <= REF_MAX_CHARS) return url;
  }
  return null;
}

/** What a resolution failed on, in terms the studio can put in a sentence. */
export class KitResolveError extends Error {
  constructor(public readonly filePath: string, public readonly code: string) {
    super(`${code}: ${filePath}`);
    this.name = 'KitResolveError';
  }
}

/**
 * Reads every picture of a kit, in the kit's own order.
 *
 * @param picks - The kit's pictures.
 * @param read - How to get a file's bytes. Injected so this is testable without
 *               the preload bridge, and so the caller owns the IPC.
 */
export async function resolveKitRefs(
  picks: KitPick[],
  read: (path: string) => Promise<{ success: boolean; error?: string; data?: string }>,
): Promise<ResolvedRef[]> {
  const out: ResolvedRef[] = [];
  for (const pick of picks) {
    let answer: { success: boolean; error?: string; data?: string };
    try {
      answer = await read(pick.filePath);
    } catch (err) {
      throw new KitResolveError(pick.filePath, err instanceof Error ? err.message : 'READ_FAILED');
    }
    if (!answer?.success || !answer.data) {
      // A vault that moved, a file deleted from the gallery: the kit is stale
      // and the human is the one who fixes it.
      throw new KitResolveError(pick.filePath, answer?.error ?? 'REFERENCE_UNREADABLE');
    }
    let shrunk: string | null;
    try {
      shrunk = shrinkForReference(await decode(answer.data));
    } catch (err) {
      throw new KitResolveError(pick.filePath, err instanceof Error ? err.message : 'DECODE_FAILED');
    }
    if (!shrunk) throw new KitResolveError(pick.filePath, 'REFERENCE_TOO_LARGE');
    out.push({ data: base64Of(shrunk), mimeType: mimeOf(shrunk), filePath: pick.filePath });
  }
  return out;
}
