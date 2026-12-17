// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * captureReviewModel.ts — the pure half of the review step (doc 87 §7).
 *
 * Which captures get a review screen before the vault picker, how bytes and
 * text convert, and what the PDF's companion notes file looks like. No
 * React, no IPC — a .ts on purpose (Fast Refresh refuses a module that
 * exports a component AND values).
 */

export interface ReviewItem { bytesBase64?: string; url?: string; suggestedName?: string; mime?: string; hint?: 'image' }

export type ReviewMode = 'images' | 'markdown' | 'pdf';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|apng|svg|tiff?)$/i;
const MARKDOWN_EXT = /\.(md|markdown|mdx|txt)$/i;

const extName = (it: ReviewItem): string => (it.suggestedName ?? it.url?.split(/[?#]/)[0] ?? '');
export const isImageReviewItem = (it: ReviewItem): boolean =>
  it.hint === 'image' || !!it.mime?.startsWith('image/') || IMAGE_EXT.test(extName(it));

/**
 * The review a batch deserves, or null (straight to the picker as before):
 * - several images → the grid (drop the uninteresting ones);
 * - one Markdown/text file WITH bytes → the editor;
 * - one PDF WITH bytes → pages + recovered highlights + notes.
 * A URL-only document has no bytes to show yet — it goes straight through.
 */
export function reviewModeFor(items: ReviewItem[], opts: { singleImage?: boolean } = {}): ReviewMode | null {
  if (items.length === 0) return null;
  // A gesture door reviews images only from two up (one pasted picture goes
  // straight to the picker). A door opened by CODE — something produced FOR
  // the person — shows even one image big first: that is the reveal.
  if (items.length >= (opts.singleImage ? 1 : 2) && items.every(isImageReviewItem)) return 'images';
  if (items.length === 1) {
    const it = items[0];
    if (!it?.bytesBase64) return null;
    const name = extName(it);
    if (it.mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
    if (it.mime === 'text/markdown' || it.mime === 'text/plain' || MARKDOWN_EXT.test(name)) return 'markdown';
  }
  return null;
}

/**
 * How big one cell of the images review is, from how many there are. A
 * 150 px thumbnail is right for forty pasted pictures and wrong for the one
 * image an agent just made (field 2026-09-23 22:50, « trop petit, utilise
 * l'espace de l'écran »): the fewer the images, the more of the screen each
 * one gets. `minPx` feeds `minmax(minPx, 1fr)`; `height` is the cell's
 * picture box; `panelMax` is the modal's width ceiling.
 */
export function reviewCellSize(count: number): { minPx: number; height: string; panelMax: string } {
  if (count <= 1) return { minPx: 480, height: 'min(70vh, 1000px)', panelMax: '1400px' };
  if (count <= 2) return { minPx: 420, height: 'min(52vh, 700px)', panelMax: '1400px' };
  if (count <= 4) return { minPx: 320, height: '36vh', panelMax: '1400px' };
  if (count <= 8) return { minPx: 220, height: '200px', panelMax: '1100px' };
  return { minPx: 150, height: '120px', panelMax: '1100px' };
}

/** base64 → UTF-8 text (a TextDecoder, never `atob` alone: accents). */
export function decodeUtf8Base64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

/** UTF-8 text → base64: the one encoder of the app (lib/utf8Base64), under the name this module's callers know. */
export { toBase64Utf8 as encodeUtf8Base64 } from '../../lib/utf8Base64';

export interface RecoveredPdfNote {
  page: number;
  kind: 'highlight' | 'underline' | 'strikeout' | 'note' | 'freetext';
  text: string;
  note: string;
}

/** `report.pdf` → `report.notes.md` — next to the PDF, same stem. */
export function notesFileName(pdfName: string): string {
  const stem = pdfName.replace(/\.pdf$/i, '').trim() || 'document';
  return `${stem}.notes.md`;
}

/**
 * The companion notes file — what the human highlighted in the PDF, and
 * what they wrote on the review screen. Provenance in the front matter.
 * null when there is NOTHING to say: no marks recovered and no remark
 * typed — an empty notes file next to every PDF would be noise in memory.
 */
export function buildPdfNotesMarkdown(input: {
  pdfName: string; notes: RecoveredPdfNote[]; remarks: string; capturedAt?: Date;
}): string | null {
  const remarks = input.remarks.trim();
  if (input.notes.length === 0 && !remarks) return null;
  const at = input.capturedAt ?? new Date();
  const lines: string[] = [
    '---',
    `document: ${input.pdfName}`,
    `captured: ${at.toISOString()}`,
    'via: Mnemosyne capture review',
    '---',
    '',
    `# Notes — ${input.pdfName}`,
    '',
  ];
  if (input.notes.length > 0) {
    lines.push('## Marks in the document', '');
    let lastPage = -1;
    for (const n of input.notes) {
      if (n.page !== lastPage) { lines.push(`### Page ${n.page}`, ''); lastPage = n.page; }
      if (n.text) lines.push(`> ${n.text}`);
      if (n.note) lines.push(n.text ? `> — ${n.note}` : `- ${n.note}`);
      lines.push('');
    }
  }
  if (remarks) lines.push('## Remarks', '', remarks, '');
  return lines.join('\n');
}
