// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginTranslatorActions.ts — the translator door a cartridge reaches
 * (`translator.translate`, `translator.models`), with the model chosen per call.
 *
 * A cartridge names a model only by an id this door offered (`local:<id>`,
 * `cloud:<id>`, or `current`). The offer is recomputed at every call from what
 * the host knows (installed GGUFs, the configured cloud model, the two priced
 * Mnemosyne Cloud tiers), so a string the cartridge made up never reaches the
 * route, and never reaches billing: it is refused as MODEL_NOT_OFFERED.
 *
 * Used first by Vitrine Studio's translation room (doc 145 §10.22).
 *
 * @module hooks/pluginBridge/pluginTranslatorActions
 */
import type { ActionConfig } from './pluginBridgeTypes';
import { translate } from '../../i18n/useI18n';

/** The longest text one call translates. Refused beyond, never cut: half a post is no translation. */
export const TRANSLATE_TEXT_MAX = 50_000;

/** One model the person can translate with. `free` = runs on this machine. */
export interface TranslatorChoice {
  id: string;
  label: string;
  route: 'local' | 'cloud';
  free: boolean;
}

/**
 * Mnemosyne Cloud's two tiers, the only cloud ids offered beyond the one the
 * person configured: both are priced by the gate (cloudModelIds.ts), and the
 * deep one says its multiplier, as Settings does (same locale keys).
 */
const mnemoTiers = (): TranslatorChoice[] => [
  { id: 'cloud:mnemo-cloud', label: `Mnemosyne Cloud · ${translate('api.catalog.model.mnemoCloud.label')}`, route: 'cloud', free: false },
  { id: 'cloud:mnemo-cloud-deep', label: `Mnemosyne Cloud · ${translate('api.catalog.model.mnemoCloudDeep.label')} (×6)`, route: 'cloud', free: false },
];

interface HostModelState {
  config: { mode?: string; local?: { activeModel?: string }; cloud?: { provider?: string; model?: string } } | null | undefined;
  installed: Array<{ id: string; label?: string; task?: string }> | null | undefined;
}

/**
 * What the person can translate with: every installed local chat model (free),
 * the configured cloud model, and Mnemosyne Cloud's tiers when it is the
 * provider. `current` is what the host would use with no choice; null when
 * it cannot be known (hybrid, nothing configured).
 */
export function translatorChoices({ config, installed }: HostModelState): { current: TranslatorChoice | null; choices: TranslatorChoice[] } {
  const choices: TranslatorChoice[] = [];
  for (const m of installed ?? []) {
    // An embedding model answers no prompt.
    if (!m?.id || m.task === 'embedding') continue;
    choices.push({ id: `local:${m.id}`, label: m.label || m.id, route: 'local', free: true });
  }
  const provider = config?.cloud?.provider;
  const cloudModel = config?.cloud?.model?.trim();
  if (provider === 'mnemo') {
    choices.push(...mnemoTiers());
  } else if (provider && cloudModel) {
    choices.push({ id: `cloud:${cloudModel}`, label: cloudModel, route: 'cloud', free: false });
  }
  const mode = config?.mode;
  const activeLocal = config?.local?.activeModel;
  // Hybrid decides the route per call: no model can be named for it in advance.
  const currentId = mode === 'hybrid' ? null
    : mode === 'local'
    ? (activeLocal ? `local:${activeLocal}` : null)
    // Settings saves Mnemosyne Cloud's tier as the Gemini name it resolves to
    // (gemini-3.5-flash = the deep tier, read back the same way by ChatModelPill).
    : provider === 'mnemo' ? (cloudModel === 'gemini-3.5-flash' || cloudModel === 'mnemo-cloud-deep' ? 'cloud:mnemo-cloud-deep' : 'cloud:mnemo-cloud')
    : cloudModel ? `cloud:${cloudModel}` : null;
  const current = choices.find((c) => c.id === currentId) ?? null;
  return { current, choices };
}

/**
 * The route fields for a chosen id, or null when the id was not offered. The
 * id is matched against the offer, never parsed into the request on trust.
 */
export function routeForChoice(id: string, choices: TranslatorChoice[]): { forceMode: 'local' | 'cloud'; localModelId?: string; cloudModelId?: string } | null {
  const hit = choices.find((c) => c.id === id);
  if (!hit) return null;
  const name = hit.id.slice(hit.id.indexOf(':') + 1);
  return hit.route === 'local' ? { forceMode: 'local', localModelId: name } : { forceMode: 'cloud', cloudModelId: name };
}

/**
 * Room for the answer: a translation is about as long as its source (~4
 * characters a token, doubled for languages that spell longer), never the
 * flat 8 192 that, on a 4 096 local window, left nothing for the prompt.
 */
export const translationMaxTokens = (text: string) => Math.min(8192, Math.max(256, Math.ceil(text.length / 2)));

/**
 * The translation without a reasoning model's thoughts. A local server route
 * keeps `<think>…</think>` in its text for the chat to fold; a translation
 * is put in a site, so the thought goes, and an unfinished one goes with
 * everything after it (no answer was written past it).
 */
export function withoutThinking(text: string): string {
  const closed = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const open = closed.indexOf('<think>');
  return (open < 0 ? closed : closed.slice(0, open)).trim();
}

const LANG_NAMES: Record<string, string> = {
  en: 'English', fr: 'French', es: 'Spanish', de: 'German',
  it: 'Italian', pt: 'Portuguese', ru: 'Russian', zh: 'Chinese',
  ja: 'Japanese', ko: 'Korean', ar: 'Arabic', tr: 'Turkish',
  nl: 'Dutch', pl: 'Polish', vi: 'Vietnamese', hi: 'Hindi',
};

async function readHostModels() {
  const [config, installed] = await Promise.all([window.mnemo.model.getConfig(), window.mnemo.model.getInstalled()]);
  return translatorChoices({ config: config as HostModelState['config'], installed: installed as HostModelState['installed'] });
}

/** The translator's actions, spread into the cartridge registry (pluginCartridgeActions.ts). */
export const translatorActions: Record<string, ActionConfig> = {
  // The models a cartridge may name in `translator.translate`. Same permission
  // as the translation itself: listing names is less than running one.
  'translator.models': {
    permission: 'vault:read',
    handler: async () => readHostModels(),
  },

  // Non-streaming translation: text + language pair (+ an offered model), returns the text and who made it.
  'translator.translate': {
    permission: 'vault:read',
    handler: async ({ payload }) => {
      const text = typeof payload?.text === 'string' ? payload.text : '';
      if (!text) throw new Error('translator.translate requires non-empty text');
      if (text.length > TRANSLATE_TEXT_MAX) throw new Error(`TEXT_TOO_LONG: ${text.length} characters, at most ${TRANSLATE_TEXT_MAX}`);
      const sourceLang = typeof payload?.sourceLang === 'string' ? payload.sourceLang : 'auto';
      const targetLang = typeof payload?.targetLang === 'string' ? payload.targetLang : 'en';
      const asked = typeof payload?.model === 'string' && payload.model !== 'current' ? payload.model : null;

      const { current, choices } = await readHostModels();
      const route = asked ? routeForChoice(asked, choices) : null;
      if (asked && !route) throw new Error(`MODEL_NOT_OFFERED: ${asked.slice(0, 80)}`);

      const srcName = sourceLang === 'auto' ? 'automatically detected language' : (LANG_NAMES[sourceLang] || sourceLang);
      const tgtName = LANG_NAMES[targetLang] || targetLang;
      const systemPrompt = `You are a high-performance expert translator.
Translate the text from ${srcName} into ${tgtName}.
Rules:
1. Return ONLY the translation. No explanations, greetings, or notes.
2. Preserve all Markdown formatting, LaTeX, code blocks, URLs, and file paths.
3. Translate text content but NOT code, tags, or technical identifiers.`;

      const res = await window.mnemo.model.infer({
        prompt: text,
        systemPrompt,
        stream: false,
        temperature: 0.2,
        maxTokens: translationMaxTokens(text),
        // A sentence of her site is not a question to her memory: no vault is
        // read, embedded or spliced into what goes to the model.
        disableRAG: true,
        // A reasoning model spends its budget thinking and returns nothing (local-model-routing §5).
        thinking: 'off',
        ...(route ?? {}),
      });

      const inferRes = res as { success?: boolean; error?: string; text?: string; response?: string } | string | undefined;
      if (inferRes && typeof inferRes === 'object' && inferRes.success === false) {
        throw new Error(inferRes.error || 'Translation engine error');
      }
      const by = asked ?? current?.id ?? null;
      const raw = typeof inferRes === 'string' ? inferRes : (inferRes?.text || inferRes?.response || '');
      return { success: true, text: withoutThinking(raw), model: by };
    },
  },
};
