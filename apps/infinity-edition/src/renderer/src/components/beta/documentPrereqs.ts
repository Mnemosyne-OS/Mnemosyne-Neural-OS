// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * documentPrereqs — what has to exist before "add documents" means anything.
 *
 * Adding a document is the step that looks like it worked and didn't. Without an
 * embedding model nothing is indexed, so the file lands, the count stays at zero,
 * and search returns nothing — with no error anywhere. Scanned PDFs have the same
 * shape of silence when no OCR engine is installed.
 *
 * So the quest names the prerequisite next to the step it blocks, instead of
 * letting a tester discover months later that their library was never read.
 *
 * The rule that governs every branch here: **an unread signal is not a missing
 * one.** If the installed-model listing failed, `installedIds` is null and we
 * claim nothing — a warning invented from a failed read is worse than silence,
 * because it sends someone to fix what may not be broken.
 *
 * @module components/beta/documentPrereqs
 */

export type DocumentPrereq =
  /** Nothing can be vectorised: documents would be added and never indexed. */
  | { kind: 'embedder-missing' }
  /** Scanned PDFs are in, but name-only, waiting for an OCR engine. */
  | { kind: 'ocr-pending'; count: number };

export interface PrereqInputs {
  /** `embeddingMode` from the model config — 'cloud' needs no local model. */
  embeddingMode: string | null;
  /** Model ids present on disk, or null when the listing could not be read. */
  installedIds: string[] | null;
  /** Every LOCAL embedding model id the catalogue knows about. */
  localEmbedIds: readonly string[];
  /** PDFs ingested name-only, awaiting OCR. Null when the count is unknown. */
  pendingOcrPdfs: number | null;
}

export function interpretPrereqs(i: PrereqInputs): DocumentPrereq[] {
  const out: DocumentPrereq[] = [];

  // A cloud embedder is a complete answer — no local weights needed. And a
  // listing we could not read says nothing about what is installed.
  if (i.embeddingMode !== 'cloud' && i.installedIds !== null) {
    const known = new Set(i.localEmbedIds);
    if (!i.installedIds.some(id => known.has(id))) out.push({ kind: 'embedder-missing' });
  }

  if (i.pendingOcrPdfs !== null && i.pendingOcrPdfs > 0) {
    out.push({ kind: 'ocr-pending', count: i.pendingOcrPdfs });
  }

  // Embedder first: it blocks every document, OCR only blocks scanned ones.
  return out;
}
