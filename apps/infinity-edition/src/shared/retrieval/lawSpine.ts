// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lawSpine — whether a law article is among a turn's memories (doc 134 §4.3).
 *
 * The chat shows a « check the text with the authority » line under an answer
 * that used a law article, and main adds the law rules to the prompt for the
 * same turns. Both ask the same question of the same spine name, so it lives
 * here once. The rules themselves stay in main (`main/retrieval/lawBlock.ts`):
 * the interface only needs to know that a law was there.
 *
 * No import on purpose: the renderer bundles this file.
 *
 * @module retrieval/lawSpine
 */

/** Spine MnemoLaw writes. Kept in step with `apps/mnemo-law/src/locus/library.ts` SPINE. */
export const LAW_SPINE = 'LAW_ARTICLE';

/** True when one of the injected chronicles is a law article. */
export function hasLawArticle(spineTypes: ReadonlyArray<string | undefined>): boolean {
  return spineTypes.some((s) => s === LAW_SPINE);
}
