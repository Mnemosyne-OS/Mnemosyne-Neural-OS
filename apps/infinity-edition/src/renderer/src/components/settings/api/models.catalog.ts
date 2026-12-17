// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * models.catalog.ts — Mnemosyne OS AI model registry
 *
 * This is the SINGLE place to add, remove, or update models.
 * Organized into three sections:
 *   1. Embedding models (local + cloud)
 *   2. LLM — local options (Ollama-compatible)
 *   3. LLM — cloud options
 *   4. Cloud API key provider metadata
 *
 * To add a new model:
 *   - Embedding: add an entry to EMBED_CATALOG
 *   - LLM local:  add an entry to LLM_LOCAL_OPTIONS
 *   - LLM cloud:  add a group in llmProviderGroups.ts and an entry in
 *                 CLOUD_PROVIDERS below (plus UI_MODEL_PROVIDER if it should
 *                 also offer a model picker and a per-provider rate)
 */

import type { SelectOption } from '../../ui/CustomSelect';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface EmbedModel {
  id: string;
  label: string;
  dims: number;
  local: boolean;
  size?: string;
  tags: string[];
  /** The Hugging Face repository the weights come from (main's MODEL_REGISTRY `hfRepo`), for a local model. */
  hfRepo?: string;
}

export interface CloudProviderMeta {
  label: string;
  prefix: string;
  isJson?: boolean;
}

// ── Embedding catalogue ───────────────────────────────────────────────────────
// Native dimension for Mnemosyne OS is 768D.
// Models at other dimensions require full re-indexing if changed after setup.

export const NATIVE_DIM = 768;

// The local sizes are the file the app downloads (`model_quantized.onnx`), the
// same bytes as MODEL_REGISTRY in main; models.catalog.test.ts holds them equal.
export const EMBED_CATALOG: EmbedModel[] = [
  // ── 384D — lightweight / fast ─────────────────────────────────────────────
  { id: 'all-minilm-l6-v2',      label: 'all-MiniLM-L6-v2',           dims: 384,  local: true,  size: '23 MB',  tags: ['ultra-light', 'fast', 'english-only'], hfRepo: 'Xenova/all-MiniLM-L6-v2' },
  { id: 'paraphrase-minilm-l12', label: 'paraphrase-multilingual-MiniLM-L12-v2', dims: 384, local: true, size: '118 MB', tags: ['multilingual'], hfRepo: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2' },

  // ── 512D ──────────────────────────────────────────────────────────────────
  { id: 'jina-embed-v2-small',   label: 'jina-embeddings-v2-small-en', dims: 512,  local: true,  size: '33 MB',  tags: ['Jina AI', '8k ctx', 'english-only'], hfRepo: 'Xenova/jina-embeddings-v2-small-en' },

  // ── 768D — native Mnemosyne OS ────────────────────────────────────────────
  // No static '★ Recommended' here: the star is a per-language OPINION applied
  // by embedCatalogForLang(), not a fact of the model.
  // v1.5 is trained on English (Nomic's multilingual embedder is v2): never 'multilingual'.
  { id: 'nomic-embed-v1.5',      label: 'nomic-embed-text v1.5',       dims: 768,  local: true,  size: '137 MB', tags: ['english-only'], hfRepo: 'nomic-ai/nomic-embed-text-v1.5' },
  { id: 'multilingual-e5-base',  label: 'multilingual-e5-base',        dims: 768,  local: true,  size: '279 MB', tags: ['Microsoft', 'multilingual'], hfRepo: 'Xenova/multilingual-e5-base' },
  { id: 'bge-base-en',           label: 'bge-base-en-v1.5',            dims: 768,  local: true,  size: '110 MB', tags: ['BAAI', 'english-only'], hfRepo: 'Xenova/bge-base-en-v1.5' },
  { id: 'jina-cloud',            label: 'Jina AI (cloud)',              dims: 768,  local: false,               tags: ['cloud', 'API key'] },
  { id: 'vertex-embed',          label: 'Vertex gecko',                 dims: 768,  local: false,               tags: ['Google Cloud', 'cloud'] },

  // ── 1024D — high precision ────────────────────────────────────────────────
  { id: 'bge-large-en',          label: 'bge-large-en-v1.5',           dims: 1024, local: true,  size: '337 MB', tags: ['high precision', 'BAAI', 'english-only'], hfRepo: 'Xenova/bge-large-en-v1.5' },
  { id: 'gte-large',             label: 'gte-large',                    dims: 1024, local: true,  size: '337 MB', tags: ['Alibaba DAMO', 'english-only'], hfRepo: 'Xenova/gte-large' },

  // ── 1536D — OpenAI ───────────────────────────────────────────────────────
  { id: 'openai-embed',          label: 'OpenAI text-embedding-3',      dims: 1536, local: false,               tags: ['cloud', 'OpenAI', 'API key'] },
];

export const ALL_DIMS = [...new Set(EMBED_CATALOG.map(m => m.dims))].sort((a, b) => a - b);

/**
 * The 768D local model a given shell language should reach for first: nomic for
 * English, multilingual-e5 for everything else — an English-centric embedder
 * makes the OS SPEAK the user's language while REMEMBERING poorly in it, the
 * one failure a memory OS cannot afford (retrieval quality is the product).
 */
export function recommendedEmbedId(lang: string): string {
  return lang === 'en' ? 'nomic-embed-v1.5' : 'multilingual-e5-base';
}

/**
 * EMBED_CATALOG as the active shell language should see it: the recommended
 * model carries the '★ Recommended' tag and sorts FIRST within its dims/local
 * group, everything else keeps catalog order. Both the Settings picker and the
 * onboarding step render through this, so the starred model and the
 * auto-selected default can never disagree again.
 */
export function embedCatalogForLang(lang: string): EmbedModel[] {
  const rec = recommendedEmbedId(lang);
  const out = EMBED_CATALOG.map(m => ({
    ...m,
    tags: m.id === rec
      ? ['★ Recommended', ...m.tags.filter(tg => tg !== '★ Recommended')]
      : m.tags.filter(tg => tg !== '★ Recommended'),
  }));
  const i = out.findIndex(m => m.id === rec);
  if (i > 0) {
    const [starred] = out.splice(i, 1) as [EmbedModel];
    const first = out.findIndex(m => m.dims === starred.dims && m.local === starred.local);
    out.splice(first === -1 ? out.length : first, 0, starred);
  }
  return out;
}

// ── LLM — local options (GGUF, run in-process by node-llama-cpp) ──────────────
//
// NOT Ollama: the title used to say "Ollama-compatible", which was never true —
// these are ids of the main-side MODEL_REGISTRY, downloaded and run by
// node-llama-cpp. There is no Ollama chat path in the app.
//
// This list is the DISPLAY side of MODEL_REGISTRY, duplicated because the renderer
// cannot import main-process code. modelCatalogDrift.test.ts fails if an id here
// no longer exists over there, or if the sizes stop matching.
//
// Order is the order shown. Newest and best-per-tier first; superseded models keep
// working (people have them on disk) but sit at the bottom, tagged, so a new user
// never lands on a 2024 model by default.

/**
 * A local chat row, with the three facts the size filter reads as NUMBERS.
 *
 * They used to live only inside `description` prose ("4.7 GB · RAM min 6 GB"),
 * and one row (DeepSeek-R1) never said its RAM at all — a filter that parses
 * prose hides a model because a sentence was worded differently.
 * `modelCatalogDrift.test.ts` holds each number to the registry entry it mirrors.
 */
export interface LocalLlmOption extends SelectOption {
  /** The tier glyph (○ ◐ ●). Required here: the list renders it on every row. */
  icon: string;
  /** Download weight in GB (10⁹ bytes), as `sizeBytes / 1e9` in MODEL_REGISTRY. */
  sizeGb: number;
  /** The registry's `minRamGb`. */
  minRamGb: number;
  /** Tagged `legacy` in the registry: superseded, kept so existing installs work. */
  legacy?: true;
  /** The registry's `serverOnly`: offered only where llama-server is the engine (runnableLocalRows). */
  serverOnly?: true;
  /**
   * The orb speaks to it with the compact spoken prompt (spokenRequest.ts): the
   * day block only for a question about the day, the short commands block.
   * Measured on LFM3 1.7B, 8 real spoken turns: the agenda brought up unasked
   * 4/8 → 0/8, its own name echoed 1/8 → 0/8, median answer 2.1 s → 1.1 s.
   */
  compactVoice?: true;
  /**
   * The typed chat gives it the compact prompt (`compactChatModel`): the names
   * line before the question and the short [COMMANDS] block. A `compactVoice`
   * model gets it too; this flag is for a model whose ORB prompt stays full.
   * Field 2026-11-06, LFM2.5 8B: the full block's « Irina, … » examples made it
   * open three answers out of three with « Irina, », its thought saying it must
   * answer "using the short command « Irina, … »".
   */
  compactChat?: true;
}

/**
 * The local rows this machine can run. A `serverOnly` row (Carbon-X) is left out
 * wherever llama-server would not be the engine (useLocalServerRuns), or while
 * that is not known yet: a model this build cannot run is never offered, the
 * rule `main/models/blockedModels.ts` states (doc 76 §11.7). A row in `keep`
 * stays, so a model already chosen, downloaded or failing is still on screen.
 */
export function runnableLocalRows<R extends { value: unknown; serverOnly?: true }>(
  rows: readonly R[],
  serverRuns: boolean | undefined,
  keep: ReadonlySet<string>,
): R[] {
  return rows.filter(r => !r.serverOnly || serverRuns === true || keep.has(String(r.value)));
}

export const LLM_LOCAL_OPTIONS: LocalLlmOption[] = [
  // ── Ultra-lightweight (< 1.5 GB) — ideal as fallback ──────────────────────
  { value: 'lfm3-1.7b-q4',      label: 'LFM3 1.7B (Q4)',       icon: '○', sizeGb: 1.10, minRamGb: 3, description: '1.1 GB · RAM min 3 GB · 262k context · reasoning · Liquid AI ★', compactVoice: true },
  { value: 'lfm3-omni-2b-q4',   label: 'LFM3 Omni 2B (Q4)',    icon: '○', sizeGb: 1.10, minRamGb: 3, description: '1.1 GB · RAM min 3 GB · 128k context · fast · Liquid AI' },
  { value: 'qwen35-2b-q4',      label: 'Qwen3.5 2B (Q4)',      icon: '○', sizeGb: 1.28, minRamGb: 4, description: '1.3 GB · RAM min 4 GB · 262k context ★' },
  { value: 'wepocketmodel-2b-q4', label: 'WePocketModel 2B (Q4)', icon: '○', sizeGb: 1.27, minRamGb: 4, description: '1.3 GB · RAM min 4 GB · 262k context · fast · Tencent' },
  { value: 'qwen35-0.8b-q4',    label: 'Qwen3.5 0.8B (Q4)',    icon: '○', sizeGb: 0.53, minRamGb: 2, description: '0.5 GB · RAM min 2 GB · smallest that still fits memory' },
  { value: 'lfm25-1.2b-instruct-q4', label: 'LFM2.5 1.2B Instruct (Q4)', icon: '○', sizeGb: 0.73, minRamGb: 2, description: '0.7 GB · RAM min 2 GB · 128k context · Liquid AI' },
  { value: 'lfm25-2.6b-q4',     label: 'LFM2.5 2.6B (Q4)',     icon: '○', sizeGb: 1.67, minRamGb: 4, description: '1.7 GB · RAM min 4 GB · 131k context · Liquid AI' },
  // ── Light (2–3 GB) — the tier most people actually run ────────────────────
  { value: 'qwen3-4b-instruct-2507-q4', label: 'Qwen3 4B Instruct (Q4)', icon: '◐', sizeGb: 2.50, minRamGb: 5, description: '2.5 GB · RAM min 5 GB · 262k context · no thinking pass ★' },
  { value: 'qwen35-4b-q4',      label: 'Qwen3.5 4B (Q4)',      icon: '◐', sizeGb: 2.74, minRamGb: 6, description: '2.7 GB · RAM min 6 GB · 262k context · reasoning' },
  { value: 'gemma4-e2b-q4',     label: 'Gemma 4 E2B (Q4)',     icon: '◐', sizeGb: 3.11, minRamGb: 6, description: '3.1 GB · RAM min 6 GB · 131k context · Google' },
  { value: 'gemma3-4b-q4',      label: 'Gemma 3 4B (Q4)',      icon: '◐', sizeGb: 2.49, minRamGb: 5, description: '2.5 GB · RAM min 5 GB · 131k context · Google' },
  { value: 'ministral3-3b-q4',  label: 'Ministral 3 3B (Q4)',  icon: '◐', sizeGb: 2.15, minRamGb: 5, description: '2.1 GB · RAM min 5 GB · 262k context · no thinking pass · Mistral AI' },
  // ── Standard (5–7 GB) ─────────────────────────────────────────────────────
  { value: 'qwen35-9b-q4',      label: 'Qwen3.5 9B (Q4)',      icon: '●', sizeGb: 5.68, minRamGb: 12, description: '5.7 GB · RAM min 12 GB · 262k context · reasoning ★' },
  { value: 'gemma4-e4b-q4',     label: 'Gemma 4 E4B (Q4)',     icon: '●', sizeGb: 4.98, minRamGb: 10, description: '5.0 GB · RAM min 10 GB · 131k context · Google' },
  { value: 'ministral3-8b-q4',  label: 'Ministral 3 8B (Q4)',  icon: '●', sizeGb: 5.20, minRamGb: 10, description: '5.2 GB · RAM min 10 GB · 262k context · no thinking pass · Mistral AI' },
  { value: 'gemma4-12b-q4',     label: 'Gemma 4 12B (Q4)',     icon: '●', sizeGb: 7.12, minRamGb: 12, description: '7.1 GB · RAM min 12 GB · 262k context · Google' },
  { value: 'lfm25-8b-a1b-q4',   label: 'LFM2.5 8B-A1B (Q4)',   icon: '●', sizeGb: 5.16, minRamGb: 10, description: '5.2 GB · RAM min 10 GB · 128k context · MoE (1B active) · reasoning · Liquid AI', compactChat: true },
  // ── Large (12–17 GB) — 16 GB of RAM and up ───────────────────────────────
  { value: 'gpt-oss-20b-q4',    label: 'gpt-oss 20B (Q4)',     icon: '●', sizeGb: 11.62, minRamGb: 16, description: '11.6 GB · RAM min 16 GB · 131k context · MoE (3.6B active) · reasoning · OpenAI' },
  { value: 'qwen3-30b-a3b-2507-q3', label: 'Qwen3 30B-A3B 2507 (Q3)', icon: '●', sizeGb: 13.83, minRamGb: 24, description: '13.8 GB · RAM min 24 GB · 262k context · MoE (3B active) · no thinking pass · Qwen' },
  { value: 'gemma4-26b-a4b-qat-q4', label: 'Gemma 4 26B-A4B QAT (Q4)', icon: '●', sizeGb: 14.25, minRamGb: 24, description: '14.2 GB · RAM min 24 GB · 262k context · MoE (4B active) · reasoning · Google' },
  { value: 'lfm25-24b-a2b-q4',  label: 'LFM2.5 24B-A2B (Q4)',  icon: '●', sizeGb: 14.53, minRamGb: 24, description: '14.5 GB · RAM min 24 GB · 131k context · MoE (2B active) · reasoning · Liquid AI' },
  { value: 'qwen38-27b-q4',     label: 'Qwen3.8 27B (Q4)',     icon: '●', sizeGb: 16.46, minRamGb: 24, description: '16.5 GB · RAM min 24 GB · 262k context · reasoning · strongest under 32 GB' },
  // ── Very large (20 GB and up) — 32 GB of RAM ─────────────────────────────
  { value: 'qwen36-35b-a3b-q4', label: 'Qwen3.6 35B-A3B (Q4)', icon: '●', sizeGb: 22.13, minRamGb: 32, description: '22.1 GB · RAM min 32 GB · 262k context · MoE (3B active) · reasoning · code · Qwen' },
  // ── Code ──────────────────────────────────────────────────────────────────
  { value: 'qwen25-coder-7b-q4', label: 'Qwen2.5 Coder 7B (Q4)', icon: '●', sizeGb: 4.68, minRamGb: 8, description: '4.7 GB · RAM min 8 GB · code' },
  { value: 'qwen25-coder-3b-q4', label: 'Qwen2.5 Coder 3B (Q4)', icon: '◐', sizeGb: 1.93, minRamGb: 4, description: '1.9 GB · RAM min 4 GB · code' },
  // ── One domain ────────────────────────────────────────────────────────────
  { value: 'carbon-x-14b-q4',   label: 'Carbon-X 14B DNA (Q4)', icon: '●', sizeGb: 9.64, minRamGb: 16, serverOnly: true, description: '9.6 GB · RAM min 16 GB · 41k context · DNA + English · research · Windows + NVIDIA only · Hugging Face' },
  // ── Superseded — kept so existing installs keep working ───────────────────
  { value: 'qwen2-3b-q4',       label: 'Qwen 2.5 3B (Q4)',     icon: '○', sizeGb: 2.05, minRamGb: 3, legacy: true, description: '2.0 GB · RAM min 3 GB · 2024' },
  { value: 'qwen2-1.5b-q4',     label: 'Qwen 2.5 1.5B (Q4)',   icon: '○', sizeGb: 1.05, minRamGb: 2, legacy: true, description: '1.0 GB · RAM min 2 GB · 2024' },
  { value: 'smollm2-1.7b-q4',   label: 'SmolLM2 1.7B (Q4)',    icon: '○', sizeGb: 1.05, minRamGb: 2, legacy: true, description: '1.0 GB · RAM min 2 GB · 2024' },
  { value: 'phi3-mini-q4',      label: 'Phi-3 Mini (Q4)',      icon: '◐', sizeGb: 2.18, minRamGb: 4, legacy: true, description: '2.2 GB · RAM min 4 GB · 2024 · only 4k context' },
  { value: 'llama3-8b-q4',      label: 'Llama 3 8B (Q4)',      icon: '●', sizeGb: 4.66, minRamGb: 6, legacy: true, description: '4.7 GB · RAM min 6 GB · 2024 · only 8k context' },
  { value: 'mistral-7b-q4',     label: 'Mistral 7B (Q4)',      icon: '●', sizeGb: 4.37, minRamGb: 6, legacy: true, description: '4.4 GB · RAM min 6 GB · 2023' },
  { value: 'deepseek-r1-7b-q4', label: 'DeepSeek-R1 7B (Q4)',  icon: '●', sizeGb: 4.68, minRamGb: 6, legacy: true, description: '4.7 GB · reasoning · 2025' },
  { value: 'qwen2-7b-q4',       label: 'Qwen 2.5 7B (Q4)',     icon: '●', sizeGb: 4.68, minRamGb: 6, legacy: true, description: '4.7 GB · RAM min 6 GB · 2024' },
];

/**
 * Weights on disk in GiB — the unit `os.freemem()` is read in. Comparing decimal
 * GB of weights to binary GiB of free memory warned ~7 % early (cold
 * verification T7). `undefined` for a size that was not declared.
 */
export function weightsGibFromBytes(sizeBytes: number | undefined): number | undefined {
  return typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes / 1024 ** 3 : undefined;
}

/**
 * The state a download starts in, everywhere (Settings, both onboarding steps).
 *
 * 🎭 `progress: null`, never 0: no size has been reported yet, and a bar
 * parked at 0 % reads as « started and stuck » for the seconds before the
 * first progress event (doc 91 §7). Three call sites seeded 0 by hand; one of
 * them was fixed and the two onboarding ones were not (cold verification T6).
 */
export function startingDownload(): DownloadState {
  return { status: 'downloading', progress: null, speed: '', eta: '' };
}

/**
 * What a row becomes once `model:download` answers. The IPC never rejects: it
 * returns `{ success: false, error }`, and a refusal raised before the hub (a
 * server-only model on a machine that cannot run it, doc 76 §11.7) sends no
 * progress event, so the answer is the only place that failure is said.
 *
 * Only a row still downloading is settled: a cancel already reset it, and a
 * failure the hub reported keeps the reason it gave. `onSuccess: 'keep'` is for
 * a screen whose progress listener marks the row ready itself.
 */
export function settleDownload(
  row: DownloadState | undefined,
  res: { success?: boolean; error?: string } | undefined,
  onSuccess: 'ready' | 'keep',
): DownloadState | undefined {
  if (row?.status !== 'downloading') return row;
  if (res?.success === false) {
    return { status: 'error', progress: null, speed: '', eta: '', ...(res.error ? { error: res.error } : {}) };
  }
  return onSuccess === 'ready' ? { status: 'ready', progress: 100, speed: '', eta: '' } : row;
}

/**
 * The weight a local model's Download button promises — `4.7 GB`, read from the
 * row's own description (modelCatalogDrift.test.ts already holds every
 * description to its registry size within 0.15 GB). `undefined` for an id with no
 * such row, e.g. a custom model added by repo: no size is better than a guessed one.
 */
export function localModelSizeLabel(id: string): string | undefined {
  const row = LLM_LOCAL_OPTIONS.find(o => o.value === id);
  const m = /^([\d.]+\s*GB)/.exec(String(row?.description ?? ''));
  return m?.[1];
}

// ── LLM — cloud options ───────────────────────────────────────────────────────
//
// There is no flat cloud list here any more. `LLM_CLOUD_OPTIONS` lived at this
// spot with ten rows of hand-written model names, and NOTHING in the app read it
// — its only reader was its own test, which asserted it stayed consistent with
// CLOUD_PROVIDERS. So the suite looked like it guarded the cloud catalogue while
// the list the accordion and the compact grid actually render
// (`LLM_CLOUD_GROUPS`, in llmProviderGroups.ts) was guarded by nothing, and ten
// duplicated model labels sat there rotting with no way to notice — which is the
// exact failure the picker rework exists to end ("Claude 3.7 Sonnet" survived
// months past that model's retirement).
//
// The guard now points at LLM_CLOUD_GROUPS. To add a provider: add a group there
// and an entry in CLOUD_PROVIDERS below, and UI_MODEL_PROVIDER if it should also
// offer a model picker and a rate.

// ── Cloud API key provider metadata ──────────────────────────────────────────
// Maps model value → API key configuration.
// isJson: true means a JSON file is required instead of a raw string key.

export const CLOUD_PROVIDERS: Record<string, CloudProviderMeta> = {
  'gemini-2.5-pro':   { label: 'Google AI Studio', prefix: 'AIzaSy' },
  'gemini-2.5-flash': { label: 'Google AI Studio', prefix: 'AIzaSy' },
  gemini:             { label: 'Google AI Studio', prefix: 'AIzaSy' },  // legacy
  gpt4o:              { label: 'OpenAI',            prefix: 'sk-' },
  claude:             { label: 'Anthropic',         prefix: 'sk-ant-' },
  groq:               { label: 'Groq',              prefix: 'gsk_' },
  mistral:            { label: 'Mistral AI',        prefix: '' },
  deepseek:           { label: 'DeepSeek',          prefix: 'sk-' },
  qwen:               { label: 'Alibaba Model Studio', prefix: 'sk-' },
  grok:               { label: 'xAI',               prefix: 'xai-' },
  openrouter:         { label: 'OpenRouter',        prefix: 'sk-or-' },
  'minimax-m2-her':   { label: 'MiniMax',            prefix: 'sk-' },
  'minimax-m2':       { label: 'MiniMax',            prefix: 'sk-' },
  'vertex-llm':       { label: 'Vertex AI',         prefix: '', isJson: true },
  'vertex-pro':       { label: 'Vertex AI',         prefix: '', isJson: true },
  'jina-cloud':       { label: 'Jina AI',           prefix: 'jina_' },
  'openai-embed':     { label: 'OpenAI (embedding)', prefix: 'sk-' },
  'vertex-embed':     { label: 'Vertex AI',         prefix: '', isJson: true },
  // Their own server. Listed so the key, WHEN there is one, is persisted and
  // masked like everyone else's; most self-hosted servers have none, so the field
  // is presented as optional and the route omits the header when it is empty.
  selfhosted:         { label: 'Self-hosted',       prefix: '' },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns true if the model requires cloud access (API key, JSON credentials, or credit gate). */
export function isCloudModel(id: string): boolean {
  return ['mnemo-cloud', 'mnemo-cloud-deep', 'jina-cloud', 'openai-embed', 'vertex-embed', 'vertex-llm', 'vertex-pro',
          'gemini', 'gemini-2.5-pro', 'gemini-2.5-flash',
          'gpt4o', 'claude', 'groq', 'mistral', 'deepseek', 'qwen', 'grok', 'openrouter',
          // Not "cloud" in the marketing sense, and yes in the only sense this
          // helper decides: it goes over the network to a server, so it is routed
          // by CloudRouter and it is not a GGUF this machine loads.
          'selfhosted',
          'minimax-m2-her', 'minimax-m2'].includes(id);
}

/**
 * Mnemosyne Cloud, either tier. Keyless by construction: the sovereign wallet
 * proves entitlement and the founder's key lives on the gate.
 *
 * A helper rather than an equality test, because there are two ids now and the
 * single-id check silently made the deep tier ask for an API key that does not
 * exist — the kind of break that adding one row to a list causes three files away.
 */
export function isMnemoCloudModel(id: string): boolean {
  return id === 'mnemo-cloud' || id === 'mnemo-cloud-deep';
}

/**
 * The operator's own OpenAI-compatible server (doc 97 §4).
 *
 * A helper rather than an equality test for the same reason as
 * `isMnemoCloudModel`: what it gates is "does column 03 have to ask for a key",
 * and the answer here is no. The key is optional and is entered next to the
 * address it belongs to, because a key without a server address is useless.
 */
export function isSelfHostedModel(id: string): boolean {
  return id === 'selfhosted';
}

/** Returns true if the model uses Google Vertex AI shared JSON credentials. */
export function isVertexModel(id: string): boolean {
  return id === 'vertex-embed' || id === 'vertex-llm' || id === 'vertex-pro';
}

/**
 * UI model id → cloud provider name, mirroring the main-process table in
 * modelHandlers.ts. Used to map the encrypted-key status (keyed by provider) back
 * to per-model masked state in the settings UI. Returns undefined for local/Vertex.
 */
const UI_MODEL_PROVIDER: Record<string, string> = {
  'gemini-2.5-pro':   'gemini',
  'gemini-2.5-flash': 'gemini',
  gemini:             'gemini',
  gpt4o:              'openai',
  claude:             'anthropic',
  groq:               'groq',
  mistral:            'mistral',
  deepseek:           'deepseek',
  qwen:               'qwen',
  grok:               'grok',
  openrouter:         'openrouter',
  'minimax-m2-her':   'minimax',
  'minimax-m2':       'minimax',
  'jina-cloud':       'jina',
  'openai-embed':     'openai',
  selfhosted:         'selfhosted',
};
export function providerForUiModel(id: string): string | undefined {
  return UI_MODEL_PROVIDER[id];
}

/** Formats a byte count into a human-readable string (MB / GB). */
export function fmtBytes(b: number): string {
  return b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`;
}

// ── Embedding → engine config mapping ─────────────────────────────────────────

/** A single embedding source as the main-process embed engine expects it. */
export interface EmbeddingSource { provider: string; model: string; dimensions: number }

/** Cloud embed catalogue id → engine provider + concrete model name. */
const CLOUD_EMBED_PROVIDER: Record<string, { provider: string; model: string }> = {
  'vertex-embed': { provider: 'vertex', model: 'text-embedding-004' },
  'jina-cloud':   { provider: 'jina',   model: 'jina-embeddings-v3' },
  'openai-embed': { provider: 'openai', model: 'text-embedding-3-small' },
};

/**
 * Translates the UI embedding selection into the `dualEmbedding` block that the
 * main-process EmbedEngine actually reads (provider/model/dimensions + strategy).
 *
 * Without this, the Settings embedding choice was never wired to the engine — it
 * kept using the DEFAULT (local e5), so queries and the on-disk index could end up
 * in different vector spaces (e.g. e5 query vs Vertex-indexed docs → broken RAG).
 */
export function resolveDualEmbedding(
  embeddingMode: 'local' | 'cloud' | 'hybrid',
  embedModel: string,
  dimFilter: number,
): { strategy: 'single' | 'parallel'; parallelSync?: boolean; primary: EmbeddingSource; secondary?: EmbeddingSource } {
  const cloud = CLOUD_EMBED_PROVIDER[embedModel];
  const asSource = (): EmbeddingSource =>
    cloud
      ? { provider: cloud.provider, model: cloud.model, dimensions: dimFilter }
      : { provider: 'local-transformers', model: embedModel, dimensions: dimFilter };

  if (embeddingMode === 'hybrid') {
    // Dual-vector: local primary + Vertex cloud secondary, computed in parallel.
    // `embedModel` is expected to already be a LOCAL id here — both Settings'
    // column 01 and onboarding's local-model step only ever offer local models
    // while hybrid is active — but a mode switch does not reset a stale CLOUD
    // id left over from a previous 'cloud' selection (e.g. 'jina-cloud'
    // surviving a 'cloud' → 'hybrid' switch). Passing that straight through as
    // `provider: 'local-transformers'` would silently point the primary vector
    // at a model name that was never downloaded and does not exist locally.
    const primaryModel = cloud ? 'nomic-embed-v1.5' : embedModel;
    return {
      strategy: 'parallel',
      parallelSync: false,
      primary:   { provider: 'local-transformers', model: primaryModel, dimensions: dimFilter },
      secondary: { provider: 'vertex', model: 'text-embedding-004', dimensions: dimFilter },
    };
  }
  // local or cloud → single, consistent source for BOTH indexing and queries.
  return { strategy: 'single', primary: asSource() };
}

/** What the Settings page shows as the embedding choice. */
export interface EmbedChoice { mode: 'local' | 'cloud' | 'hybrid'; model: string; dims: number }

/**
 * The inverse of `resolveDualEmbedding`: the choice the page should show for
 * the `dualEmbedding` block the engine is RUNNING.
 *
 * 🚨 The page used to read only its own localStorage, which only the page
 * itself writes. A model chosen in onboarding (written to main only) left it
 * blank, so an English shell showed nomic-embed selected while e5-base ran,
 * and the "this re-indexes everything" guard had nothing to compare with
 * (report of 2026-10-14: the person tried to download nomic, then switched).
 *
 * 🎭 Null when the block names nothing this catalogue lists (an ollama-embed
 * model, a model from an older build): the page keeps what it has rather than
 * pointing at a model that is not the one running.
 */
export function embedChoiceFromConfig(dual: unknown): EmbedChoice | null {
  const d = dual as { strategy?: unknown; primary?: { provider?: unknown; model?: unknown; dimensions?: unknown } } | null;
  const p = d?.primary;
  if (!p || typeof p.model !== 'string' || typeof p.provider !== 'string') return null;
  let id: string | undefined;
  let mode: EmbedChoice['mode'];
  if (p.provider === 'local-transformers') {
    id = p.model;
    mode = d?.strategy === 'parallel' ? 'hybrid' : 'local';
  } else {
    id = Object.entries(CLOUD_EMBED_PROVIDER).find(([, c]) => c.provider === p.provider && c.model === p.model)?.[0];
    mode = 'cloud';
  }
  const entry = EMBED_CATALOG.find(m => m.id === id && m.local === (mode !== 'cloud'));
  if (!entry) return null;
  const dims = typeof p.dimensions === 'number' && p.dimensions > 0 ? p.dimensions : entry.dims;
  return { mode, model: entry.id, dims };
}

// ── Download state ────────────────────────────────────────────────────────────

export interface DownloadState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  /**
   * 0-100, or `null` when the size is not known.
   *
   * 🎭 Never 0 for "unmeasured": a bar parked at zero is a very convincing way
   * of showing a number nobody has. A null asks the view for an indeterminate
   * sweep instead (doc 91 §7 — no total, no percentage; and no estimate at all
   * without BOTH legs, a rate and a total).
   */
  progress: number | null;
  speed: string;
  eta: string;
  /**
   * Why the download failed, exactly as the main process reported it.
   *
   * `HuggingFaceHub` has always sent this beside `status: 'error'`; the renderer
   * subscription dropped it, so the failure row could say that something went
   * wrong and never what. Absent when there is nothing to say — the view then
   * says only what is known rather than inventing a cause.
   */
  error?: string;
}
