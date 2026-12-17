// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scenarioFiles — what a dropped file IS, read from its extension, and
 * whether the plan can read its text (doc 164 §6).
 *
 * - a drop TAKES pdf, documents (Word, OpenDocument, PowerPoint, RTF, EPUB)
 *   and text (Markdown, reStructuredText, LaTeX notes); the plan READS only what the chat's document extractor reads
 *   (main/lib/documentExtract: PDF, .docx, .rtf, .epub and plain text). A
 *   .doc, .odt, .pptx or .odp is placed by its name alone, like an image: an
 *   extraction that can only fail would say « could not read » about a file
 *   that is fine (`EXTRACTABLE_EXTENSIONS`, pinned to the extractor by a test);
 * - an image has no text until OCR (later lot), so the plan places it by its
 *   name only;
 * - audio and video go to the Recorder's import (doc 112), whose own list of
 *   extensions decides, so the two never disagree.
 *
 * 🎭 An extension outside every family is `null`: the file stays on screen as
 * refused, with its name, never dropped from the list in silence (the
 * « marche pas » of doc 119 §12).
 *
 * @module lib/scenarios/scenarioFiles
 */
import { isImportableName } from '../../components/widgets/recorder/importNames';
import type { DropAccept } from './scenarioModel';

/**
 * Rule 9, per file read for the plan: the lot 0 folder's slowest PDF took 2 s
 * (650 000 characters); a scanned one may go through OCR first.
 */
export const EXTRACT_TIMEOUT_MS = 60_000;

const FAMILIES: ReadonlyArray<[DropAccept, readonly string[]]> = [
  ['pdf', ['.pdf']],
  ['doc', ['.docx', '.doc', '.odt', '.rtf', '.pptx', '.odp', '.epub']],
  ['text', ['.txt', '.text', '.md', '.mdx', '.markdown', '.rst', '.tex']],
  ['image', ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.heic']],
];

/**
 * What DocWatch reads into memory among the families a drop takes. Written
 * here because the list lives in the core (`DOCWATCH_SUPPORTED_EXTENSIONS`);
 * a test reads the core's source and fails when the two disagree.
 * A drop takes more (.doc, .rtf, .epub, .odp…): those are filed, and the
 * closing card says they stay out of memory (lot 2 check: « filed » was read
 * as « in memory »).
 */
export const MEMORY_DOC_EXTENSIONS: readonly string[] = ['.pdf', '.docx', '.pptx', '.odt', '.md', '.mdx', '.txt', '.rst', '.tex'];
/** Images DocWatch reads only while image memory is on (`THEIA_IMAGE_EXTENSIONS`). */
export const MEMORY_IMAGE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff'];
/**
 * The extensions a subject folder's watcher reads (doc 164 §5.0): what memory
 * reads, images included (they enter once image memory is switched on). Never
 * audio: no reader turns a recording into text on that path yet (lot 4).
 */
export const COURSE_EXTENSIONS: readonly string[] = [...MEMORY_DOC_EXTENSIONS, ...MEMORY_IMAGE_EXTENSIONS];

/** Whether memory reads a filed file: always, only with image memory on, or never. */
export function memoryReads(nameOrPath: string): 'yes' | 'images' | 'no' {
  const lower = nameOrPath.toLowerCase();
  if (MEMORY_DOC_EXTENSIONS.some(e => lower.endsWith(e))) return 'yes';
  if (MEMORY_IMAGE_EXTENSIONS.some(e => lower.endsWith(e))) return 'images';
  return 'no';
}

/** The family of a file name or path, or null when the app has no family for it. */
export function fileFamily(nameOrPath: string): DropAccept | null {
  const lower = nameOrPath.toLowerCase();
  for (const [family, exts] of FAMILIES) if (exts.some(e => lower.endsWith(e))) return family;
  return isImportableName(lower) ? 'audio' : null;
}

/**
 * The extensions `conversation:extractDocument` turns into text. Written here
 * because the extractor lives in main and imports the file system; a test
 * reads main/lib/documentExtract.ts and fails when the two disagree.
 */
export const EXTRACTABLE_EXTENSIONS: readonly string[] = [
  '.pdf', '.docx', '.rtf', '.epub',
  '.md', '.mdx', '.markdown', '.txt', '.text', '.rst', '.tex',
];

/** True for a file whose text the plan can read. */
export function hasReadableText(nameOrPath: string): boolean {
  const lower = nameOrPath.toLowerCase();
  return EXTRACTABLE_EXTENSIONS.some(e => lower.endsWith(e));
}

/** The last segment of a path, for display. */
export function leafName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}
