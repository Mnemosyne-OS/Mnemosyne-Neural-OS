// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.tsx — AI configuration page (orchestrator).
 *
 * 2026-10-22, the shape of Settings › Voice and Images: four tabs of cards.
 *   ✦ Model   — the model that answers (cloud providers, local models, fallback)
 *   ✦ Memory  — the embedder
 *   ✦ Access  — the key transfer, then the keys the chosen modes need
 *   ✦ Costs   — the call-cost journal, read on the first visit only
 * The three columns used to be read side by side as ONE form (the embedder
 * picked decides which key Access asks for), so the Access tab carries a dot
 * while a key it asks for is neither typed nor stored. Save, the unsaved chip
 * and the key-store banners stay above the tabs: they speak of the whole page.
 * 🚨 Model, Memory and Access are ALWAYS mounted (a download's bar, a typed key).
 *
 * This file contains ONLY state management, data loading/saving, and layout.
 * - To add/edit models:    see api/models.catalog.ts
 * - To update UI pieces:   see api/EmbeddingModeSelector, api/DimensionFilter,
 *                              api/EmbedModelList, api/ModeBadge
 *
 * [CORE-V2] Embedding mode is now a single unified choice:
 *   local  → EmbeddingStrategy 'local-first'
 *   cloud  → EmbeddingStrategy 'cloud-only'
 *   hybrid → EmbeddingStrategy 'hybrid'  (dual-vector, no manual secondary)
 */
import { useState, useEffect, useCallback, useRef, useMemo, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, Database, KeyRound, Receipt, List, LayoutGrid, Coins, Cpu } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import LocalAgentsSection from '../api/LocalAgentsSection';
import CorrectionsSection from '../api/CorrectionsSection';
import NpuEngineSection from '../api/npu/NpuEngineSection';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { useSettingsLeaveGuard } from '../settingsLeaveGuard';

// ── Catalogue & helpers (single source of truth) ──────────────────────────────
import {
  embedCatalogForLang, recommendedEmbedId, NATIVE_DIM,
  CLOUD_PROVIDERS, LLM_LOCAL_OPTIONS,
  isCloudModel, isVertexModel, isMnemoCloudModel, isSelfHostedModel, resolveDualEmbedding, providerForUiModel,
  localModelSizeLabel, settleDownload, startingDownload, embedChoiceFromConfig,
  type DownloadState,
} from '../api/models.catalog';
import { openSettingsAt, peekSettingsDeepLink, consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

// ── Sub-components ────────────────────────────────────────────────────────────
import { type EmbeddingModeId, MODE_TO_KERNEL_STRATEGY } from '../api/embeddingModes';
import ApiSettingsKeysColumn      from '../api/ApiSettingsKeysColumn';
import ApiSettingsEmbeddingColumn from '../api/ApiSettingsEmbeddingColumn';
import { ModeBadge }              from '../api/ModeBadge';
import { DownloadControl } from '../api/EmbedModelList';
import { LlmAccordion, LocalModelList, type CustomModelEntry } from '../api/LlmAccordion';
import { LlmCompactGrid }         from '../api/LlmCompactGrid';
import { runningLlmFromConfig, overridesFromConfig, chatLocalModelFromConfig, isSendableLlm } from '../api/runningLlmModel';
import { OPAQUE_PANEL_BG } from '../../widgets/widgetShellStyles';
import { CallCostsPanel }         from '../api/CallCostsPanel';
import { MnemoCreditsCard }       from '../api/MnemoCreditsCard';
import { CreditPriceTable }       from '../api/CreditPriceTable';
import { CreditProviderChoice }   from '../api/CreditProviderChoice';
import { AddCustomModelForm }     from '../api/AddCustomModelForm';
import { KeyTransferCard }        from '../api/KeyTransferCard';
import { ByokDeclaration }        from '../../beta/ByokDeclaration';
import { GlyphBolt, GlyphChip, GlyphCloud, GlyphWarning } from '../../ui/Glyphs';
import { HairlineToggleVisual }    from '../../ui/HairlineToggle';

import type { ModelMode } from '../../../types/model';

/**
 * The three refusals `model:saveConfig` can answer about a cloud key, each with
 * its own sentence (B4). Not exported: a value export next to a component is the
 * pair React Fast Refresh refuses.
 */
const KEY_STORE_ERROR_KEYS: Readonly<Record<string, string>> = {
  KEYSTORE_UNAVAILABLE: 'api.keyStoreUnavailable',
  KEYSTORE_REFUSED:     'api.keyStoreRefused',
  DISK_WRITE_FAILED:    'api.keyStoreDiskFailed',
};

/** The tabs, Model first: it is the choice people come here to change. */
const ALL_API_TABS = ['model', 'npu', 'credits', 'memory', 'keys', 'costs'] as const;
type ApiTab = (typeof ALL_API_TABS)[number];
/** The Intel NPU engine is measured on Windows only (doc 294): no NPU tab elsewhere. */
const IS_WINDOWS = typeof navigator !== 'undefined' && /Win/i.test(navigator.platform);
const API_TABS: readonly ApiTab[] = IS_WINDOWS ? ALL_API_TABS : ALL_API_TABS.filter(id => id !== 'npu');
const API_TAB_KEY = 'mnemo:api_settings_tab';
const API_TAB_ICON: Record<ApiTab, typeof Sparkles> = {
  model: Sparkles, npu: Cpu, credits: Coins, memory: Database, keys: KeyRound, costs: Receipt,
};

/**
 * The NPU tab's panel: Windows only. The card mounts the first time the tab
 * opens and then STAYS mounted, so a running setup chain and its follow-up
 * survive a look at another tab.
 */
function NpuTabPanel({ active }: { active: boolean }) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (!IS_WINDOWS) return null;
  return (
    <SettingsTabPanel idPrefix="api" id="npu" active={active}>
      {(active || visited) && <NpuEngineSection />}
    </SettingsTabPanel>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
/** The installed-list read, as the download control's presence. */
function presenceOf(state: 'reading' | 'ok' | 'failed'): 'known' | 'reading' | 'unknown' {
  return state === 'ok' ? 'known' : state === 'reading' ? 'reading' : 'unknown';
}

export default function ApiSettings() {
  const { t, lang } = useI18n();

  // ── State ──────────────────────────────────────────────────────────────────
  const [mode, setMode]                     = useState<ModelMode>('cloud');
  const [embeddingMode, setEmbeddingMode]   = useState<EmbeddingModeId>('local');
  // Pre-config default follows the shell language (saved config overrides below).
  const [embedModel, setEmbed]              = useState(() => recommendedEmbedId(lang));
  const [dimFilter, setDimFilter]           = useState<number>(NATIVE_DIM);
  const [llmModel, setLlm]                  = useState('gemini-2.5-pro');
  const [llmFallback, setLlmFallback]       = useState(false);
  const [llmFallbackModel, setLlmFallbackModel] = useState('phi3-mini-q4');
  const [apiKeys, setApiKeys]               = useState<Record<string, string>>({});
  /**
   * Catalogue id → the model name actually sent to the provider. Unlike the keys
   * this is not a secret, so it lives in the config blob like any other preference.
   */
  const [modelOverrides, setModelOverrides] = useState<Record<string, string>>({});
  /**
   * Address of the user's own OpenAI-compatible server (doc 97 §4). Not a secret,
   * so it lives in the config blob; it is the ONE place this value comes from, and
   * the main process writes it to `cloud.baseUrl` on save.
   */
  const [selfHostedBaseUrl, setSelfHostedBaseUrl] = useState('');
  // The server's context window, as typed (tokens). Empty = unknown, unbudgeted.
  const [selfHostedContextWindow, setSelfHostedContextWindow] = useState('');
  const [downloads, setDownloads]           = useState<Record<string, DownloadState>>({});
  const [saved, setSaved]                   = useState(false);
  /** The refusal the last save answered about a cloud key, worded — null when none. */
  const [keySaveError, setKeySaveError]     = useState<string | null>(null);
  const [isDirty, setIsDirty]               = useState(false);
  const [showEmbedWarning, setShowEmbedWarning] = useState(false);
  // Providers that already have an encrypted key on disk (keys.enc) — drives the
  // masked "saved" state in the key inputs. Secrets never come back to the renderer.
  const [storedKeyProviders, setStoredKeyProviders] = useState<Set<string>>(new Set());
  const [keyStoreSecure, setKeyStoreSecure] = useState(true);
  // Linux without a keyring: safeStorage still "seals", with a public key.
  const [keyStorePlaintext, setKeyStorePlaintext] = useState(false);

  // Intelligence section view: compact logo launcher vs. the full list/accordion.
  const [llmCompact, setLlmCompact] = useState(
    () => localStorage.getItem('mnemo:ai-llm-compact') === 'true',
  );
  const [localOpen, setLocalOpen] = useState(false); // local-models menu in compact view
  /** A Hugging Face « Use this model » link to prefill the add-a-model form with (one per arrival). */
  const [modelPrefill, setModelPrefill] = useState<{ source: string; nonce: number } | null>(null);
  const [tab, setTab] = useState<ApiTab>(() => readSettingsTab(API_TAB_KEY, API_TABS));
  /** Whether `model.getCloudKeyStatus` has answered: the Access dot waits for it. */
  const [keyStoreRead, setKeyStoreRead] = useState(false);
  /** The cost journal is read on the first visit to its tab, then stays mounted. */
  const [costsVisited, setCostsVisited] = useState(tab === 'costs');
  /** The credits tab asks the gate (balance, prices): only once it is opened (rule 15). */
  const [creditsVisited, setCreditsVisited] = useState(tab === 'credits');
  const showTab = (next: ApiTab) => {
    setTab(next);
    if (next === 'costs') setCostsVisited(true);
    if (next === 'credits') setCreditsVisited(true);
  };
  /** A pick by hand is remembered; a deep link's tab serves that visit only. */
  const pickTab = (next: ApiTab) => { showTab(next); writeSettingsTab(API_TAB_KEY, next); };
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  /** Whether the on-disk list was read — « not on this machine » is only said once it was. */
  const [installedState, setInstalledState] = useState<'reading' | 'ok' | 'failed'>('reading');
  const [customModels, setCustomModels] = useState<CustomModelEntry[]>([]);
  /**
   * The local model the chat answers with, as MAIN runs it (second pass, F1):
   * the « used by the chat » warning reads this, never the page's pick, which is
   * a draft until saved. Undefined until main has answered.
   */
  const [chatLocalId, setChatLocalId] = useState<string | null | undefined>(undefined);
  const setCompact = (v: boolean) => {
    setLlmCompact(v);
    try { localStorage.setItem('mnemo:ai-llm-compact', String(v)); } catch { /* ignore */ }
  };
  const segBtn = (on: boolean): React.CSSProperties => ({
    width: 26, height: 24, borderRadius: 6, cursor: 'pointer', fontSize: 12,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: on ? 'var(--bg-surface-hover)' : 'transparent',
    border: `1px solid ${on ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
    color: on ? 'var(--text-primary)' : 'var(--text-muted)',
    transition: 'all 150ms ease-out',
  });
  const selectLlm = (v: string) => { setLlm_(v); if (!isCloudModel(v)) setLlmFallback_(false); };

  // Signature of the embedding choice last persisted. Used to detect a model
  // change at save time so we can warn that all vaults need re-indexing (changing
  // the embedding model silently breaks RAG until re-vectorized — same dimension
  // is NOT the same vector space). Set from the dualEmbedding block main RUNS once
  // it answers (and from this page's last save before that); null only while
  // neither said anything this catalogue lists, and then no warning is shown.
  const savedEmbedSigRef = useRef<string | null>(null);
  const embedSig = (m: string, model: string, dim: number) => `${m}|${model}|${dim}`;
  /** Set by the first embedding gesture: main's answer never overwrites a choice in progress. */
  /** Main runs an embedder the catalogue cannot show: a save leaves it alone unless the person picks another. */
  const runningUnlistedRef = useRef(false);
  const embedTouchedRef = useRef(false);
  /**
   * 2026-11-14, INT-01: the answering model comes from main, the same way as the
   * embedder above. Set by a pick made on this page: main's answer (at mount, or
   * on `mnemo:modelChanged`) never overwrites a choice in progress.
   */
  const llmTouchedRef = useRef(false);
  /** Provider ids whose model was picked on this page: main's map never overwrites them. */
  const overridesTouchedRef = useRef<Set<string>>(new Set());
  /**
   * Main runs a route no row of this page names. A save then leaves `llmModel`
   * out unless the person picks a model here: the page's default sent instead
   * would switch the route without anyone choosing it.
   */
  const runningLlmUnlistedRef = useRef(false);
  /** The « saved » tick's timer, cleared on unmount (the leave guard unmounts right after a save). */
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (savedTimerRef.current) clearTimeout(savedTimerRef.current); }, []);
  /**
   * What runs once a save is stored (« Save and re-index » opens the Vaults
   * rebuild), held until the leave guard knows the page is clean: see the
   * effect after `useSettingsLeaveGuard` below.
   */
  const afterSavedRef = useRef<(() => void) | null>(null);
  const [storedTick, setStoredTick] = useState(0);

  const markDirty = useCallback(() => {
    setIsDirty(true);
    setSaved(false);
  }, []);

  // ── Deep link to a tab (« set a key », « pick an embedder ») ───────────────
  // Served at mount and again when the link fires while the page is open, the
  // VaultManager pattern. Only a link for THIS page with a tab or a model link
  // is consumed. A model link (Hugging Face « Use this model ») opens the
  // add-a-model form filled in; the person still presses Add.
  useEffect(() => {
    let prefillNonce = 0;
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'api' || (!link.tab && !link.modelLink && !link.localModel)) return;
      consumeSettingsDeepLink();
      if (link.tab) {
        if ((API_TABS as readonly string[]).includes(link.tab)) showTab(link.tab as ApiTab);
        else console.warn('[ApiSettings] deep link to an unknown tab, ignored:', link.tab);
      }
      if (link.modelLink) {
        // The compact view keeps the form inside the local-models menu.
        setLocalOpen(true);
        setModelPrefill({ source: link.modelLink.source, nonce: ++prefillNonce });
      }
      // The chat's « local model » door after a credit refusal: the model this
      // machine can hold, selected so its row shows with Download under it.
      // A catalogue row only; the person downloads, then saves.
      if (link.localModel) {
        if (LLM_LOCAL_OPTIONS.some(o => o.value === link.localModel)) {
          setLocalOpen(true);
          selectLlm(link.localModel);
        } else {
          console.warn('[ApiSettings] deep link to a model the catalogue does not list, ignored:', link.localModel);
        }
      }
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
    // showTab only calls state setters: run once.
  }, []);

  // ── Load config from localStorage on mount ─────────────────────────────────
  useEffect(() => {
    loadStoredBlob({ setEmbeddingMode, setEmbed, setDimFilter, llmTouchedRef, setLlm, setModelOverrides, setSelfHostedBaseUrl, setSelfHostedContextWindow, setLlmFallback, setLlmFallbackModel, savedEmbedSigRef, embedSig });
    // embedSig is a pure local helper; deps intentionally empty (run once on mount).
  }, []);

  // ── Their own server, from where it actually lives ─────────────────────────
  // The address is written to `cloud.baseUrl` in main, and the onboarding wizard
  // writes it there WITHOUT touching `mnemo:ai-config`. Read from localStorage
  // alone, the page showed an empty field and a locked tile after a wizard
  // install, then sent that empty field on its first save — which deletes the
  // address and moves the route back to this page's default provider (doc 97,
  // verification pass of 2026-09-30). Main is the truth for both facts; a value
  // the person typed meanwhile is never overwritten.
  useEffect(() => followMainConfig({ setSelfHostedBaseUrl, setSelfHostedContextWindow, runningLlmUnlistedRef, llmTouchedRef, setLlm, setChatLocalId, setModelOverrides, overridesTouchedRef, runningUnlistedRef, savedEmbedSigRef, embedSig, embedTouchedRef, setEmbeddingMode, setEmbed, setDimFilter }), []);

  // ── Cloud key status (encrypted store) ─────────────────────────────────────
  // Which providers have a stored key (masked display) + the Vertex JSON path (a
  // path, not a secret). The keys themselves stay in the main process.
  useEffect(() => readKeyStore({ setKeyStoreRead, setStoredKeyProviders, setKeyStoreSecure, setKeyStorePlaintext, setApiKeys }), []);

  // ── User-facing setters ─────────────────────────────────────────────────────
  // A model picked under the OLD embedding mode can be invalid under the new
  // one — most notably a cloud id (e.g. 'jina-cloud') surviving a switch away
  // from 'cloud' mode: column 01 only shows LOCAL models once hybrid/local is
  // active, so the stale id becomes invisible in the picker while still sitting
  // in state. Left alone, resolveDualEmbedding's hybrid branch would pass that
  // id through as if it were a local model name (models.catalog.ts). Re-pick a
  // valid model for the new mode's pool, same pattern DimensionFilter already
  // uses when the DIMENSION changes (see ApiSettingsEmbeddingColumn onSelect).
  const setEmbeddingMode_    = (v: EmbeddingModeId) => {
    embedTouchedRef.current = true;
    setEmbeddingMode(v);
    const pool = v === 'cloud' ? cloudModels : localModels;
    if (!pool.some(m => m.id === embedModel && m.dims === dimFilter)) {
      const first = pool.find(m => m.dims === dimFilter) ?? pool[0];
      if (first) { setEmbed(first.id); setDimFilter(first.dims); }
    }
    markDirty();
  };
  const setEmbed_            = (v: string)   => { embedTouchedRef.current = true; setEmbed(v);     markDirty(); };
  const setDimFilter_        = (v: number)   => { embedTouchedRef.current = true; setDimFilter(v); markDirty(); };
  const setLlm_              = (v: string)   => { llmTouchedRef.current = true; setLlm(v); markDirty(); };
  const setLlmFallback_      = (v: boolean)  => { setLlmFallback(v);      markDirty(); };
  const setLlmFallbackModel_ = (v: string)   => { setLlmFallbackModel(v); markDirty(); };
  const setKey_              = (id: string, v: string) => { setApiKeys(p => ({ ...p, [id]: v })); markDirty(); };
  /**
   * Which model the provider is asked for, per catalogue id. Empty = the id's default.
   * A model picked here is a pick of the route that shows it (INT-01): the save
   * then carries `llmModel` even when main runs a route the page cannot show.
   */
  const setModelOverride_    = (id: string, v: string) => {
    llmTouchedRef.current = true;
    overridesTouchedRef.current.add(id);
    setModelOverrides(p => ({ ...p, [id]: v }));
    markDirty();
  };
  const setSelfHostedBaseUrl_ = (v: string) => { setSelfHostedBaseUrl(v);  markDirty(); };
  const setSelfHostedContextWindow_ = (v: string) => { setSelfHostedContextWindow(v); markDirty(); };

  // ── Mode inference (cloud / local / hybrid) ────────────────────────────────
  useEffect(() => { inferMode(embeddingMode, llmModel, setMode); }, [embeddingMode, llmModel]);

  // ── Download progress listener ─────────────────────────────────────────────
  useEffect(() => listenDownloadProgress(setDownloads), []);

  // ── Detect already-downloaded models on disk ───────────────────────────────
  // The main process knows which models are present (model:getInstalled). Seed
  // the download map to 'ready' so the UI reflects them without a click.
  useEffect(() => readInstalledModels({ setInstalledState, setInstalledIds, setDownloads }), []);

  // ── Custom user-added models ───────────────────────────────────────────────
  const refreshCustom = useCallback(() => readCustomModels(setCustomModels), []);
  useEffect(() => { void refreshCustom(); }, [refreshCustom]);

  const addCustom = async (spec: { label?: string; source?: string; filePath?: string }) => {
    const r = await window.mnemo?.model?.addCustom?.(spec) as
      { success: boolean; model?: unknown; error?: string; errorCode?: string } | undefined;
    if (r?.success) {
      await refreshCustom();
      const id = (r.model as { id?: string } | undefined)?.id;
      if (id) selectLlm(id); // surface it (download control appears for the selected model)
    }
    return r ?? { success: false, error: 'IPC unavailable' };
  };
  /**
   * 2026-11-14, INT-15: the verdict is read and handed to the row, which says
   * what happened. The answer used to be dropped: a refusal and a success drew
   * the same screen. A model that is gone from the list is gone from the disk
   * map too, so no « downloaded » badge outlives it.
   */
  const removeCustom = async (id: string): Promise<{ success: boolean; error?: string; data?: { unloaded: boolean; file: 'deleted' | 'kept' | 'none'; freedBytes: number } }> => {
    const call = window.mnemo?.model?.removeCustom?.(id);
    if (!call) return { success: false, error: 'IPC unavailable' };
    const r = await withIpcTimeout(Promise.resolve(call), 'model.removeCustom');
    if (!r?.success) return { success: false, error: r?.error };
    setInstalledIds(prev => { const next = new Set(prev); next.delete(id); return next; });
    setDownloads(prev => { const next = { ...prev }; delete next[id]; return next; });
    // Main has dropped it: the row goes now and the list is re-read behind the
    // verdict (second pass, F8). Awaited, a read that never answered held the row
    // on « Deleting… » with main already done.
    setCustomModels(prev => prev.filter(m => m.value !== id));
    void refreshCustom();
    return { success: true, data: r.data };
  };
  // The row forgets « downloaded » only on a confirmed delete: a refused one
  // (model answering, file locked) leaves the file, so the badge stays true.
  const deleteModel = async (id: string) => {
    const call = window.mnemo?.model?.delete?.(id);
    if (!call) return { success: false, error: 'ERR_MODEL_DELETE_FAILED' };
    const r = await withIpcTimeout(call, 'model.delete');
    if (r.success) {
      setInstalledIds(prev => { const next = new Set(prev); next.delete(id); return next; });
      setDownloads(prev => { const next = { ...prev }; delete next[id]; return next; });
    }
    return r;
  };

  // Models considered present: on disk at mount + any that just finished downloading.
  const downloadedIds = useMemo(() => {
    const s = new Set(installedIds);
    for (const [id, d] of Object.entries(downloads)) if (d.status === 'ready') s.add(id);
    return s;
  }, [installedIds, downloads]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  async function download(id: string) {
    // 🎭 `null` until main reports a size: seeding 0 painted a bar parked at zero
    // for the seconds before the first progress event (doc 91 §7).
    setDownloads(p => ({ ...p, [id]: startingDownload() }));
    // The verdict is read: a refusal raised before the hub sends no progress
    // event, so without this the row swept forever (doc 76 §11.7). A success
    // is left to the progress listener above.
    const res = await window.mnemo?.model?.download(id) as { success?: boolean; error?: string } | undefined;
    setDownloads(p => {
      const next = settleDownload(p[id], res, 'keep');
      return next === p[id] || !next ? p : { ...p, [id]: next };
    });
  }

  function cancelDownload(id: string) {
    window.mnemo?.model?.cancelDownload(id);
    setDownloads(p => ({ ...p, [id]: { status: 'idle', progress: 0, speed: '', eta: '' } }));
  }

  const llmCloud = isCloudModel(llmModel);
  /**
   * The local model the chat answers with. Deleting it is said in the row's
   * confirmation (INT-14, 2026-11-14): the next question would otherwise find no
   * model. Read from main (second pass, F1): the page's pick is a draft until
   * saved, and the fallback is a setting main never reads. Undefined while main
   * has not answered, and the list then claims no deletion it cannot know.
   */
  const inUseIds = useMemo(
    () => (chatLocalId === undefined ? undefined : new Set<string>(chatLocalId ? [chatLocalId] : [])),
    [chatLocalId],
  );
  /** The added models as last read: a local id a save may send back is one of them, or the catalogue's. */
  const customIds = useMemo(() => new Set(customModels.map(m => m.value)), [customModels]);

  // Model list — contextual to embeddingMode, through the language view so the
  // ★ Recommended star and ordering follow the shell language.
  const langCatalog = embedCatalogForLang(lang);
  const localModels = langCatalog.filter(m => m.local);
  const cloudModels = langCatalog.filter(m => !m.local);
  const visibleModels = visibleModelsOf(embeddingMode, dimFilter, localModels, cloudModels);

  // API keys needed — based on embedding mode + LLM
  const vertexLlm = isVertexModel(llmModel);
  const neededKeys = neededKeysOf(embeddingMode, embedModel, llmModel, vertexLlm);

  // What the shared Vertex JSON actually serves. Must read BOTH the embedding mode
  // and the LLM — not the LLM alone. Vertex only vectorizes in cloud (with a Vertex
  // embed model) or hybrid mode; in local embedding mode it never does, so the
  // credential serves Intelligence only. The badge used to label it "Embedding"
  // whenever the key block appeared (cosmetic, but wrong).
  const vertexUsageLabel = vertexUsageLabelOf(embeddingMode, embedModel, vertexLlm, t);

  // UI model ids whose provider already has an encrypted key — drives the masked
  // "saved" state so the user knows the key is stored without it ever being re-sent.
  const storedKeyModels = useMemo(() => {
    const s = new Set<string>();
    for (const id of Object.keys(CLOUD_PROVIDERS)) {
      const prov = providerForUiModel(id);
      if (prov && storedKeyProviders.has(prov)) s.add(id);
    }
    return s;
  }, [storedKeyProviders]);

  /**
   * A key the Access tab asks for that is neither typed here nor stored already.
   * 🚨 Only once the key store has ANSWERED: before that (or when it cannot be
   * read) « stored » is unknown, and a dot would claim a key is missing that
   * may well be there.
   */
  const keyMissing = keyMissingOf(keyStoreRead, neededKeys, apiKeys, storedKeyModels);

  /**
   * @param afterSaved runs only once the config is REPORTED stored, never on a refusal.
   * @returns `true` once main reported the config stored, `false` on a refusal or
   *          no answer. The leave guard reads it (INT-02): only a stored page lets
   *          the person leave.
   */
  const doSave = (afterSaved?: () => void): Promise<boolean> => {
    // An embedder the page could not show and the person did not touch is LEFT
    // OUT of the payload: main merges a save into what runs, so it stays.
    const keepRunning = keepsRunningEmbedder();
    // Same rule for the answering route (INT-01): main keeps it when no `llmModel` comes.
    // A local id no row names is never sent either (second pass, F2): an added
    // model removed since, read back from main or from this page's blob, would
    // go down main's cloud branch and switch the chat to a provider nobody chose.
    const keepRunningLlm = !isSendableLlm(llmModel, customIds)
      || (runningLlmUnlistedRef.current && !llmTouchedRef.current);
    const cfg = {
      ...(keepRunning ? {} : {
        embeddingMode,
        embeddingStrategy: MODE_TO_KERNEL_STRATEGY[embeddingMode], // kernel compat
        embedModel, dimFilter,
        // [EMBED-WIRING] The embed engine reads dualEmbedding.primary, NOT embedModel/
        // embeddingMode — without this the UI choice never reached the engine (it kept
        // the default local e5, mismatching e.g. Vertex-indexed docs → broken RAG).
        dualEmbedding: resolveDualEmbedding(embeddingMode, embedModel, dimFilter),
      }),
      ...(keepRunningLlm ? {} : { llmModel }),
      llmFallback, llmFallbackModel,
      cloudModelOverrides: modelOverrides,
      // Sent on every save, because its PRESENCE is what lets the main process
      // clear it: an address that can only be replaced and never taken back
      // outlives the server it names (the [VERTEX-CLEAR] lesson).
      selfHostedBaseUrl,
      // Same rule: sent on every save so an emptied field deletes the window.
      selfHostedContextWindow,
      apiKeys,
    };
    // SECURITY: persist everything EXCEPT apiKeys to localStorage — the keys go to
    // the main process over IPC, which encrypts them at rest (keys.enc). Nothing
    // secret is written to the renderer store.
    const { apiKeys: _omitKeys, ...localCfg } = cfg;
    void _omitKeys;
    localStorage.setItem('mnemo:ai-config', JSON.stringify(localCfg));
    // [B4] The tick is drawn from the VERDICT, never before it. Until 2026-09-05
    // `model:saveConfig` returned `true` even when nothing had reached keys.enc,
    // and this function set `saved` synchronously — the person typed an API key,
    // saw "Saved ✓", and found it gone at the next launch. The handler now names
    // which of three refusals it was, and each gets its own sentence because each
    // has a different next step (a locked passphrase and a full disk are not
    // fixed by the same gesture).
    setKeySaveError(null);
    setShowEmbedWarning(false);
    // Bounded (rule 9): a save that never answers must end in the error line,
    // not in a button (« Save and re-index ») that did nothing visible.
    return withIpcTimeout(Promise.resolve(window.mnemo?.model?.saveConfig?.(cfg)), 'model.saveConfig')
      .then(res => {
        // Main applies the route before it answers about a key or the window:
        // whatever the verdict, it now answers with the page's model. A local one
        // is loaded, a cloud one leaves no local model in use (F1).
        if (res && !keepRunningLlm) setChatLocalId(isCloudModel(llmModel) ? null : llmModel);
        // A refused window is said in the place of the tick: the field the person
        // just typed was not saved, whatever else was.
        const windowLine = res?.windowRefused ? t('api.selfHosted.contextWindowNotSaved') : null;
        let stored = false;
        if (res && res.success === false) {
          const keyLine = t(KEY_STORE_ERROR_KEYS[res.error] ?? 'common.saveFailed');
          setKeySaveError(windowLine ? `${keyLine} ${windowLine}` : keyLine);
        } else if (windowLine) {
          setKeySaveError(windowLine);
        } else {
          stored = true;
          setSaved(true);
          if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
          savedTimerRef.current = setTimeout(() => setSaved(false), 2500);
          // Only a stored config is a saved one: the "unsaved" badge and the
          // embedding-change guard both read what the DISK holds, and until
          // 2026-09-08 they were cleared before the verdict came back.
          if (!keepRunning) savedEmbedSigRef.current = embedSig(embeddingMode, embedModel, dimFilter);
          // Main now runs what the page shows: a model switched elsewhere later
          // is followed again (INT-01).
          llmTouchedRef.current = false;
          overridesTouchedRef.current.clear();
          if (!keepRunningLlm) runningLlmUnlistedRef.current = false;
          setIsDirty(false);
          // Not called here: the guard still holds `dirty: true` until the next
          // commit, and a link opened now would ask to leave a saved page.
          if (afterSaved) { afterSavedRef.current = afterSaved; setStoredTick(n => n + 1); }
        }
        // Refresh masked key status so newly-entered keys show as "saved" — and
        // a refused one does NOT. Its own failure is not the save's.
        Promise.resolve(window.mnemo?.model?.getCloudKeyStatus?.())
          .then(st => { if (st) setStoredKeyProviders(new Set(st.providers ?? [])); })
          .catch(err => console.warn('[ApiSettings] key store status unreadable after a save:', err));
        return stored;
      })
      .catch(err => {
        // A rejection here is the config file itself not being written — a
        // different failure from the key one, and until now it drew the tick too.
        console.error('[ApiSettings] saveConfig failed:', err);
        setKeySaveError(t('common.saveFailed'));
        return false;
      });
  };

  // Guard: if the embedding model/mode/dimension changed vs the persisted config,
  // confirm first — the existing vault index becomes incompatible until re-vectorized.
  /** True while main runs an embedder the page cannot show and nobody picked another here. */
  const keepsRunningEmbedder = () => runningUnlistedRef.current && !embedTouchedRef.current;

  /** The embedder on screen differs from the one stored: a save must ask about the re-index first. */
  const embedChangePending = () => {
    const prev = savedEmbedSigRef.current;
    // Picking ANY model here while main runs one the page cannot show is a change.
    return !keepsRunningEmbedder()
      && (runningUnlistedRef.current || (prev !== null && embedSig(embeddingMode, embedModel, dimFilter) !== prev));
  };

  const save = () => {
    if (embedChangePending()) { setShowEmbedWarning(true); return; }
    void doSave();
  };

  /**
   * 2026-11-14, INT-02: leaving the page with unsaved changes asks first (the
   * rail, the ← button, the window's ✕, a deep link). A pasted key or a picked
   * model used to vanish without a word. « Save » in that question saves like
   * the page's own button: a changed embedder opens the re-index question here
   * and keeps the person on the page, never a silent switch on the way out.
   */
  const saveForLeave = (): Promise<boolean> => {
    if (embedChangePending()) { setShowEmbedWarning(true); return Promise.resolve(false); }
    return doSave();
  };
  useSettingsLeaveGuard(isDirty, saveForLeave);
  /**
   * 2026-11-14, INT-02: what follows a stored save runs here, AFTER the guard's
   * own effect has registered the clean page (effects run in declaration order).
   * Called straight from the save, « Save and re-index » opened its link while
   * the guard still said « unsaved »: the leave question came up over a saved
   * page, and its « Cancel » dropped the rebuild link. Keyed on a tick, not on
   * `isDirty`, so it also runs when the page was clean already.
   */
  useEffect(() => {
    const next = afterSavedRef.current;
    if (!next) return;
    afterSavedRef.current = null;
    next();
  }, [storedTick]);

  /**
   * Save, then open the rebuild the Vaults page already runs (stepper, errors,
   * one vault at a time). Opened on its CONFIRMATION, never started from here:
   * a rebuild re-reads every vault, and that is the person's click to give.
   */
  const saveAndReindex = () => { void doSave(() => openSettingsAt({ page: 'vaults', rebuildAll: true })); };

  // ── Render ─────────────────────────────────────────────────────────────────
  /**
   * 2026-11-14, video-gpu-tab-hides-local-model-gpu: the switch that puts local
   * models on the graphics card lives in Video › GPU, and nothing led there from
   * the local models. The label names that page and tab with their own rail and
   * tab words, so it cannot drift from them. Under the local models of BOTH
   * views (second pass): the logo view's local menu went without it. Only one
   * view is mounted at a time, so its test id stays unique.
   */
  const gpuLink = (
    <button
      type="button"
      data-testid="api-gpu-link"
      onClick={() => openSettingsAt({ page: 'video', tab: 'nvidia' })}
      style={{
        alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '6px',
        padding: '6px 10px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
      }}
    >
      <GlyphChip size={12} />
      {t('api.gpuLink', { page: t('nav.video'), tab: t('video.tab.nvidia') })}
    </button>
  );

  // The two views of the model card read the same page state.
  const viewCtx: ModelViewCtx = {
    t, llmModel, apiKeys, storedKeyModels, modelOverrides, setModelOverride_, selfHostedBaseUrl, setSelfHostedBaseUrl_,
    selfHostedContextWindow, setSelfHostedContextWindow_, setLlm_, setLlmFallback_, setKey_, downloadedIds, downloads,
    customModels, removeCustom, deleteModel, inUseIds, installedState, download, cancelDownload, addCustom, modelPrefill,
    setModelPrefill, gpuLink, llmCloud, llmFallback, llmFallbackModel, setLlmFallbackModel_, selectLlm, setCompact,
    localOpen, setLocalOpen,
  };

  /** The list / logos switch, on the model card's title line. */
  const viewSwitch = (
    <div style={{ display: 'flex', gap: '4px' }}>
      <button onClick={() => setCompact(false)} title={t('api.col02.view_list')} aria-label={t('api.col02.view_list')} aria-pressed={!llmCompact} style={segBtn(!llmCompact)}><List size={13} aria-hidden /></button>
      <button onClick={() => setCompact(true)} title={t('api.col02.view_compact')} aria-label={t('api.col02.view_compact')} aria-pressed={llmCompact} style={segBtn(llmCompact)}><LayoutGrid size={13} aria-hidden /></button>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* 2026-11-14, INT-06: the header stays in sight while the page scrolls.
          « Save » and « Unsaved » lived at the top only, and a provider set up at
          the foot of the long list gave no hint that the button was up there.
          The negative margins keep its place at rest; the padding gives it room
          once it is stuck to the top.
          Second pass: its ground is the raised panel (F4). Inside a Glass window
          --bg-panel is a 4 % wash, and the scrolling cards printed through the
          title and the button. A refused save is said in this block, under the
          button pressed (F5): in the flow below, the line sat above the screen
          once the page was scrolled, and nothing seemed to happen. */}
      <SaveHeader mode={mode} isDirty={isDirty} saved={saved} save={save} keySaveError={keySaveError} t={t} />

      {/* Degradation: OS key encryption unavailable — keys can't be stored securely.
          Above the tabs: it is about this machine, whichever tab is open. */}
      <KeyStoreNotes keyStoreSecure={keyStoreSecure} keyStorePlaintext={keyStorePlaintext} t={t} />

      <SettingsTabs
        tabs={API_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="api"
        label={t('api.tab.label')}
        tabLabel={id => t(`api.tab.${id}`)}
        icons={API_TAB_ICON}
        badges={keyMissing ? { keys: t('api.tab.keysMissing') } : undefined}
      />

      <SettingsTabPanel idPrefix="api" id="model" active={tab === 'model'}>
        <SettingsCard wide title={t('api.card.model')} aside={viewSwitch}>
          {/* "I have my own APIs" — an intelligence preference, so it lives with
              the intelligence settings. The quest HUD carries the same control,
              but the HUD retires; this is where the choice stays reachable. */}
          <div style={{
            padding: '9px 11px', borderRadius: '8px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          }}>
            <ByokDeclaration />
          </div>
          {llmCompact ? <CompactView {...viewCtx} /> : <FullView {...viewCtx} />}
        </SettingsCard>
        {/* The local model served to agents like Nod (doc 266). */}
        <LocalAgentsSection />
        {/* The rules the person taught the local brain (hermes/correctionJournal). */}
        <CorrectionsSection />
      </SettingsTabPanel>

      {/* The local model on the Intel NPU (doc 294); the tab exists on Windows only. */}
      <NpuTabPanel active={tab === 'npu'} />

      <SettingsTabPanel idPrefix="api" id="credits" active={tab === 'credits'}>
        {/* Mnemosyne OS credits: the balance, what a message costs per provider
            (read from the gate, shown before buying), and which companies may
            answer. Asked of the gate on the first visit only. */}
        {creditsVisited && (
          <>
            <SettingsCard title={t('api.creditsTab.balanceTitle')}><MnemoCreditsCard packs="always" /></SettingsCard>
            <SettingsCard wide title={t('api.creditsTab.pricesTitle')}><CreditPriceTable /></SettingsCard>
            <SettingsCard wide title={t('api.creditsTab.providersTitle')}><CreditProviderChoice /></SettingsCard>
          </>
        )}
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="api" id="memory" active={tab === 'memory'}>
        <SettingsCard title={t('api.col01.title')}>
          <ApiSettingsEmbeddingColumn
            embeddingMode={embeddingMode}
            setEmbeddingMode_={setEmbeddingMode_}
            embedModel={embedModel}
            setEmbed_={setEmbed_}
            dimFilter={dimFilter}
            setDimFilter_={setDimFilter_}
            localModels={localModels}
            cloudModels={cloudModels}
            visibleModels={visibleModels}
            downloads={downloads}
            download={download}
            cancelDownload={cancelDownload}
            t={t}
          />
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="api" id="keys" active={tab === 'keys'}>
        {/* Export / import of the keys under a passphrase (doc 155 §4). The first
            card of its tab: at the foot of the keys column nobody found it (field
            2026-10-14), and it is shown whatever the mode — the keys it carries
            outlive the mode chosen today. */}
        <SettingsCard title={t('api.keyTransfer.title')}><KeyTransferCard /></SettingsCard>
        <SettingsCard title={t('api.col03.title')}>
          <ApiSettingsKeysColumn
            neededKeys={neededKeys}
            apiKeys={apiKeys}
            setApiKeys={setApiKeys}
            setKey_={setKey_}
            markDirty={markDirty}
            vertexUsageLabel={vertexUsageLabel}
            t={t}
            mnemoCloud={isMnemoCloudModel(llmModel)}
          />
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="api" id="costs" active={tab === 'costs'}>
        {/* Where the credit goes, from the local journal. Read on the first visit
            only (rule 15): opening Settings must not read a journal nobody looks at. */}
        <SettingsCard wide title={t('api.card.costs')}>{costsVisited && <CallCostsPanel />}</SettingsCard>
      </SettingsTabPanel>

      {/* ── Embedding-change guard ────────────────────────────────────────────
          Changing the embedding model invalidates the existing vault index
          (different vector space, even at the same dimension) until everything is
          re-vectorized. Confirm before persisting so memory isn't silently broken.
          PORTALED to body: on the canvas plane, a transformed ancestor turns
          `position: fixed` into plane-relative placement (see CreateVaultModal). */}
      {createPortal(<AnimatePresence>
        {showEmbedWarning && (
          <EmbedWarning setShowEmbedWarning={setShowEmbedWarning} doSave={doSave} saveAndReindex={saveAndReindex} t={t} />
        )}
      </AnimatePresence>, document.body)}
    </div>
  );
}

// ── What the page does (called from its hooks, which stay in order above) ──

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;
type EmbedSig = (m: string, model: string, dim: number) => string;
type RemoveCustomResult = { success: boolean; error?: string; data?: { unloaded: boolean; file: 'deleted' | 'kept' | 'none'; freedBytes: number } };

/** Load config from localStorage on mount. */
function loadStoredBlob(d: {
  setEmbeddingMode: Setter<EmbeddingModeId>; setEmbed: Setter<string>; setDimFilter: Setter<number>;
  llmTouchedRef: MutableRefObject<boolean>; setLlm: Setter<string>; setModelOverrides: Setter<Record<string, string>>;
  setSelfHostedBaseUrl: Setter<string>; setSelfHostedContextWindow: Setter<string>; setLlmFallback: Setter<boolean>;
  setLlmFallbackModel: Setter<string>; savedEmbedSigRef: MutableRefObject<string | null>; embedSig: EmbedSig;
}): void {
  const {
    setEmbeddingMode, setEmbed, setDimFilter, llmTouchedRef, setLlm, setModelOverrides, setSelfHostedBaseUrl,
    setSelfHostedContextWindow, setLlmFallback, setLlmFallbackModel, savedEmbedSigRef, embedSig,
  } = d;
  try {
    const raw = localStorage.getItem('mnemo:ai-config');
    if (raw) {
      const cfg = JSON.parse(raw);
      if (cfg.embeddingMode)       setEmbeddingMode(cfg.embeddingMode as EmbeddingModeId);
      if (cfg.embedModel)          setEmbed(cfg.embedModel);
      if (cfg.dimFilter)           setDimFilter(cfg.dimFilter);
      // A model a deep link already picked (it ran first) is not replaced
      // by the stored one: that would undo the chat's « local model » door.
      if (cfg.llmModel && !llmTouchedRef.current) setLlm(cfg.llmModel);
      if (cfg.cloudModelOverrides) setModelOverrides(cfg.cloudModelOverrides);
      if (typeof cfg.selfHostedBaseUrl === 'string') setSelfHostedBaseUrl(cfg.selfHostedBaseUrl);
      if (typeof cfg.selfHostedContextWindow === 'string') setSelfHostedContextWindow(cfg.selfHostedContextWindow);
      if (cfg.llmFallback != null) setLlmFallback(cfg.llmFallback);
      if (cfg.llmFallbackModel)    setLlmFallbackModel(cfg.llmFallbackModel);
      // SECURITY: API keys are no longer kept in localStorage (cleartext at rest).
      // If an older build left them here, do NOT load them into state — scrub the
      // blob so the cleartext secret is removed from the renderer store too. Keys
      // now live encrypted in keys.enc; their masked status comes from the main
      // process via model.getCloudKeyStatus (effect below).
      if (cfg.apiKeys) {
        delete cfg.apiKeys;
        try { localStorage.setItem('mnemo:ai-config', JSON.stringify(cfg)); } catch { /* ignore */ }
      }
      // Remember the persisted embedding choice so we can warn on change.
      if (cfg.embedModel) {
        savedEmbedSigRef.current = embedSig(
          cfg.embeddingMode ?? 'local', cfg.embedModel, cfg.dimFilter ?? NATIVE_DIM,
        );
      }
    }
  } catch { /* ignore parse errors */ }
}

/** Their own server, the answering model and the embedder, from main; followed while the page is open. Returns the effect's cleanup. */
function followMainConfig(d: {
  setSelfHostedBaseUrl: Setter<string>; setSelfHostedContextWindow: Setter<string>;
  runningLlmUnlistedRef: MutableRefObject<boolean>; llmTouchedRef: MutableRefObject<boolean>; setLlm: Setter<string>;
  setChatLocalId: Setter<string | null | undefined>; setModelOverrides: Setter<Record<string, string>>;
  overridesTouchedRef: MutableRefObject<Set<string>>; runningUnlistedRef: MutableRefObject<boolean>;
  savedEmbedSigRef: MutableRefObject<string | null>; embedSig: EmbedSig; embedTouchedRef: MutableRefObject<boolean>;
  setEmbeddingMode: Setter<EmbeddingModeId>; setEmbed: Setter<string>; setDimFilter: Setter<number>;
}): () => void {
  const {
    setSelfHostedBaseUrl, setSelfHostedContextWindow, runningLlmUnlistedRef, llmTouchedRef, setLlm, setChatLocalId,
    setModelOverrides, overridesTouchedRef, runningUnlistedRef, savedEmbedSigRef, embedSig, embedTouchedRef,
    setEmbeddingMode, setEmbed, setDimFilter,
  } = d;
  let cancelled = false;
  /**
   * 2026-11-14, INT-01: the model that answers, from main. The chat pill, the
   * orb and the onboarding write main alone, so the blob above could name a
   * model nobody runs, and a Save made for the memory sent it back as the route.
   * The per-provider model choices come along: sent as `{}` they wiped the
   * self-hosted model main held (verification pass of 2026-11-14).
   */
  const applyRunningLlm = (cfg: unknown) => {
    const running = runningLlmFromConfig(cfg);
    runningLlmUnlistedRef.current = running.kind === 'unlisted';
    if (running.kind === 'row' && !llmTouchedRef.current) setLlm(running.id);
    // What main has loaded, whatever the page shows: the delete warning reads it.
    setChatLocalId(chatLocalModelFromConfig(cfg));
    const fromMain = overridesFromConfig(cfg);
    if (Object.keys(fromMain).length > 0) {
      setModelOverrides(prev => {
        const next = { ...prev, ...fromMain };
        // A model picked on this page meanwhile stays the person's.
        for (const id of overridesTouchedRef.current) {
          if (id in prev) next[id] = prev[id] as string;
        }
        return next;
      });
    }
  };
  // Bounded (rule 9): without an answer the page would show the wrong model and
  // the re-index guard would compare against nothing, without a word.
  withIpcTimeout(Promise.resolve(window.mnemo?.model?.getConfig?.()), 'model.getConfig').then((cfg) => {
    if (cancelled || !cfg) return;
    const cloud = (cfg as { cloud?: { provider?: unknown; baseUrl?: unknown; contextWindow?: unknown } }).cloud;
    if (typeof cloud?.baseUrl === 'string' && cloud.baseUrl.trim()) {
      const url = cloud.baseUrl.trim();
      setSelfHostedBaseUrl(prev => prev || url);
    }
    if (typeof cloud?.contextWindow === 'number') {
      const w = String(cloud.contextWindow);
      setSelfHostedContextWindow(prev => prev || w);
    }
    applyRunningLlm(cfg);
    // The embedder the engine RUNS, not what this page last wrote. It is also
    // what the re-index guard compares against, so a model chosen in
    // onboarding is guarded too (report of 2026-10-14).
    const block = (cfg as { dualEmbedding?: unknown }).dualEmbedding;
    const running = embedChoiceFromConfig(block);
    // 🚨 Main runs an embedder this catalogue does not list (an ollama-embed
    // model, an id from an older build). The page then shows its own default,
    // and a plain Save used to WRITE that default over it: the silent switch of
    // the 2026-10-14 report, by another door (verification pass of that day).
    runningUnlistedRef.current = !running && block != null;
    if (running) {
      savedEmbedSigRef.current = embedSig(running.mode, running.model, running.dims);
      if (!embedTouchedRef.current) {
        setEmbeddingMode(running.mode);
        setEmbed(running.model);
        setDimFilter(running.dims);
      }
    }
  }).catch((err) => {
    console.error('[ApiSettings] model config unreadable, the self-hosted address and the embedder stay as stored here:', err);
  });
  // A model switched elsewhere while this page is open is read again: the page
  // would otherwise save the previous one back. The chat pill says so in this
  // window (`mnemo:modelChanged`). Another window says so through main
  // (`model.onConfigChanged`): the capture browser's Route menu, a key import
  // (second pass, F3). Since doc 169 §11.7 main announces every route change
  // it writes, whichever window made it (the floating orb included); a
  // return to this window reads main again too.
  const onModelChanged = () => {
    withIpcTimeout(Promise.resolve(window.mnemo?.model?.getConfig?.()), 'model.getConfig').then((cfg) => {
      if (!cancelled && cfg) applyRunningLlm(cfg);
    }).catch((err) => {
      console.error('[ApiSettings] model config unreadable after a model change, the page keeps the model it shows:', err);
    });
  };
  window.addEventListener('mnemo:modelChanged', onModelChanged);
  window.addEventListener('focus', onModelChanged);
  const offMain = window.mnemo?.model?.onConfigChanged?.(onModelChanged);
  return () => {
    cancelled = true;
    window.removeEventListener('mnemo:modelChanged', onModelChanged);
    window.removeEventListener('focus', onModelChanged);
    offMain?.();
  };
}

/** Cloud key status (encrypted store); returns the effect's cleanup. */
function readKeyStore(d: {
  setKeyStoreRead: Setter<boolean>; setStoredKeyProviders: Setter<Set<string>>; setKeyStoreSecure: Setter<boolean>;
  setKeyStorePlaintext: Setter<boolean>; setApiKeys: Setter<Record<string, string>>;
}): () => void {
  const { setKeyStoreRead, setStoredKeyProviders, setKeyStoreSecure, setKeyStorePlaintext, setApiKeys } = d;
  let cancelled = false;
  withIpcTimeout(Promise.resolve(window.mnemo?.model?.getCloudKeyStatus?.()), 'model.getCloudKeyStatus').then(st => {
    if (cancelled || !st) return;
    setKeyStoreRead(true);
    setStoredKeyProviders(new Set(st.providers ?? []));
    setKeyStoreSecure(st.secure !== false);
    setKeyStorePlaintext(st.seal === 'plaintext');
    if (st.serviceAccountJsonPath) {
      setApiKeys(prev => ({ ...prev, 'vertex-shared': st.serviceAccountJsonPath as string }));
    }
  }).catch((err) => {
    // Status unavailable: the inputs show empty, and the Access dot stays
    // off (a store nobody read is not a missing key).
    console.warn('[ApiSettings] key store status unreadable:', err);
  });
  return () => { cancelled = true; };
}

/** Mode inference (cloud / local / hybrid). */
function inferMode(embeddingMode: EmbeddingModeId, llmModel: string, setMode: Setter<ModelMode>): void {
  const llmCloud = isCloudModel(llmModel);
  if (embeddingMode === 'hybrid')      setMode('hybrid');
  else if (embeddingMode === 'cloud' && llmCloud)  setMode('cloud');
  else if (embeddingMode === 'local' && !llmCloud) setMode('local');
  else setMode('hybrid');
}

/** Download progress listener; returns the effect's cleanup. */
function listenDownloadProgress(setDownloads: Setter<Record<string, DownloadState>>): () => void {
  const unsub = window.mnemo?.model?.onDownloadProgress?.((p: {
    modelId: string; status: string;
    bytesReceived: number; bytesTotal: number;
    speedBps: number; etaSeconds?: number;
    /** Sent by HuggingFaceHub beside `status: 'error'` — see DownloadState. */
    error?: string;
  }) => {
    setDownloads(prev => ({
      ...prev,
      [p.modelId]: {
        status:   p.status as DownloadState['status'],
        // 🎭 A size we were never told is `null`, not 0: the view then sweeps
        // instead of parking a bar at zero, which reads as "started and stuck"
        // rather than "downloading, length unknown" (doc 91 §7).
        progress: p.bytesTotal > 0 ? (p.bytesReceived / p.bytesTotal) * 100 : null,
        speed:    p.speedBps > 0 ? `${(p.speedBps / 1e6).toFixed(1)} MB/s` : '',
        eta:      (p.etaSeconds ?? 0) > 0 ? `${Math.ceil(p.etaSeconds ?? 0)}s` : '',
        // Carried, not dropped: without it the failure row can say that a
        // download failed and never why, which is the half the person needs.
        ...(typeof p.error === 'string' && p.error ? { error: p.error } : {}),
      },
    }));
  });
  return () => unsub?.();
}

/** Detect already-downloaded models on disk; returns the effect's cleanup. */
function readInstalledModels(d: {
  setInstalledState: Setter<'reading' | 'ok' | 'failed'>; setInstalledIds: Setter<Set<string>>; setDownloads: Setter<Record<string, DownloadState>>;
}): (() => void) | undefined {
  const { setInstalledState, setInstalledIds, setDownloads } = d;
  let cancelled = false;
  const listing = window.mnemo?.model?.getInstalled?.();
  if (!listing) { setInstalledState('failed'); return; }
  listing.then((list: unknown) => {
    if (cancelled) return;
    setInstalledState('ok');
    const ids = (Array.isArray(list) ? list : [])
      .map(m => (m as { id?: string })?.id)
      .filter((x): x is string => !!x);
    setInstalledIds(new Set(ids));
    setDownloads(prev => {
      const next = { ...prev };
      for (const id of ids) {
        if (next[id]?.status !== 'downloading') next[id] = { status: 'ready', progress: 100, speed: '', eta: '' };
      }
      return next;
    });
  }).catch((err: unknown) => {
    // Said, not swallowed: an unread list is an UNKNOWN, and the download
    // control says so instead of calling every model « not on this machine ».
    console.warn('[ApiSettings] installed models unreadable', err);
    if (!cancelled) setInstalledState('failed');
  });
  return () => { cancelled = true; };
}

/** Custom user-added models. */
async function readCustomModels(setCustomModels: Setter<CustomModelEntry[]>): Promise<void> {
  try {
    // Bounded (rule 9), like every other read of this page (second pass, F8).
    const list = await withIpcTimeout(Promise.resolve(window.mnemo?.model?.listCustom?.()), 'model.listCustom');
    const entries = (Array.isArray(list) ? list : []) as { id: string; label: string; hfRepo: string; sizeBytes?: number; localFilePath?: string }[];
    // The size and whose file it is ride along (INT-15, 2026-11-14): the row's
    // confirmation says what a removal deletes, and a .gguf the person brought
    // is never deleted by main, so it is never announced as deleted.
    const mapped: CustomModelEntry[] = entries.map(m => ({
      value: m.id, label: m.label, icon: '✦', description: m.hfRepo,
      ...(typeof m.sizeBytes === 'number' && m.sizeBytes > 0 ? { sizeBytes: m.sizeBytes } : {}),
      ...(m.localFilePath ? { userFile: true } : {}),
    }));
    setCustomModels(mapped);
  } catch (err) {
    // An unread list keeps the rows shown so far; said in the journal, never swallowed.
    console.warn('[ApiSettings] custom models unreadable:', err);
  }
}

/** Model list — contextual to embeddingMode. */
function visibleModelsOf<M extends { dims: number }>(embeddingMode: EmbeddingModeId, dimFilter: number, localModels: M[], cloudModels: M[]): M[] {
  return (
      embeddingMode === 'cloud'  ? cloudModels.filter(m => m.dims === dimFilter) :
      embeddingMode === 'hybrid' ? localModels.filter(m => m.dims === dimFilter) :
      /* local */                  localModels.filter(m => m.dims === dimFilter)
  );
}

/** API keys needed — based on embedding mode + LLM. */
function neededKeysOf(embeddingMode: EmbeddingModeId, embedModel: string, llmModel: string, vertexLlm: boolean): Set<string> {
  const neededKeys = new Set<string>();
  if (embeddingMode === 'cloud' || embeddingMode === 'hybrid') {
    const cloudEmbedModel = embeddingMode === 'cloud' ? embedModel : 'vertex-embed';
    if (isVertexModel(cloudEmbedModel)) neededKeys.add('vertex-shared');
    else if (cloudEmbedModel !== 'nomic-embed-v1.5') neededKeys.add(cloudEmbedModel);
  }
  // Mnemosyne Cloud is keyless (sovereign wallet + credit gate) — never ask for a key.
  // Self-hosted is left out for the same reason as Mnemosyne Cloud, by the opposite
  // fact: the gate holds the key, and their server usually has none. Its optional
  // key is entered next to the address it belongs to, in the accordion card.
  if (isCloudModel(llmModel) && !vertexLlm && !isMnemoCloudModel(llmModel) && !isSelfHostedModel(llmModel)) neededKeys.add(llmModel);
  if (vertexLlm) neededKeys.add('vertex-shared');
  return neededKeys;
}

/** What the shared Vertex JSON actually serves (see the note at its call). */
function vertexUsageLabelOf(embeddingMode: EmbeddingModeId, embedModel: string, vertexLlm: boolean, t: T): string {
  const vertexForEmbed =
    embeddingMode === 'hybrid' || (embeddingMode === 'cloud' && isVertexModel(embedModel));
  const vertexUsageLabel =
    vertexForEmbed && vertexLlm ? `${t('api.col03.usage_embedding')} + ${t('api.col02.title')}`
    : vertexForEmbed            ? t('api.col03.usage_embedding')
    : /* LLM only */             t('api.col02.title');
  return vertexUsageLabel;
}

/** A key the Access tab asks for that is neither typed here nor stored already (see the note at its call). */
function keyMissingOf(keyStoreRead: boolean, neededKeys: Set<string>, apiKeys: Record<string, string>, storedKeyModels: Set<string>): boolean {
  const keyMissing = keyStoreRead && [...neededKeys].some(k =>
    k === 'vertex-shared'
      ? !apiKeys['vertex-shared']
      : Boolean(CLOUD_PROVIDERS[k]) && !apiKeys[k]?.trim() && !storedKeyModels.has(k));
  return keyMissing;
}

// ── What the page draws ─────────────────────────────────────────────────────

/** What both views of the model card read. */
interface ModelViewCtx {
  t: T;
  llmModel: string;
  apiKeys: Record<string, string>;
  storedKeyModels: Set<string>;
  modelOverrides: Record<string, string>;
  setModelOverride_(id: string, v: string): void;
  selfHostedBaseUrl: string;
  setSelfHostedBaseUrl_(v: string): void;
  selfHostedContextWindow: string;
  setSelfHostedContextWindow_(v: string): void;
  setLlm_(v: string): void;
  setLlmFallback_(v: boolean): void;
  setKey_(id: string, v: string): void;
  downloadedIds: Set<string>;
  downloads: Record<string, DownloadState>;
  customModels: CustomModelEntry[];
  removeCustom(id: string): Promise<RemoveCustomResult>;
  deleteModel(id: string): Promise<{ success: boolean; error?: string }>;
  inUseIds: Set<string> | undefined;
  installedState: 'reading' | 'ok' | 'failed';
  download(id: string): Promise<void>;
  cancelDownload(id: string): void;
  addCustom(spec: { label?: string; source?: string; filePath?: string }): Promise<{ success: boolean; model?: unknown; error?: string; errorCode?: string }>;
  modelPrefill: { source: string; nonce: number } | null;
  setModelPrefill: Setter<{ source: string; nonce: number } | null>;
  gpuLink: ReactNode;
  llmCloud: boolean;
  llmFallback: boolean;
  llmFallbackModel: string;
  setLlmFallbackModel_(v: string): void;
  selectLlm(v: string): void;
  setCompact(v: boolean): void;
  localOpen: boolean;
  setLocalOpen: Setter<boolean>;
}

// Two columns side by side, Cloud | or | Local, folding to one under 760 px
// (`.settings-llm-split` in globals.css): the card is wide, a single column
// left half of it empty.
function FullView({
  t, llmModel, apiKeys, storedKeyModels, modelOverrides, setModelOverride_, selfHostedBaseUrl, setSelfHostedBaseUrl_,
  selfHostedContextWindow, setSelfHostedContextWindow_, setLlm_, setLlmFallback_, setKey_, downloadedIds, downloads,
  customModels, removeCustom, deleteModel, inUseIds, installedState, download, cancelDownload, addCustom, modelPrefill,
  setModelPrefill, gpuLink, llmCloud, llmFallback, llmFallbackModel, setLlmFallbackModel_,
}: ModelViewCtx) {
  return (
    <div className="settings-llm-split-wrap">
    <div className="settings-llm-split" data-testid="api-llm-split">
      <div className="settings-llm-split-col">
      <div style={{
        display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      }}>
        <span style={{ color: 'var(--text-secondary)' }}><GlyphCloud size={14} /></span>
        <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500 }}>{t('api.modes.cloud')}</span>
      </div>
      {/* Cloud accordion.
          Both this and the local section below used to be conditional —
          `{llmCloud && …}` here, `{!llmCloud && …}` there — which made the panel
          a one-way door in BOTH directions: pick a cloud model and the local list
          vanishes, pick a local one and the providers vanish. The only way back
          was the compact view, so "I want to run local only" read as "I have to
          delete my API keys". Local intelligence is not a fallback, it is a
          choice, and a choice has to stay visible next to its alternative. */}
      <LlmAccordion
        selectedModel={llmModel}
        apiKeys={apiKeys}
        storedKeys={storedKeyModels}
        modelOverrides={modelOverrides}
        onModelOverrideChange={setModelOverride_}
        selfHostedBaseUrl={selfHostedBaseUrl}
        onSelfHostedBaseUrlChange={setSelfHostedBaseUrl_}
        selfHostedContextWindow={selfHostedContextWindow}
        onSelfHostedContextWindowChange={setSelfHostedContextWindow_}
        onModelChange={v => { setLlm_(v); if (!isCloudModel(v)) setLlmFallback_(false); }}
        onKeyChange={(modelValue, key) => setKey_(modelValue, key)}
      />

      </div>

      {/* Cloud/Local separator: vertical between the columns, horizontal once folded. */}
      <div className="settings-llm-split-or">
        <div className="settings-llm-split-or-line" />
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('api.col02.or')}</span>
        <div className="settings-llm-split-or-line" />
      </div>

      <div className="settings-llm-split-col">
      {/* Local section */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px',
        background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)',
      }}>
        <span style={{ color: 'var(--accent-success-text)' }}><GlyphChip size={14} /></span>
        <span style={{ fontSize: '12px', color: 'var(--accent-success-text)', fontWeight: 500 }}>{t('api.col02.local')}</span>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '4px' }}>{t('api.col02.local_hint')}</span>
      </div>
      <LocalModelList selected={llmModel} onChange={v => setLlm_(v)} downloadedIds={downloadedIds} downloads={downloads} customModels={customModels} onRemoveCustom={removeCustom} onDeleteModel={deleteModel} inUseIds={inUseIds} presence={presenceOf(installedState)} renderAfterSelected={
        <DownloadControl modelId={llmModel} dl={downloads[llmModel]} onDownload={download} onCancel={cancelDownload} sizeLabel={localModelSizeLabel(llmModel)} presence={presenceOf(installedState)} />
      } />
      <AddCustomModelForm onAdd={addCustom} prefill={modelPrefill} onPrefillTaken={() => setModelPrefill(null)} />
      {gpuLink}

      {/* Local fallback toggle */}
      <AnimatePresence>
        {llmCloud && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
            <button
              role="switch"
              aria-checked={llmFallback}
              onClick={() => setLlmFallback_(!llmFallback)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
                padding: '8px 12px', borderRadius: '8px', cursor: 'pointer', textAlign: 'left' as const,
                background: llmFallback ? 'var(--accent-warning-bg)' : 'var(--bg-surface)',
                border: `1px solid ${llmFallback ? 'var(--accent-warning-border)' : 'var(--border-subtle)'}`,
                transition: 'all 150ms ease-out',
              }}
            >
              <span style={{ color: llmFallback ? 'var(--accent-warning-text)' : 'var(--text-muted)' }}><GlyphBolt size={13} /></span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '12px', color: llmFallback ? 'var(--accent-warning-text)' : 'var(--text-secondary)', fontWeight: llmFallback ? 500 : 400 }}>{t('api.col02.fallback_toggle')}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>{t('api.col02.fallback_hint')}</div>
              </div>
              {/* Decorative: the whole row is the button, so no nested button here. */}
              <HairlineToggleVisual on={llmFallback} />
            </button>

            <AnimatePresence>
              {llmFallback && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
                  <div style={{ marginTop: '6px', padding: '10px 12px', borderRadius: '8px', background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)' }}>
                    {/* No forced capitals (INT-17, 2026-11-14): the label reads as written. */}
                    <p style={{ fontSize: '12px', fontWeight: 500, color: 'var(--accent-warning-text)', marginBottom: '6px' }}>{t('api.col02.fallback_model_label')}</p>
                    {/* The add form belongs here too: this picker is where people
                        look for "use my own model", and it used to be the one place
                        that could list custom entries without being able to create one. */}
                    <LocalModelList selected={llmFallbackModel} onChange={v => setLlmFallbackModel_(v)} downloadedIds={downloadedIds} downloads={downloads} customModels={customModels} onRemoveCustom={removeCustom} onDeleteModel={deleteModel} inUseIds={inUseIds} presence={presenceOf(installedState)} renderAfterSelected={
                      <DownloadControl modelId={llmFallbackModel} dl={downloads[llmFallbackModel]} onDownload={download} onCancel={cancelDownload} sizeLabel={localModelSizeLabel(llmFallbackModel)} presence={presenceOf(installedState)} />
                    } />
                    <div style={{ marginTop: '8px' }}><AddCustomModelForm onAdd={addCustom} /></div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
    </div>
  );
}

function CompactView({
  t, llmModel, apiKeys, storedKeyModels, selectLlm, setCompact, localOpen, setLocalOpen, selfHostedBaseUrl, downloadedIds,
  downloads, customModels, removeCustom, deleteModel, inUseIds, installedState, download, cancelDownload, addCustom,
  modelPrefill, setModelPrefill, gpuLink,
}: ModelViewCtx) {
  return (
    <>
      <LlmCompactGrid
        selectedModel={llmModel}
        apiKeys={apiKeys}
        // A key saved in an earlier session is encrypted in keys.enc and
        // never comes back to the renderer, so `apiKeys` is empty at every
        // launch. Without this the grid drew six registered providers as
        // six greyed padlocked tiles asking for keys already given. The
        // value was already computed and already handed to the accordion
        // below; only the grid was left reading one source.
        storedKeys={storedKeyModels}
        onSelect={selectLlm}
        onRequestKey={v => { selectLlm(v); setCompact(false); }}
        onLocalClick={() => setLocalOpen(o => !o)}
        localOpen={localOpen}
        selfHostedBaseUrl={selfHostedBaseUrl}
      />
      {/* Local-models menu — downloaded models + download others */}
      <AnimatePresence>
        {localOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}
          >
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)' }}>
              <p style={{ fontSize: '12px', fontWeight: 500, color: 'var(--accent-success-text)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <GlyphChip size={12} /> {t('api.col02.local')} <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--text-muted)' }}>· {t('api.col02.local_hint')}</span>
              </p>
              <LocalModelList selected={llmModel} onChange={v => selectLlm(v)} downloadedIds={downloadedIds} downloads={downloads} customModels={customModels} onRemoveCustom={removeCustom} onDeleteModel={deleteModel} inUseIds={inUseIds} presence={presenceOf(installedState)} renderAfterSelected={
                <DownloadControl modelId={llmModel} dl={downloads[llmModel]} onDownload={download} onCancel={cancelDownload} sizeLabel={localModelSizeLabel(llmModel)} presence={presenceOf(installedState)} />
              } />
              <div style={{ marginTop: '8px' }}>
                <AddCustomModelForm onAdd={addCustom} prefill={modelPrefill} onPrefillTaken={() => setModelPrefill(null)} />
              </div>
              <div style={{ marginTop: '8px' }}>{gpuLink}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * The sticky header: the mode, « Unsaved », the save button and a refused
 * save's sentence (see the note where it is drawn).
 */
function SaveHeader({ mode, isDirty, saved, save, keySaveError, t }: {
  mode: ModelMode; isDirty: boolean; saved: boolean; save(): void; keySaveError: string | null; t: T;
}) {
  return (
    <div style={{
      position: 'sticky', top: 0, zIndex: 5,
      background: OPAQUE_PANEL_BG,
      margin: '-8px 0', padding: '8px 0',
      display: 'flex', flexDirection: 'column', gap: '12px',
    }}>
    <SettingsPageHeader
      title={t('api.title')}
      subtitle={t('api.subtitle')}
      actions={<>
        {/* The mode the three choices add up to, beside the button that stores them. */}
        <span title={t('api.active_mode')}><ModeBadge mode={mode} /></span>
        {isDirty && !saved && (
          <span style={{ fontSize: '11px', color: 'var(--accent-warning-text)', background: 'var(--accent-warning-bg)', padding: '3px 8px', borderRadius: '6px', border: '1px solid var(--accent-warning-border)' }}>
            ● {t('api.unsaved')}
          </span>
        )}
        <button onClick={save} style={{
          padding: '8px 20px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' as const,
          background: saved ? 'var(--accent-success-bg)' : isDirty ? 'var(--active-bg)' : 'var(--bg-surface)',
          border: `1px solid ${saved ? 'var(--accent-success-border)' : isDirty ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
          color: saved ? 'var(--accent-success-text)' : isDirty ? 'var(--text-primary)' : 'var(--text-muted)',
          transition: 'all 250ms ease-out',
        }}>
          {saved ? t('api.saved') : t('api.save')}
        </button>
      </>}
    />
    {/* [B4] A cloud key that did NOT reach keys.enc — the refusal's own sentence,
        in the place the tick would have been. Cleared at the next save. */}
    {keySaveError && (
      <div role="alert" data-testid="api-key-save-error" style={{
        padding: '10px 12px', borderRadius: '8px', fontSize: '11px', lineHeight: 1.5,
        background: 'var(--accent-error-bg)', border: '1px solid var(--accent-error-border)',
        color: 'var(--accent-error-text)',
        display: 'flex', alignItems: 'flex-start', gap: '8px',
      }}>
        <span style={{ marginTop: '2px' }}><GlyphWarning size={12} /></span>
        <span>{keySaveError}</span>
      </div>
    )}
    </div>
  );
}

/** The key store's degradations, above the tabs: they are about this machine. */
function KeyStoreNotes({ keyStoreSecure, keyStorePlaintext, t }: { keyStoreSecure: boolean; keyStorePlaintext: boolean; t: T }) {
  return (
    <>
      {!keyStoreSecure && (
        <div style={{
          padding: '10px 12px', borderRadius: '8px', fontSize: '11px', lineHeight: 1.5,
          background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
          color: 'var(--accent-warning-text)',
          display: 'flex', alignItems: 'flex-start', gap: '8px',
        }}>
          <span style={{ marginTop: '2px' }}><GlyphWarning size={12} /></span>
          <span>{t('api.keysInsecure')}</span>
        </div>
      )}
      {keyStoreSecure && keyStorePlaintext && (
        <div data-testid="api-keys-plaintext" style={{
          padding: '10px 12px', borderRadius: '8px', fontSize: '11px', lineHeight: 1.5,
          background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
          color: 'var(--accent-warning-text)',
          display: 'flex', alignItems: 'flex-start', gap: '8px',
        }}>
          <span style={{ marginTop: '2px' }}><GlyphWarning size={12} /></span>
          <span>{t('api.keysPlaintext')}</span>
        </div>
      )}
    </>
  );
}

/** The embedding-change question (see the note where it is portaled). */
function EmbedWarning({ setShowEmbedWarning, doSave, saveAndReindex, t }: {
  setShowEmbedWarning: Setter<boolean>; doSave(): Promise<boolean>; saveAndReindex(): void; t: T;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={() => setShowEmbedWarning(false)}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
      }}
    >
      <motion.div
        initial={{ scale: 0.94, y: 8 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.94, y: 8 }}
        onClick={e => e.stopPropagation()}
        role="alertdialog" aria-modal="true"
        style={{
          width: 'min(440px, 90vw)', padding: '22px',
          borderRadius: '14px', background: 'var(--bg-panel)',
          border: '1px solid var(--accent-warning-border)',
          boxShadow: '0 12px 48px rgba(0,0,0,0.4)',
          display: 'flex', flexDirection: 'column', gap: '14px',
        }}
      >
        <h3 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: 'var(--accent-warning-text)' }}><GlyphWarning size={14} /></span>{t('api.embedWarn.title')}
        </h3>
        <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {t('api.embedWarn.body')}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
          <button onClick={() => setShowEmbedWarning(false)} style={{
            padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          }}>
            {t('api.embedWarn.cancel')}
          </button>
          <button onClick={() => { void doSave(); }} style={{
            padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
            background: 'var(--bg-surface)', border: '1px solid var(--accent-warning-border)', color: 'var(--accent-warning-text)',
          }}>
            {t('api.embedWarn.confirm')}
          </button>
          <button onClick={saveAndReindex} style={{
            padding: '8px 16px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer', fontWeight: 600,
            background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)', color: 'var(--accent-warning-text)',
          }}>
            {t('api.embedWarn.confirmReindex')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
