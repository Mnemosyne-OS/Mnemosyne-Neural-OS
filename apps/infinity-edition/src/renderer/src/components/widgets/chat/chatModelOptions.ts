// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatModelOptions — which intelligences can answer right now, and switching
 * the app's model to a cloud one. No React: the chat's model pill and the
 * orb's menu (doc 31 §14.15) both read it, so the two lists cannot disagree.
 *
 * A LOCAL model is never switched here: it goes through the loading ritual of
 * `LocalLoadModal` (memory check, load, activation) in ChatModelPill.tsx.
 *
 * @module widgets/chat/chatModelOptions
 */
import { weightsGibFromBytes } from '../../settings/api/models.catalog';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

export interface ModelOption {
  /** UI id understood by model:saveConfig ({ llmModel }). */
  id: string;
  label: string;
  group: 'cloud' | 'local';
  /** Remaining credit (micro-USD) — Mnemosyne Cloud only. */
  creditsUsdMicro?: number;
  /** Registry RAM floor (GB) — the MACHINE's total, local models only. */
  minRamGb?: number;
  /**
   * Weight of the GGUF on disk (GB, from the registry's sizeBytes) — the
   * pre-load check compares FREE memory to this. `undefined` = not declared:
   * the check then lets the load through (unknown is not a refusal).
   */
  weightsGb?: number;
  /** One line under the label: what this row is FOR, in words. */
  hint?: string;
  /** Hover text carrying the number the row's words describe (e.g. the exact burn rate). */
  title?: string;
}

/** The two Mnemosyne Cloud tiers — one wallet, two burn rates. */
export const MNEMO_IDS = ['mnemo-cloud', 'mnemo-cloud-deep'];

/**
 * One entry per provider the key store knows about — the PROVIDER, not a model.
 *
 * These labels used to name models ("Groq · Llama 3.3 70B", decommissioned in
 * August 2026; "Gemini 2.5 Pro", two generations behind) and there was no way for
 * them to stay true: a fourth hand-written model list, rotting in step with the
 * other three. Which model actually runs is chosen in Settings, comes from the
 * provider's own list, and is shown on the pill itself — read from the live config,
 * so it cannot disagree with what gets sent.
 */
export function providerModels(t: (key: string) => string): Record<string, ModelOption[]> {
  // The tier words are the SAME two everywhere they appear (here, the Mnemosyne
  // rows, Settings): a provider row saying "raisonnement" in a Spanish shell was
  // one of four hand-written French labels this chrome shipped with.
  const fast = t('chat.modelTierFast');
  const reasoning = t('chat.modelTierReasoning');
  return {
    gemini:    [
      { id: 'gemini-2.5-pro',   label: `Google · ${reasoning}`, group: 'cloud' },
      { id: 'gemini-2.5-flash', label: `Google · ${fast}`,      group: 'cloud' },
    ],
    anthropic: [{ id: 'claude',      label: 'Anthropic', group: 'cloud' }],
    openai:    [{ id: 'gpt4o',       label: 'OpenAI',    group: 'cloud' }],
    groq:      [{ id: 'groq',        label: 'Groq',      group: 'cloud' }],
    mistral:   [{ id: 'mistral',     label: 'Mistral',   group: 'cloud' }],
    deepseek:  [{ id: 'deepseek',    label: 'DeepSeek',  group: 'cloud' }],
    openrouter: [{ id: 'openrouter', label: 'OpenRouter', group: 'cloud' }],
    minimax:   [{ id: 'minimax-m2',  label: 'MiniMax',   group: 'cloud' }],
    grok:      [{ id: 'grok',        label: 'Grok',      group: 'cloud' }],
  };
}

export function vertexModels(t: (key: string) => string): ModelOption[] {
  return [
    { id: 'vertex-pro', label: `Vertex · ${t('chat.modelTierReasoning')}`, group: 'cloud' },
    { id: 'vertex-llm', label: `Vertex · ${t('chat.modelTierFast')}`,      group: 'cloud' },
  ];
}

export interface ModelConfigShape {
  mode?: 'local' | 'cloud' | 'hybrid';
  local?: { activeModel?: string };
  cloud?: { provider?: string; model?: string; baseUrl?: string };
}

/** Maps the live config back to the UI id of the active option. Exported for tests. */
export function activeIdFromConfig(cfg: ModelConfigShape, options: ModelOption[]): string | null {
  if (cfg.mode === 'local') return cfg.local?.activeModel ?? null;
  const provider = cfg.cloud?.provider ?? '';
  const model = cfg.cloud?.model ?? '';
  // Mnemosyne Cloud now has two tiers behind one wallet; the model says which.
  if (provider === 'mnemo') return model === 'gemini-3.5-flash' ? 'mnemo-cloud-deep' : 'mnemo-cloud';
  // Recognizes both the pre- and post-migration Pro model id (Gemini 2.5 Pro
  // deprecates 2026-10-20 → gemini-3.6-flash) so existing saved configs keep
  // highlighting the right pill through the transition.
  if (provider === 'vertex') return (model === 'gemini-2.5-pro' || model === 'gemini-3.6-flash') ? 'vertex-pro' : 'vertex-llm';
  // The user's own server has one row and its model is free text, so the model
  // name can never identify the row. The provider does.
  if (provider === 'selfhosted') return 'selfhosted';
  // cloud.model USED to hold the UI id. It now holds the provider's real model name
  // (that was the whole bug: the id was being sent as the model), so both shapes have
  // to be recognised — a config written by an older build still carries the id.
  if (options.some(o => o.id === model)) return model;
  // Gemini is the only provider with two rows, and they differ by tier. Only a model
  // whose tier is recognisable is mapped: an unknown id falls through to the first
  // option like every other provider, rather than being guessed into the fast row.
  if (provider === 'gemini') {
    if (model === 'gemini-3.6-flash' || /-pro\b|thinking/i.test(model)) return 'gemini-2.5-pro';
    if (model === 'gemini-3.5-flash') return 'gemini-2.5-flash';
  }
  // Only the ID of the provider's first row is wanted here; the identity
  // translator hands back key names as labels, which nothing reads. Built from
  // the same table the picker uses rather than from a second list of ids that
  // would drift the day a provider gains a row.
  const first = providerModels(k => k)[provider]?.[0];
  return first ? first.id : null;
}

/**
 * What the pill says. The option's label names the provider; the model that will
 * actually be called comes from the live config, so the chrome cannot claim one
 * model while another is sent — which is exactly how a retired model stayed on
 * screen for months.
 */
export function pillLabel(cfg: ModelConfigShape, active: ModelOption | undefined, fallback: string): string {
  if (!active) return fallback;
  if (cfg.mode === 'local' || active.group === 'local') return active.label;
  const model = (cfg.cloud?.model ?? '').trim();
  // Mnemosyne Cloud's own rows already name their tier ("rapide" / "puissant"),
  // and the model behind them is an implementation detail of the credit program.
  if (!model || cfg.cloud?.provider === 'mnemo') return active.label;
  return `${active.label} · ${model}`;
}

/** What `loadModelOptions` reads in one pass. */
export interface LoadedModelOptions {
  options: ModelOption[];
  cfg: ModelConfigShape;
  activeId: string | null;
  /** The sealed key store exists and refused to open (the cloud rows are then missing). */
  keysUnreadable: boolean;
}

/**
 * Reads the config, the keys, the credits and the installed local models, and
 * lists what can run now. Throws when the config itself cannot be read.
 */
export async function loadModelOptions(t: (key: string) => string): Promise<LoadedModelOptions> {
  const model = window.mnemo.model as unknown as {
    getConfig(): Promise<unknown>;
    getCloudKeyStatus(): Promise<{ providers?: string[]; serviceAccountJsonPath?: string | null; unreadable?: string }>;
    getInstalled(): Promise<Array<{ id: string; label?: string; task?: string; minRamGb?: number; sizeBytes?: number }>>;
    isReady(id: string): Promise<boolean>;
  };
  // `credits` is typed in MnemoAPI; the local cast this carried retyped it
  // as optional and narrower than the bridge (E24).
  const credits = window.mnemo.credits;
  const [cfg, keyStatus, installed, creditRes] = await Promise.all([
    // Every read under the 15 s deadline (rule 9): a bridge that never answers
    // must end in the error state, not in « reading » forever.
    withIpcTimeout(model.getConfig() as Promise<ModelConfigShape>, 'model:getConfig'),
    // 🎭 A status call that never answered tells us nothing about the key
    // store, so `unreadable` stays undefined here rather than borrowing the
    // verdict of a probe that did not complete.
    withIpcTimeout(model.getCloudKeyStatus(), 'model:getCloudKeyStatus').catch(() => ({ providers: [], serviceAccountJsonPath: null, unreadable: undefined })),
    withIpcTimeout(model.getInstalled(), 'model:getInstalled').catch(() => [] as Array<{ id: string; label?: string; task?: string; minRamGb?: number; sizeBytes?: number }>),
    withIpcTimeout(credits.status(), 'credits:status').catch(() => null),
  ]);

  const opts: ModelOption[] = [];
  // Mnemosyne Cloud first: the credit-gated sovereign proxy (Gemini Flash
  // underneath). Listed only when the wallet HAS an active credit account.
  if (creditRes?.success && creditRes.data && creditRes.data.status === 'active') {
    const remaining = Math.max(0, creditRes.data.grantedUsdMicro - creditRes.data.usedUsdMicro);
    // Two tiers, ONE wallet — and the balance now rides on both rows.
    // Carrying it on the fast row alone made the pill show a balance on one
    // tier and nothing on the other, which reads as "the credits belong to
    // the cheap one" rather than "these two spend the same purse".
    opts.push({
      id: 'mnemo-cloud',
      label: `Mnemosyne · ${t('chat.modelTierFast')}`,
      hint: t('chat.modelTierFastHint'),
      group: 'cloud',
      creditsUsdMicro: remaining,
    });
    opts.push({
      id: 'mnemo-cloud-deep',
      // Was "puissant (×6 crédits)". "Powerful" says nothing about WHEN to
      // pick it, and a bare multiplier on a switch reads as six times better
      // instead of six times the cost — measured on users, both ways. The
      // row now says what it is FOR; the rate stays, in words on the hint
      // and to the digit in the tooltip and in Settings.
      label: `Mnemosyne · ${t('chat.modelTierReasoning')}`,
      hint: t('chat.modelTierReasoningHint'),
      title: t('api.catalog.model.mnemoCloudDeep.desc'),
      group: 'cloud',
      creditsUsdMicro: remaining,
    });
  }
  const catalogue = providerModels(t);
  for (const provider of keyStatus.providers ?? []) {
    for (const o of catalogue[provider] ?? []) opts.push(o);
  }
  if (keyStatus.serviceAccountJsonPath) opts.push(...vertexModels(t));
  // Their own server. Offered on the strength of the ADDRESS, not of a key:
  // most self-hosted servers have none, so keying this off the key store would
  // hide the route from exactly the people who configured it.
  if ((cfg?.cloud?.baseUrl ?? '').trim()) {
    opts.push({ id: 'selfhosted', label: t('api.selfHosted.name'), group: 'cloud' });
  }

  // Local: installed AND on-disk-ready chat GGUFs. Picking one is NOT an
  // instant switch — it opens the loading-ritual modal (RAM check, load,
  // activation) instead of pretending the swap is free.
  const readiness = await Promise.all(
    (installed ?? [])
      .filter(m => !m.task || m.task === 'llm' || m.task === 'chat')
      .map(async m => ((await withIpcTimeout(model.isReady(m.id), 'model:isReady').catch(() => false))
        ? ({
          id: m.id, label: m.label ?? m.id, group: 'local' as const, minRamGb: m.minRamGb,
          // In GiB, the unit os.freemem() is read in (models.catalog).
          ...(weightsGibFromBytes(m.sizeBytes) !== undefined ? { weightsGb: weightsGibFromBytes(m.sizeBytes) } : {}),
        })
        : null)),
  );
  for (const r of readiness) if (r) opts.push(r);

  return {
    options: opts,
    cfg: cfg ?? {},
    activeId: activeIdFromConfig(cfg ?? {}, opts),
    keysUnreadable: typeof keyStatus.unreadable === 'string',
  };
}

/**
 * Makes a CLOUD option the app's model: saved, hot-reloaded, then announced
 * (`mnemo:modelChanged`) so the chat re-reads its caps and limits.
 */
export async function switchCloudModel(id: string): Promise<void> {
  const model = window.mnemo.model as unknown as {
    saveConfig(cfg: unknown): Promise<unknown>;
    reloadConfig?: () => Promise<unknown>;
  };
  await withIpcTimeout(model.saveConfig({ llmModel: id }), 'model:saveConfig');
  if (model.reloadConfig) await withIpcTimeout(model.reloadConfig(), 'model:reloadConfig');
  window.dispatchEvent(new CustomEvent('mnemo:modelChanged', { detail: { llmModel: id } }));
}

/**
 * One pick in a model list (the orb's menu, the orb's ring): the active one
 * does nothing, a local one goes to `onLocal` (the loading ritual, drawn by the
 * caller's host), a cloud one switches at once. A failed switch is logged.
 *
 * @param option - The picked row
 * @param activeId - The active row's id, or null
 * @param onLocal - Shows the loading ritual for a local model
 */
export function pickModel(option: ModelOption, activeId: string | null, onLocal: (option: ModelOption) => void): void {
  if (option.id === activeId) return;
  if (option.group === 'local') { onLocal(option); return; }
  switchCloudModel(option.id).catch((err: unknown) => {
    console.error('[model] switch failed:', err);
    // Said, never swallowed: the menu has closed, the orb's ring shows it (useOrbModelTool).
    window.dispatchEvent(new CustomEvent<ModelSwitchFailure>(MODEL_SWITCH_FAILED_EVENT, {
      detail: { id: option.id, error: err instanceof Error ? err.message : String(err) },
    }));
  });
}

/** A cloud switch that did not happen (the menu has already closed): the ring says it. */
export const MODEL_SWITCH_FAILED_EVENT = 'mnemo:modelSwitchFailed';
export interface ModelSwitchFailure { id: string; error: string }

/** A credit balance in micro-USD, as the chrome writes it (« $3.42 »). */
export function usd(micro: number): string {
  return `$${(micro / 1_000_000).toFixed(2)}`;
}

/**
 * What a row's tooltip says before the click: what it is for (`hint`), the
 * exact rate (`title`), and the wallet's balance for a Mnemosyne row. The pill
 * shows them; the orb's menu and ring show the same words.
 */
export function modelOptionTitle(o: ModelOption): string | undefined {
  const parts = [o.hint, o.title, o.creditsUsdMicro != null ? usd(o.creditsUsdMicro) : undefined].filter((s): s is string => !!s);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * The name of the model that answers, read from the config, for when no row
 * of the list is it (a Mnemosyne config whose credits did not answer, a
 * provider whose key store would not open): « no row » is not « no model ».
 * Null when the config names none.
 */
export function activeModelName(cfg: ModelConfigShape): string | null {
  if (cfg.mode === 'local') return (cfg.local?.activeModel ?? '').trim() || null;
  const provider = (cfg.cloud?.provider ?? '').trim();
  if (!provider) return null;
  if (provider === 'mnemo') return 'Mnemosyne';
  const model = (cfg.cloud?.model ?? '').trim();
  return model ? `${provider} · ${model}` : provider;
}
