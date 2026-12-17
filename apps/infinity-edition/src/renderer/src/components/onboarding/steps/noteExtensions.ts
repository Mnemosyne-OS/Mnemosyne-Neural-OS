// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteExtensions — which formats of a linked folder the onboarding checks
 * before the human touches anything.
 *
 * The folder scan (`dialog:scanFolderExtensions`) only answers formats DocWatch
 * reads; this list picks the NOTES among them. Code and data stay offered,
 * unchecked. Every entry must be a format DocWatch reads: `doc`, `xls`, `ppt`
 * and `rtf` sat here with no processor behind them, so the screen pre-checked
 * an ingestion that never happened (2026-10-18). noteExtensions.test.ts holds
 * this list against the core's own.
 *
 * Kept free of imports: the renderer bundles it.
 */

/** Note and document formats, checked by default when a scan finds them. */
export const NOTE_EXTENSIONS: ReadonlySet<string> = new Set([
  'md', 'txt', 'pdf', 'docx', 'xlsx', 'pptx', 'odt', 'csv',
]);

/**
 * The formats checked by default for a freshly linked folder: the notes among
 * those detected, or `md` when the scan found none (a folder that holds no note
 * yet still watches for the first one).
 */
export function defaultCheckedExtensions(detected: Record<string, number>): string[] {
  const notes = Object.keys(detected).filter(ext => NOTE_EXTENSIONS.has(ext));
  return notes.length > 0 ? notes : ['md'];
}
