// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pdfLeaveGuard — how a host asks the PDF reader before it goes away another way than the
 * reader's own ✕ (the window's ✕, another file opened in its place): the reader may hold
 * annotations not saved yet (doc 248 §3 rule 6).
 *
 * Its own module: the reader is loaded lazily, its hosts are not, and a component file that
 * also exports a helper breaks Fast Refresh.
 *
 * @module components/widgets/explorer/pdfLeaveGuard
 */
import type { MutableRefObject } from 'react';

/** Filled by the reader while it is shown: `proceed` runs now, after the question, or never. */
export type PdfLeaveGuard = MutableRefObject<((proceed: () => void) => void) | null>;

/** A host's way out, asked of the reader first when one is shown. */
export function guardedLeave(guard: PdfLeaveGuard, proceed: () => void): void {
  if (guard.current) guard.current(proceed);
  else proceed();
}
