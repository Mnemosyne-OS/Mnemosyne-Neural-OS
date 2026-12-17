// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelProviderMap.ts — UI model id → provider/model tables, out of
 * modelHandlers. Pure data + one resolver: both the saveConfig provider
 * resolution and the encrypted-key persistence loop read the same table, and
 * neither needs the IPC layer around it.
 */

/**
 * UI model id → cloud provider. Lifted to module scope so both the saveConfig
 * provider resolution and the encrypted-key persistence loop share one table.
 */
export const UI_TO_PROVIDER: Record<string, string> = {
  'mnemo-cloud':       'mnemo',
  'mnemo-cloud-deep':  'mnemo',
  'vertex-llm':        'vertex',
  'vertex-pro':        'vertex',
  'gemini':            'gemini',
  'gemini-2.5-pro':    'gemini',
  'gemini-2.5-flash':  'gemini',
  'gpt4o':             'openai',
  'gpt-4o':            'openai',
  'gpt-4o-mini':       'openai',
  'claude':            'anthropic',
  'claude-3-5-sonnet': 'anthropic',
  'claude-3-haiku':    'anthropic',
  'groq':              'groq',
  'llama-3.3-70b':     'groq',
  'mistral-large':     'mistral',
  'mistral':           'mistral',
  'grok-2':            'grok',
  'grok':              'grok',
  'minimax-m2-her':    'minimax',
  'minimax-m2':        'minimax',
  'deepseek':          'deepseek',
  'qwen':              'qwen',
  'openrouter':        'openrouter',
  // Not a company: the operator's own OpenAI-compatible server. The catalogue id
  // and the provider key are the same word because there is nothing to translate.
  'selfhosted':        'selfhosted',
};

/**
 * Vertex UI ids → the concrete Gemini model written to cloud.model. The UI id
 * ("vertex-pro") selects the tier; CloudRouter reads cloud.model, so it must be
 * a real "gemini-*" id — otherwise resolveGeminiModel falls back to flash.
 */
export const VERTEX_UI_TO_MODEL: Record<string, string> = {
  // Gemini 2.5 Flash/Flash-Lite/Pro leave GA on the Gemini Enterprise Agent
  // Platform 2026-10-20 (Extended Lifecycle Access after that, price hike
  // 2027-01-28) — migrated to their recommended GA replacements.
  'vertex-pro':   'gemini-3.6-flash',
  'vertex-flash': 'gemini-3.5-flash',
  'vertex-llm':   'gemini-3.5-flash', // legacy "Vertex AI (Gemini)" = Flash
};

/**
 * A provider's canonical catalogue id — the one to activate when a surface
 * picks the PROVIDER rather than a model.
 *
 * ⚠️ DERIVED from the table above, never a second list. The chat pill's own
 * docblock names the cost of the alternative: four hand-written model lists
 * rotting out of step with each other, one of them still offering a model
 * decommissioned in August 2026. The first id declared for a provider is its
 * canonical one, which is what `resolveCloudModel` turns into a real API name.
 *
 * ⛔ It does NOT pick a tier. A surface that lets someone choose between a
 * provider's models has to offer them by name; this answers the narrower
 * question « switch to this provider », and the tier stays where the human set
 * it (Settings, or the chat's own pill).
 *
 * @returns null for a provider this table does not know — never a guess: a
 *          fabricated id would be handed to `body.model` and 404 there.
 */
export function providerDefaultUiId(provider: string): string | null {
  for (const [uiId, prov] of Object.entries(UI_TO_PROVIDER)) {
    if (prov === provider) return uiId;
  }
  return null;
}

/**
 * The catalogue id to activate when a surface switches to a PROVIDER and the
 * model must stay the one the human set in Settings.
 *
 * 🚨 `providerDefaultUiId` alone loses that choice. Settings remembers a model
 * per catalogue id (`cloudModelOverrides`), and `applyModelConfig` reads the
 * override under the id it is handed — so activating the canonical `gemini`
 * when the choice lives under `gemini-2.5-pro` ran the placeholder's default
 * model instead of the one in Settings. Measured on a real config (verifier pass
 * 2026-09-30): Settings said gemini-3.6-flash, the panel's switch ran 3.5-flash.
 *
 * So, in this order:
 *  1. the catalogue id this provider was LAST activated with (`lastUiIds`,
 *     written by `applyModelConfig`) — the only memory of Vertex's tier, or of a
 *     catalogue model picked without typing one. Ignored unless it is a known id
 *     of THIS provider: a hand-edited file must not route to another company;
 *  2. the first id of this provider that carries a non-empty override, in table
 *     order (configs written before `lastUiIds` existed);
 *  3. the canonical id.
 */
export function providerSwitchUiId(provider: string, overrides: unknown, lastUiIds?: unknown): string | null {
  if (lastUiIds && typeof lastUiIds === 'object') {
    const last = (lastUiIds as Record<string, unknown>)[provider];
    if (typeof last === 'string' && UI_TO_PROVIDER[last] === provider) return last;
  }
  if (overrides && typeof overrides === 'object') {
    const o = overrides as Record<string, unknown>;
    for (const [uiId, prov] of Object.entries(UI_TO_PROVIDER)) {
      if (prov !== provider) continue;
      const v = o[uiId];
      if (typeof v === 'string' && v.trim()) return uiId;
    }
  }
  return providerDefaultUiId(provider);
}

/** Resolves a UI model id to a cloud provider, tolerating partial/custom ids. */
export function providerForModel(model: string, fallback?: string): string {
  return UI_TO_PROVIDER[model]
    ?? Object.entries(UI_TO_PROVIDER).find(([k]) => model.includes(k))?.[1]
    ?? fallback
    ?? 'gemini';
}
