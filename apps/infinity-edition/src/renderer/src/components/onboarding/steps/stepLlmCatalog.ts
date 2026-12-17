// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * stepLlmCatalog — which cloud providers the onboarding offers, which models
 * each one exposes, and how to recognise a provider from a model id.
 *
 * Read from Settings' own catalogue (LLM_CLOUD_GROUPS) since 2026-10-30: this
 * file used to be a hand-copied table of eight providers that missed Alibaba,
 * xAI and OpenRouter and still named Gemini 2.5 after its retirement. Mnemosyne
 * credits and the self-hosted server have their own tiles on the step, so they
 * are left out here.
 */
import { LLM_CLOUD_GROUPS } from '../../settings/api/llmProviderGroups';

/** Groups the « I have my API » panel does not list: they are tiles of their own. */
const OWN_TILES = new Set(['mnemo', 'selfhosted']);
const GROUPS = LLM_CLOUD_GROUPS.filter(g => !OWN_TILES.has(g.id));

export interface CloudProviderEntry {
  id: string;
  logoId: string;
  name: string;
  /** Verbatim console URL, or a locale key for a hint that is a sentence. */
  hint?: string;
  hintKey?: string;
}

/** Settings names the group « Google Cloud »; here it is said by its product name, the one people look for. */
const ONBOARDING_NAMES: Record<string, string> = { 'google-cloud': 'Vertex AI' };

export const CLOUD_PROVIDERS_LIST: CloudProviderEntry[] = GROUPS.map(g => ({
  id: g.id, logoId: g.id, name: ONBOARDING_NAMES[g.id] ?? g.name, hint: g.hint, hintKey: g.hintKey,
}));

export type CloudProviderId = string;

/** Each provider's canned models; the description is a locale key, rendered through t(). */
export const CLOUD_PROVIDER_MODELS: Record<string, Array<{ value: string; label: string; descriptionKey?: string; description?: string }>> =
  Object.fromEntries(GROUPS.map(g => [g.id, g.models.map(m => ({
    value: m.value, label: m.label, descriptionKey: m.descriptionKey, description: m.description,
  }))]));

export const getProviderFromModel = (modelVal: string): CloudProviderId => {
  for (const [provId, models] of Object.entries(CLOUD_PROVIDER_MODELS)) {
    if (models.some(m => m.value === modelVal)) return provId;
  }
  return 'google';
};
