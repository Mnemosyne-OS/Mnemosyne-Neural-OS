// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webProRecommended — the quality levers of the Web page and the values the
 * restore button puts back.
 *
 * Kept out of WebProSection.tsx so that file exports its component and
 * nothing else — a component file that also exports values is a Fast Refresh
 * boundary ([[fast-refresh-mixed-exports]], sweep G16).
 *
 * @module settings/pages/web/webProRecommended
 */

/** The quality levers, and the values the restore button puts back. */
export const RECOMMENDED = { reformulate: true, strictRelevance: true } as const;

/** True when a quality lever sits off its recommended value. */
export function isOffRecommended(reformulate: boolean, strictRelevance: boolean): boolean {
  return reformulate !== RECOMMENDED.reformulate || strictRelevance !== RECOMMENDED.strictRelevance;
}
