// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * nodeImage — the picture an IMAGE memory stands for, for the map's node panel.
 *
 * Field report (2026-09-30): double-clicking an image on the map opened a
 * panel with its name and nothing else, because an image chronicle's text IS
 * its name (DocWatch writes `[Image] <file>`, plus any OCR'd words). The panel
 * now shows the picture above that text.
 *
 * Two sources, the cheap one first:
 *   1. the thumbnail Theia already stored for the chronicle (`theia.thumbs`,
 *      a small webp, never touches the disk);
 *   2. the file itself (`dialog.readFile`), when Theia is off or has not
 *      indexed it yet — main only reads under the home folder.
 * 🎭 Neither = `null`, and the panel SAYS the preview is unavailable: an empty
 * frame would read as a picture that failed to draw.
 */
import { THEIA_IMAGE_EXT_SET } from '../../lib/imageExtensions';
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** The prefix DocWatch gives an image chronicle's text (core ImageProcessor). */
export const IMAGE_CONTENT_PREFIX = '[Image] ';

/** Whether a node's memory is an image: by its file's extension, or by the text DocWatch wrote. */
export function isImageMemory(filePath?: string, content?: string): boolean {
  if (filePath) {
    const dot = filePath.lastIndexOf('.');
    if (dot >= 0 && THEIA_IMAGE_EXT_SET.has(filePath.slice(dot + 1).toLowerCase())) return true;
  }
  return typeof content === 'string' && content.startsWith(IMAGE_CONTENT_PREFIX);
}

/** A data URL for the node's picture (the stored thumbnail, else the file), or null. */
export async function loadNodeImage(ref: { vaultId: string; id: number }, filePath?: string): Promise<string | null> {
  try {
    const res = await withIpcTimeout(
      window.mnemo.theia.thumbs({ items: [{ workspaceId: ref.vaultId, chronicleId: ref.id }] }),
      'theia.thumbs',
    );
    const thumb = res?.success ? res.data?.thumbs[`${ref.vaultId}:${ref.id}`] : undefined;
    if (thumb) return thumb;
  } catch (err) {
    console.warn('[neural] the stored thumbnail could not be read, trying the file:', err);
  }
  if (!filePath) return null;
  try {
    const file = await withIpcTimeout(window.mnemo.dialog.readFile(filePath), 'dialog.readFile');
    if (file?.success && typeof file.content === 'string' && file.content.startsWith('data:image/')) return file.content;
    if (file && !file.success) console.warn('[neural] the image file could not be read:', file.error);
  } catch (err) {
    console.warn('[neural] the image file could not be read:', err);
  }
  return null;
}
