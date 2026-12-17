// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * screenCrop — cut the chosen rectangle out of the captured picture, in memory
 * (doc 154 lot 7). Nothing is written anywhere: a canvas, then JPEG base64.
 *
 * Its own module so the dialog's tests replace it (jsdom has no 2D canvas).
 *
 * @module screen/screenCrop
 */
import type { CropRect } from './screenLookModel';

/** Rule 9: an image that never decodes does not hold the dialog. */
const DECODE_TIMEOUT_MS = 15_000;

/** Crop a JPEG (base64) to `rect`; resolves the new JPEG base64. Rejects with a code. */
export function cropJpeg(jpegBase64: string, rect: CropRect, quality = 0.9): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ''; reject(new Error('CROP_TIMEOUT')); }, DECODE_TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = rect.width;
        canvas.height = rect.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { reject(new Error('CROP_NO_CANVAS')); return; }
        ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
        const url = canvas.toDataURL('image/jpeg', quality);
        const comma = url.indexOf(',');
        if (comma < 0) { reject(new Error('CROP_FAILED')); return; }
        resolve(url.slice(comma + 1));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    img.onerror = () => { clearTimeout(timer); reject(new Error('CROP_DECODE_FAILED')); };
    img.src = `data:image/jpeg;base64,${jpegBase64}`;
  });
}
