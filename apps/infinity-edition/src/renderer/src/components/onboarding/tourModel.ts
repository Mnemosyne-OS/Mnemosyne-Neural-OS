// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tourModel — the intelligence step's starting answer on « refaire l'onboarding ».
 *
 * The saved profile holds no model: the route lives in the model config. Without
 * this read the tour opened the step on « Local » with nothing picked, so someone
 * on Mnemosyne credits or on their own API key had to download a model or type
 * the key again just to get past a screen they did not want to change.
 *
 * @module components/onboarding/tourModel
 */
import { CLOUD_PROVIDER_MODELS } from './steps/stepLlmCatalog';
import { providerForUiModel } from '../settings/api/models.catalog';

/** The model config, narrowed to what this module reads. */
interface ModelConfigShape {
  mode?: string;
  local?: { activeModel?: unknown };
  cloud?: { provider?: unknown };
  lastCloudUiIds?: Record<string, unknown>;
}

/**
 * The step's UI id for the route that runs now, or undefined when the config
 * names none (the step then opens as on a first run).
 */
export function tourLlmModel(cfg: unknown): string | undefined {
  if (!cfg || typeof cfg !== 'object') return undefined;
  const c = cfg as ModelConfigShape;
  if (c.mode === 'local') {
    return typeof c.local?.activeModel === 'string' && c.local.activeModel ? c.local.activeModel : undefined;
  }
  const provider = typeof c.cloud?.provider === 'string' ? c.cloud.provider : '';
  if (!provider) return undefined;
  // The step has one tile for the credits; its two tiers are a chat choice.
  if (provider === 'mnemo') return 'mnemo-cloud';
  if (provider === 'selfhosted') return 'selfhosted';
  // The id this provider was last activated with, when the step lists it.
  const listed = Object.values(CLOUD_PROVIDER_MODELS).flat().map(m => m.value);
  const last = c.lastCloudUiIds?.[provider];
  if (typeof last === 'string' && listed.includes(last)) return last;
  if (provider === 'vertex') return 'vertex-llm';
  // An older config: the provider's first listed model, so the step opens on its tab.
  return listed.find(id => providerForUiModel(id) === provider);
}
