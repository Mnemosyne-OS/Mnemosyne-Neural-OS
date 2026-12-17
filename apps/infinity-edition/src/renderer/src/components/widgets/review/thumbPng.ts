// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * thumbPng — a generated picture that came back as WebP, redrawn as a PNG
 * (doc 244 §9).
 *
 * Image services sometimes answer WebP under a `.png` name, and YouTube
 * refuses WebP thumbnails (it takes JPG, PNG, GIF, BMP): the thumbnail Tony
 * copied could not be sent (2026-11-17). Main cannot decode WebP (its
 * `nativeImage` reads PNG and JPEG only), so the window redraws it on a
 * canvas and hands main the PNG bytes.
 *
 * @module widgets/review/thumbPng
 */

/** Whether the bytes say WebP: `RIFF` then `WEBP` at offset 8. */
export function isWebp(bytes: Uint8Array): boolean {
  const at = (i: number, s: string) => [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  return bytes.length >= 12 && at(0, 'RIFF') && at(8, 'WEBP');
}

function bytesOf(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The PNG of a staged picture when it is WebP, or null when it already is a
 * picture YouTube takes (nothing to do). Throws when it cannot be read or
 * drawn: the caller says it, never sets a thumbnail YouTube would refuse.
 */
export async function pngIfWebp(path: string): Promise<Uint8Array | null> {
  const res = await window.mnemo.stickers.imageData(path);
  if (!res.success || !res.data) throw new Error(res.error ?? 'UNREADABLE');
  const bytes = bytesOf(res.data);
  if (!isWebp(bytes)) return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/webp' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('NO_CANVAS');
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('PNG_FAILED');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
