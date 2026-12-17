// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * keyProviderNames — the display name of a provider as `keys.enc` names it
 * (doc 155 §4, the key transfer card).
 *
 * The store keys by PROVIDER (`anthropic`, `openai`, `mnemo`), the catalog
 * labels by UI MODEL id (`claude`, `gpt4o`, `mnemo-cloud`). The card looked the
 * provider up in the catalog directly, so only the providers whose two ids
 * happen to be the same word got a name, and the rest showed raw ids
 * ("anthropic", "mnemo") — field 2026-10-14.
 *
 * ⚠️ DERIVED: provider → its canonical UI id (`providerDefaultUiId`, the same
 * table main routes with) → the catalog label. Only what has no catalog entry
 * is named here, and a test fails when a provider of that table has no name.
 * Names are product names: never translated.
 * @module settings/api/keyProviderNames
 */
import { providerDefaultUiId } from '../../../../../shared/models/modelProviderMap';
import { CLOUD_PROVIDERS } from './models.catalog';

/** Providers with no catalog label of their own. */
const EXTRA_NAMES: Record<string, string> = {
  mnemo: 'Mnemosyne Cloud',
  elevenlabs: 'ElevenLabs',
  huggingface: 'Hugging Face',
};

/** The name to show for a provider of the key store; the raw id only for one nobody declared. */
export function keyProviderName(provider: string): string {
  const direct = CLOUD_PROVIDERS[provider]?.label;
  if (direct) return direct;
  const uiId = providerDefaultUiId(provider);
  const viaCatalog = uiId ? CLOUD_PROVIDERS[uiId]?.label : undefined;
  return viaCatalog ?? EXTRA_NAMES[provider] ?? provider;
}
