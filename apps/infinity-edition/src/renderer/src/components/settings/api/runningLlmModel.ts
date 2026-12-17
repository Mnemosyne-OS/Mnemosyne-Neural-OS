// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settings/api/runningLlmModel.ts — which row of Settings › Intelligence is the
 * model that answers, read from the model config main holds.
 *
 * 2026-11-14, INT-01: the page read its choice from its own localStorage blob,
 * which only the page writes. The chat pill, the orb and the onboarding write
 * main alone, so the page showed another model, and a Save made for something
 * else (the memory, a rate) sent that stale id back and switched the route.
 *
 * Pure on purpose (no React, no IPC): each mapping is a claim about which row is
 * drawn as the one answering, so each one is pinned by a test.
 *
 * @module settings/api/runningLlmModel
 */
import { activeIdFromConfig, type ModelConfigShape } from '../../widgets/chat/chatModelOptions';
import { LLM_CLOUD_GROUPS } from './llmProviderGroups';
import { LLM_LOCAL_OPTIONS, isCloudModel, isMnemoCloudModel, isVertexModel, providerForUiModel } from './models.catalog';

/** Every cloud row the Model tab can show, by its catalogue id. */
const CLOUD_ROW_IDS: readonly string[] = LLM_CLOUD_GROUPS.flatMap(g => g.models.map(m => m.value));

/** The config fields this module reads, as main sends them. */
interface RunningConfig extends ModelConfigShape {
  lastCloudUiIds?: Record<string, unknown>;
}

/**
 * What main runs, as this page can show it.
 * - `row`: a row of the page (a cloud catalogue id, or a local model id).
 * - `unlisted`: main names a route no row of the page can show. A save must then
 *   leave it alone unless the person picks another model here.
 * - `unknown`: the config names no route at all (an empty answer).
 */
export type RunningLlm =
  | { kind: 'row'; id: string }
  | { kind: 'unlisted' }
  | { kind: 'unknown' };

/** The provider a cloud row routes to, in main's words (`mnemo`, `vertex`, `anthropic`…). */
function rowProvider(id: string): string | undefined {
  if (isMnemoCloudModel(id)) return 'mnemo';
  if (isVertexModel(id)) return 'vertex';
  return providerForUiModel(id);
}

/**
 * Maps main's model config to the row that answers.
 *
 * Local mode names its model directly. In cloud mode, the id this provider was
 * last activated with (`lastCloudUiIds`, written by main on every activation)
 * wins: it keeps a Vertex tier or a Gemini tier exactly as chosen. An older
 * config without it goes through the chat pill's own mapping, so the pill and
 * this page cannot disagree; a provider that mapping does not name (Alibaba)
 * falls back to its first row here.
 */
export function runningLlmFromConfig(cfg: unknown): RunningLlm {
  if (!cfg || typeof cfg !== 'object') return { kind: 'unknown' };
  const c = cfg as RunningConfig;
  if (c.mode === 'local') {
    const id = typeof c.local?.activeModel === 'string' ? c.local.activeModel.trim() : '';
    // Local mode with no model named: whatever the page shows, it is not that.
    // A named id is shown as main runs it, even one no row names any more (an
    // added model removed since): the page then selects no row. Whether a save
    // may send it back is `isSendableLlm`'s question, asked at save time.
    return id ? { kind: 'row', id } : { kind: 'unlisted' };
  }
  const provider = typeof c.cloud?.provider === 'string' ? c.cloud.provider.trim() : '';
  if (!provider) return { kind: 'unknown' };

  const last = c.lastCloudUiIds?.[provider];
  if (typeof last === 'string' && CLOUD_ROW_IDS.includes(last) && rowProvider(last) === provider) {
    return { kind: 'row', id: last };
  }
  const options = CLOUD_ROW_IDS.map(id => ({ id, label: id, group: 'cloud' as const }));
  const viaChat = activeIdFromConfig(c, options);
  if (viaChat && CLOUD_ROW_IDS.includes(viaChat) && rowProvider(viaChat) === provider) {
    return { kind: 'row', id: viaChat };
  }
  const first = CLOUD_ROW_IDS.find(id => rowProvider(id) === provider);
  return first ? { kind: 'row', id: first } : { kind: 'unlisted' };
}

/**
 * The local model the chat answers with, by main's config: `local.activeModel`
 * when the mode lets it answer (local, or hybrid once a rule falls back to it).
 * Null when main answers in the cloud, or names no local model.
 *
 * 2026-11-14, second pass (F1): « used by the chat » on a delete confirmation
 * was read from the page's own pick, a draft until saved. The model main had
 * loaded then went without the warning, and the verdict claimed a file deleted
 * that Windows kept locked.
 */
export function chatLocalModelFromConfig(cfg: unknown): string | null {
  if (!cfg || typeof cfg !== 'object') return null;
  const c = cfg as RunningConfig;
  if (c.mode !== 'local' && c.mode !== 'hybrid') return null;
  const id = typeof c.local?.activeModel === 'string' ? c.local.activeModel.trim() : '';
  return id || null;
}

/**
 * May the page send this id back to main as the route? A cloud id, which main
 * routes by its own table; a local id only when a row names it: the catalogue's,
 * or a model the person added, once that list is read.
 *
 * 2026-11-14, second pass (F2): main keeps `local.activeModel` on an added model
 * removed since, and an id it no longer resolves goes down its cloud branch,
 * where « qwen » in the name picks Alibaba. Left out of the payload, the id
 * leaves the route as main runs it.
 *
 * @param customIds - The added models as last read; empty while unread, which
 *                    keeps an unconfirmed id out too.
 */
export function isSendableLlm(id: string, customIds: ReadonlySet<string>): boolean {
  if (isCloudModel(id)) return true;
  return LLM_LOCAL_OPTIONS.some(o => o.value === id) || customIds.has(id);
}

/** The per-provider model choices main holds, strings only. Empty when it holds none. */
export function overridesFromConfig(cfg: unknown): Record<string, string> {
  const raw = cfg && typeof cfg === 'object' ? (cfg as { cloudModelOverrides?: unknown }).cloudModelOverrides : undefined;
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, model] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof model === 'string') out[id] = model;
  }
  return out;
}
