// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * docwatchPreviewReason — the « why this spine » line of the DocWatch preview,
 * in the app's language.
 *
 * The engine (sealed core, docwatch-engine.ts `previewDocWatchTarget`) writes
 * that reason as an English phrase, one of four. Main forwards it untouched,
 * and the dialog used to print it as is, so a French screen read « default
 * engine classification » (seen 2026-10-23 on a real Obsidian vault).
 *
 * Translated here rather than in the core: the phrase is data the engine
 * already ships, and changing it would mean a core rebuild for a label.
 * 🎭 A phrase this table does not know is shown RAW, never dropped: an
 * untranslated reason is still a reason, an empty line reads as « none ».
 * The four phrases are pinned against the engine source by a test.
 *
 * @module settings/pages/docwatchPreviewReason
 */

/** A known reason as a translation key (with its params), or the engine's own text. */
export type PreviewReasonText =
  | { key: string; params?: Record<string, string> }
  | { raw: string };

/** The engine's fixed phrases, exactly as docwatch-engine.ts writes them. */
export const ENGINE_REASON_PHRASES = {
  localSpine: 'local spine.json',
  forced: 'custom spine tag',
  auto: 'default engine classification',
} as const;

/** The one phrase that carries a value: `description keyword: "<word>"`. */
const DESCRIPTION_KEYWORD = /^description keyword: "(.+)"$/;

const KEY_PREFIX = 'vaultManager.docwatchModal.reason';

/** The translation key for an engine reason, or the reason itself when unknown. */
export function previewReasonText(reason: string): PreviewReasonText {
  for (const [id, phrase] of Object.entries(ENGINE_REASON_PHRASES)) {
    if (reason === phrase) return { key: `${KEY_PREFIX}.${id}` };
  }
  const keyword = DESCRIPTION_KEYWORD.exec(reason);
  if (keyword?.[1]) return { key: `${KEY_PREFIX}.description`, params: { word: keyword[1] } };
  return { raw: reason };
}
