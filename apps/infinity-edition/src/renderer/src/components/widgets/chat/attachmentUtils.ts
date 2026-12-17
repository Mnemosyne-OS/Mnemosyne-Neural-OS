// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Helpers for chat attachments (images + video for vision, documents for inline analysis).
 */
import type { ChatAttachment } from './chatTypes';

/** Image extensions accepted from the OS file dialog. */
export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

/** Video extensions accepted (inline video — Gemini/Vertex only). */
export const VIDEO_EXTS = ['mp4', 'webm', 'mov', 'm4v'];

/** Document extensions accepted from the OS file dialog (mirrors documentExtract). */
export const DOC_EXTS = [
  'pdf', 'docx', 'md', 'mdx', 'markdown', 'txt', 'text', 'rst', 'tex',
  'csv', 'tsv', 'json', 'jsonl', 'yaml', 'yml', 'log', 'html', 'htm', 'xml',
];

/** Per-image base64 size guard (~8 MB of base64 ≈ 6 MB binary). */
const MAX_IMAGE_B64 = 8 * 1024 * 1024;
/** Per-video base64 guard (~20 MB base64 ≈ 15 MB binary — Gemini inline cap). */
const MAX_VIDEO_B64 = 20 * 1024 * 1024;

/** Read a File (paste/pick) into an image OR video attachment (raw base64, no data: prefix). */
export function readFileAsMediaAttachment(file: File): Promise<ChatAttachment> {
  const isVideo = file.type.startsWith('video/');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      const dataBase64 = comma >= 0 ? result.slice(comma + 1) : result;
      const cap = isVideo ? MAX_VIDEO_B64 : MAX_IMAGE_B64;
      if (dataBase64.length > cap) {
        reject(new Error(isVideo ? 'Video too large (max ~15 MB)' : 'Image too large (max ~6 MB)'));
        return;
      }
      resolve({
        kind: isVideo ? 'video' : 'image',
        name: file.name || (isVideo ? 'video' : 'pasted-image'),
        mimeType: file.type || (isVideo ? 'video/mp4' : 'image/png'),
        dataBase64,
      });
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Turn a PASTED/DROPPED data URL into a media attachment, or null when the
 * text is not one. An image copied or dragged inside the app (gallery thumbs,
 * the viewer) travels as its `data:image/...;base64,` src — without this, the
 * paste dumped kilobytes of raw base64 into the input and the model never saw
 * the pixels (field 2026-08-24). Same size caps as the file path.
 */
export function dataUrlToMediaAttachment(text: string, name = 'pasted-image'): ChatAttachment | null {
  const m = /^data:((image|video)\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(text.trim());
  const mimeType = m?.[1];
  const kind = m?.[2];
  const raw = m?.[3];
  if (!mimeType || !kind || !raw) return null;
  const dataBase64 = raw.replace(/\s+/g, '');
  if (dataBase64.length === 0) return null;
  if (dataBase64.length > (kind === 'video' ? MAX_VIDEO_B64 : MAX_IMAGE_B64)) return null;
  return {
    kind: kind === 'video' ? 'video' : 'image',
    name,
    mimeType,
    dataBase64,
  };
}

/** Compose the "[ATTACHED DOCUMENT]" block injected into the prompt for the model. */
export function buildDocumentBlock(attachments: ChatAttachment[]): string {
  const docs = attachments.filter(a => a.kind === 'document' && a.text);
  if (docs.length === 0) return '';
  const blocks = docs.map(d => {
    const trunc = d.truncated ? '\n[…document truncated…]' : '';
    return `--- DOCUMENT: ${d.name} ---\n${d.text}${trunc}\n--- END OF ${d.name} ---`;
  });
  return `\n\n[ATTACHED DOCUMENTS — the user attached the following for analysis]\n${blocks.join('\n\n')}`;
}

/**
 * Map attachments to the infer media payload (inlineData parts). Includes images
 * always when `canImage`, and videos when `canVideo` (Gemini/Vertex). Documents
 * are excluded — they go in the prompt text via buildDocumentBlock.
 */
export function toInferMedia(
  attachments: ChatAttachment[],
  caps: { canImage: boolean; canVideo: boolean },
): Array<{ mimeType: string; data: string }> {
  const out: Array<{ mimeType: string; data: string }> = [];
  for (const a of attachments) {
    if (!a.dataBase64 || !a.mimeType) continue;
    if (a.kind === 'image' && caps.canImage) out.push({ mimeType: a.mimeType, data: a.dataBase64 });
    else if (a.kind === 'video' && caps.canVideo) out.push({ mimeType: a.mimeType, data: a.dataBase64 });
  }
  return out;
}
