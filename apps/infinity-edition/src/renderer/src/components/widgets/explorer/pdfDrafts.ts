// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pdfDrafts — what is drawn on a PDF survives the reader going away without closing (doc 248 §3
 * rule 6).
 *
 * The reader unmounts without any close when its window rolls up, when the explorer shows its
 * Images tab or its far view, or when the canvas zooms out. Each time, the strokes not saved
 * would be gone with no question asked (found by the logic verifier, 2026-11-18). So the
 * reader keeps its annotations here, by file, for the session, and finds them again when it
 * comes back. They leave only when the person closes the reader through a door that asks.
 *
 * Memory of this window only: quitting the app still loses what is not saved.
 *
 * @module components/widgets/explorer/pdfDrafts
 */
import type { PdfAnnotation } from './pdfAnnotations';

export interface PdfDraft {
  annotations: readonly PdfAnnotation[];
  /** The annotations as last written into a copy. */
  savedAs: readonly PdfAnnotation[];
  /** The last annotated copy written, shared once it exists. */
  copyPath: string | null;
}

const drafts = new Map<string, PdfDraft>();
const key = (path: string): string => path.replace(/\\/g, '/').toLowerCase();

/** The draft of `path`, or an empty one. */
export function readDraft(path: string): PdfDraft {
  return drafts.get(key(path)) ?? { annotations: [], savedAs: [], copyPath: null };
}

/** Keeps the draft of `path`; an empty one is forgotten. */
export function keepDraft(path: string, draft: PdfDraft): void {
  if (!draft.annotations.length && !draft.copyPath) drafts.delete(key(path));
  else drafts.set(key(path), draft);
}

/** The person left the reader through a door that asked: nothing to find again. */
export function forgetDraft(path: string): void {
  drafts.delete(key(path));
}

/** Whether two lists hold the same annotations (a new array with the same content is no change). */
export function sameAnnotations(a: readonly PdfAnnotation[], b: readonly PdfAnnotation[]): boolean {
  return a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b));
}

/** Tests: forget every draft. */
export function __resetPdfDraftsForTests(): void {
  drafts.clear();
}
