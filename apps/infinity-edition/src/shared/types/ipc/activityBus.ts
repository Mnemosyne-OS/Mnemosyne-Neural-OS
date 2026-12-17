// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/activityBus.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/**
 * What a document is doing while the host reads it. A discriminated union rather
 * than optional numbers: "waiting" has no page count, and a 0 there would read as
 * "page 0 of 0" — an empty document rather than one that has not started.
 */
export type OcrProgressEvent =
  | { filePath: string; phase: 'queued'; ahead: number }
  | { filePath: string; phase: 'reading'; page: number; of: number };
