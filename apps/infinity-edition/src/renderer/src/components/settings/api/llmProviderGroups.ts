// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settings/api/llmProviderGroups.ts — which cloud providers exist, and how they group.
 *
 * A data table, not logic: the providers the app offers, the models listed under
 * each, and whether the provider publishes a models endpoint at all. It changes
 * whenever a provider ships something, which is a different rhythm from the UI
 * that renders it — and the reason it no longer sits inside the accordion.
 *
 * @module settings/api/llmProviderGroups
 */
export interface LlmModelEntry {
  value: string; label: string; icon: string;
  /** Verbatim text — local rows and user-added custom models, rendered as-is. */
  description?: string;
  /** Locale key rendered through t() instead of `description` (CLAUDE rule 2) — every canned cloud row. */
  descriptionKey?: string;
  /** Locale key rendered through t() instead of `label`, for the few labels that are words rather than model names. */
  labelKey?: string;
}
export interface LlmProviderGroup {
  id: string; name: string; icon: string;
  /**
   * Locale key rendered through t() instead of `name`. Every other group is named
   * after a company, which is a proper noun and the same word in every language.
   * The self-hosted one is named after a RELATION ("your own server"), so it is the
   * one name that has to be translated.
   */
  nameKey?: string;
  /** Verbatim hint — provider console URLs, which are not language. */
  hint?: string;
  /** Locale key rendered through t() for hints that are sentences. */
  hintKey?: string;
  /**
   * Still the source of the group's catalogue id, its default model and the badge —
   * but rendered as rows only when `dynamic` is unset. Anyone holding an API key
   * knows which model they want, and a canned row that names one model was mostly
   * a way to be wrong about it later.
   */
  models: LlmModelEntry[];
  /**
   * The provider publishes a models endpoint, so its entries come from the provider
   * and no row is written down here. Unset for the three that cannot: Mnemosyne
   * Cloud (keyless, model chosen server-side), Vertex (no listing through the
   * inference credentials) and MiniMax (no public endpoint) — take their rows away
   * and there would be nothing left to pick.
   */
  dynamic?: boolean;
}

export const LLM_CLOUD_GROUPS: LlmProviderGroup[] = [
  {
    id: 'mnemo',
    name: 'Mnemosyne Cloud',
    icon: '∞',
    hintKey: 'api.catalog.hint.mnemo',
    models: [
      { value: 'mnemo-cloud',      label: 'Fast',     labelKey: 'api.catalog.model.mnemoCloud.label',     icon: '∞', descriptionKey: 'api.catalog.model.mnemoCloud.desc' },
      // The multiplier is on the row on purpose: the balance is what drains, and
      // finding that out from the balance is finding out too late.
      { value: 'mnemo-cloud-deep', label: 'Reasoning', labelKey: 'api.catalog.model.mnemoCloudDeep.label', icon: '◆', descriptionKey: 'api.catalog.model.mnemoCloudDeep.desc' },
    ],
  },
  {
    id: 'google',
    dynamic: true,
    name: 'Google DeepMind',
    icon: '◆',
    hint: 'aistudio.google.com',
    models: [
      { value: 'gemini-2.5-pro',   label: 'Gemini 3.6 Flash',  icon: '◆', descriptionKey: 'api.catalog.model.geminiPro.desc' },
      { value: 'gemini-2.5-flash', label: 'Gemini 3.5 Flash',  icon: '◇', descriptionKey: 'api.catalog.model.geminiFlash.desc' },
    ],
  },
  {
    id: 'google-cloud',
    name: 'Google Cloud',
    icon: '▲',
    hintKey: 'api.catalog.hint.googleCloud',
    models: [
      { value: 'vertex-pro', label: 'Vertex · Gemini 3.6 Flash', icon: '▲', descriptionKey: 'api.catalog.model.vertexPro.desc' },
      { value: 'vertex-llm', label: 'Vertex · Gemini 3.5 Flash', icon: '△', descriptionKey: 'api.catalog.model.vertexLlm.desc' },
    ],
  },
  {
    id: 'openai',
    dynamic: true,
    name: 'OpenAI',
    icon: '◈',
    hint: 'platform.openai.com',
    models: [
      { value: 'gpt4o', label: 'GPT-4o', icon: '◈', descriptionKey: 'api.catalog.model.gpt4o.desc' },
    ],
  },
  {
    id: 'anthropic',
    dynamic: true,
    name: 'Anthropic',
    icon: '◇',
    hint: 'console.anthropic.com',
    models: [
      { value: 'claude', label: 'Claude Opus 5', icon: '◇', descriptionKey: 'api.catalog.model.claude.desc' },
    ],
  },
  {
    id: 'groq',
    dynamic: true,
    name: 'Groq',
    icon: '↯',
    hintKey: 'api.catalog.hint.groq',
    models: [
      { value: 'groq', label: 'Groq / GPT-OSS 120B', icon: '↯', descriptionKey: 'api.catalog.model.groq.desc' },
    ],
  },
  {
    id: 'mistral',
    dynamic: true,
    name: 'Mistral AI',
    icon: '◉',
    hint: 'console.mistral.ai',
    models: [
      { value: 'mistral', label: 'Mistral Large', icon: '◉', descriptionKey: 'api.catalog.model.mistral.desc' },
    ],
  },
  {
    id: 'deepseek',
    dynamic: true,
    name: 'DeepSeek',
    icon: '○',
    hint: 'platform.deepseek.com',
    models: [
      { value: 'deepseek', label: 'DeepSeek V4 Flash', icon: '○', descriptionKey: 'api.catalog.model.deepseek.desc' },
    ],
  },
  {
    id: 'qwen',
    dynamic: true,
    name: 'Alibaba Model Studio',
    icon: '❖',
    hint: 'modelstudio.console.alibabacloud.com',
    models: [
      { value: 'qwen', label: 'Qwen3.8-Max', icon: '❖', descriptionKey: 'api.catalog.model.qwen.desc' },
    ],
  },
  // The group id names the company (it picks the logo); the row keeps `grok`, the
  // id the key store, the router and the chat pill already use for xAI.
  {
    id: 'xai',
    dynamic: true,
    name: 'xAI',
    icon: '✕',
    hint: 'console.x.ai',
    models: [
      { value: 'grok', label: 'Grok 4.3', icon: '✕', descriptionKey: 'api.catalog.model.grok.desc' },
    ],
  },
  // One key, many companies' models. Dynamic like the others: the list is
  // OpenRouter's own answer, several hundred slugs, searched rather than scrolled.
  {
    id: 'openrouter',
    dynamic: true,
    name: 'OpenRouter',
    icon: '⇄',
    hint: 'openrouter.ai/keys',
    models: [
      { value: 'openrouter', label: 'OpenRouter · Auto', icon: '⇄', descriptionKey: 'api.catalog.model.openrouter.desc' },
    ],
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    icon: '♥',
    hintKey: 'api.catalog.hint.minimax',
    models: [
      { value: 'minimax-m2',    label: 'MiniMax M3.1 Flash', icon: '◆', descriptionKey: 'api.catalog.model.minimaxM2.desc' },
    ],
  },
  // Their machine, their model, their network (doc 97). Last on purpose: it is the
  // one row whose whole content the user has to supply, and putting it first would
  // ask a question of everybody to serve the few who can answer it.
  {
    id: 'selfhosted',
    name: 'Self-hosted',
    nameKey: 'api.selfHosted.name',
    icon: '⌂',
    hintKey: 'api.selfHosted.hint',
    models: [
      { value: 'selfhosted', label: 'Self-hosted', labelKey: 'api.selfHosted.name', icon: '⌂', descriptionKey: 'api.selfHosted.desc' },
    ],
  },
];
