// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm — Onboarding: choose the LLM that powers the AI's reasoning.
 *
 * Redesigned for Infinity Edition:
 *  - Animated InfinityLogo
 *  - Clear separation between Local (Ollama) and Cloud modes via a 2-column selector
 *  - Cloud mode features a 4x2 grid of 8 providers (including MiniMax!) with official SVGs
 *  - Brighter headers clarifying that this is for reasoning and writing,
 *    not speech/voice (which is configured separately).
 *  - Voice synthesis note card reassuring the user.
 *  - State recovery: remembers and repopulates previously selected settings when going back.
 *  - API Key testing: validates cloud API keys before allowing the user to proceed.
 */
import { useState, useCallback, useMemo, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { motion } from 'framer-motion';
import { Building2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { OnboardingProfile } from '../Onboarding';
import { CLOUD_PROVIDERS, LLM_LOCAL_OPTIONS, isCloudModel, providerForUiModel, runnableLocalRows } from '../../settings/api/models.catalog';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { providerForModel } from '../../../../../shared/models/modelProviderMap';
import { cancelModel, enqueueModel, planDownloads, useModelQueue, type QueueRow } from '../modelDownloadQueue';
import { useQueueDownloads } from '../useQueueDownloads';
import { partitionLocalRows, fitsMachine } from '../../settings/api/localModelFilter';
import { useMachineRam } from '../../settings/api/useMachineRam';
import { useLocalServerRuns } from '../../settings/api/useLocalServerRuns';
import { DownloadControl } from '../../settings/api/EmbedModelList';
import HuggingFaceLink from '../HuggingFaceLink';
import { llmRepo } from '../modelSources';
import MnemoCreditPacks from './MnemoCreditPacks';
import { CreditPacksWhen } from '../../widgets/wallet/CreditPacks';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import {
  CLOUD_PROVIDERS_LIST, CLOUD_PROVIDER_MODELS, getProviderFromModel, type CloudProviderId,
} from './stepLlmCatalog';
import { ProviderLogo } from '../../settings/api/providerLogos';
import { SelfHostedCard } from '../../settings/api/SelfHostedCard';
import InfinityLogo from '../InfinityLogo';

interface Props {
  aiName: string;
  profile: Partial<OnboardingProfile>;
  onNext: (data: Partial<OnboardingProfile>) => void;
}

// Mode Selection — sponsored credits (mnemo) · BYOK cloud · 100% local · their own server
//
// The fourth one is doc 97's enterprise route, and until now it existed ONLY in
// Settings › Intelligence, at the bottom of the provider list. An organisation
// installing this met a first screen that offered nothing but somebody else's
// cloud, and could not reach its own server without finishing a setup that
// assumes the opposite. The route was built; the way in was not.
type LlmMode = 'mnemo' | 'cloud' | 'local' | 'selfhosted';

// 8 Cloud Providers Grid
// The provider line-up, each provider's models and the id→provider lookup live
// in ./stepLlmCatalog — a table that changes far more often than this step.

/**
 * The line under a refused test ping. A refusal for want of credit is NOT a
 * key problem: its English sentence ends « …or switch to your own API key »,
 * which the auth test would read as a bad key. Decided on the raw code first,
 * and said in the person's language.
 */
function failedTestLine(res: { error?: string; errorCode?: string }, t: (k: string) => string): string {
  const credit = creditRefusalOf(res.errorCode);
  if (credit) return t(credit === 'no_account' ? 'imageStudio.errCreditsNoAccount' : 'imageStudio.errCreditsOut');
  const isAuthError = res.errorCode === 'CLOUD_AUTH_FAILED' || /auth|key|unauthorized|permission/i.test(res.error || '');
  return isAuthError ? t('llm.invalidKey') : (res.error || t('llm.connectionError'));
}

export default function StepLlm({ aiName, profile, onNext }: Props) {
  const { t } = useI18n();
  // The same « for my machine » rule as Settings (cold verification T6): the
  // first screen offered a 16.5 GB model to an 8 GB laptop with no warning.
  const ramGb = useMachineRam();
  const serverRuns = useLocalServerRuns();
  const [showOtherLocal, setShowOtherLocal] = useState(false);
  const name = aiName || 'Mnemosyne';

  // Did they come through the enterprise door on screen one? That declaration is
  // the ONLY thing that moves the default rail: an organisation that said so is
  // not shown a sponsored cloud first. It never overrides a choice already made —
  // a returning user's own config wins, below.
  const cameThroughEnterpriseDoor = profile.enterprise === true;

  // State recovery logic: populate previously selected settings from parent profile
  // A fresh onboarding defaults to the sponsored 'mnemo' rail — zero key, zero setup,
  // the friction-free path for beta testers (credits are seeded from the beta license).
  // 🪤 'selfhosted' must be tested BEFORE isCloudModel, which answers true for it
  // on purpose (it goes over the network, so CloudRouter routes it). Without this
  // line first, coming back to this step with a self-hosted config would land on
  // the BYOK tab and getProviderFromModel would guess a provider nobody chose.
  const prevMode: LlmMode = prevModeOf(profile, cameThroughEnterpriseDoor);
  const isPrevCloud = prevMode === 'cloud';

  const [mode, setMode] = useState<LlmMode>(prevMode);
  const [activeCloudProvider, setActiveCloudProvider] = useState<CloudProviderId>(firstProviderOf(isPrevCloud, profile));
  const [selectedCloudModel, setSelectedCloudModel] = useState<string>(firstCloudModelOf(isPrevCloud, profile));
  const [apiKey, setApiKey] = useState<string>(firstApiKeyOf(isPrevCloud, profile));
  const [showKey, setShowKey]               = useState(false);
  // Providers whose key is already sealed on this machine (a replayed onboarding,
  // a reinstall over the same profile): the field may stay empty to keep it.
  const [storedKeyProviders, setStoredKeyProviders] = useState<Set<string>>(new Set());
  useEffect(() => readStoredKeyProviders(setStoredKeyProviders), []);
  const [localModel, setLocalModel]         = useState<string>(
    // No model picked for the person (Tony, 30/10): a preselected tile made the
    // first clicks act on a model nobody chose. Coming back keeps theirs.
    firstLocalModelOf(prevMode, profile)
  );

  // Their own server: three values we cannot guess and no default may invent.
  // The address is theirs, the model name is whatever THEY called it on their
  // machine (the catalogue-id-is-not-the-API-model trap), and the key is
  // optional because most servers on a private network have no auth at all.
  const [selfHostedUrl, setSelfHostedUrl]     = useState('');
  const [selfHostedModel, setSelfHostedModel] = useState('');
  const [selfHostedKey, setSelfHostedKey]     = useState('');

  // Coming back to this step after Continue: the profile only remembers the
  // route ('selfhosted'), and the address and model name live in main, where
  // Continue wrote them. Without this read the form reopened blank and Continue
  // named as missing what had just been saved. The key is NOT read back: left
  // blank, the next save keeps the stored one (same provider). A value typed
  // meanwhile is never overwritten.
  useEffect(() => readSavedSelfHosted(prevMode, profile.llmModel, setSelfHostedUrl, setSelfHostedModel),
    // Read once, for the route this step was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  // What is already on the disk, then the onboarding's shared queue (the
  // embedder of « La mémoire » may still be downloading: these wait behind it).
  const [installed, setInstalled]           = useState<string[]>([]);
  const queue                               = useModelQueue();
  const downloads                           = useQueueDownloads(queue, installed, t('onboarding.queue.waiting'));
  useEffect(() => readInstalledModels(setInstalled), []);
  const [testingKey, setTestingKey]         = useState(false);
  const [testError, setTestError]           = useState<string | null>(null);
  /**
   * The test ping was refused for want of Mnemosyne credit (read from the RAW
   * `errorCode`). Drawn only alongside `testError`, so every place that clears
   * the error hides the packs too; reset at each new Continue.
   */
  const [testCredit, setTestCredit]         = useState<CreditRefusal | null>(null);
  /**
   * [B4] The key was accepted by the provider but did NOT reach the encrypted
   * store — it works for this session only. Shown once, worded per refusal, and
   * the next press continues: someone on a machine with no keystore must still
   * be able to finish setup, they just must not be told the key was kept.
   */
  const [keyStoreWarning, setKeyStoreWarning] = useState<string | null>(null);

  /** Worded refusal for a `saveConfig` verdict, or null when the key was stored. */
  const keyStoreRefusal = (res: unknown): string | null => keyStoreRefusalOf(res, t);

  // What fits this machine first; the selected model always stays on screen.
  const localRows = useMemo(
    () => {
      const pinned = new Set([localModel]);
      // A server-only model is absent where llama-server would not run it (doc 76 §11.7).
      return partitionLocalRows({ rows: runnableLocalRows(LLM_LOCAL_OPTIONS, serverRuns, pinned), filter: 'fits', totalRamGb: ramGb ?? null, pinned });
    },
    [ramGb, localModel, serverRuns],
  );

  // Several local models may be picked; `localModel` is the one she thinks with.
  const [pickedLocal, setPickedLocal] = useState<string[]>(() => (localModel ? [localModel] : []));
  const makeMain = (id: string) => {
    setLocalModel(id);
    setPickedLocal(prev => (prev.includes(id) ? prev : [...prev, id]));
  };
  const togglePicked = (id: string) => {
    setPickedLocal(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      // Unpicking the main model hands the role to another picked one, or to none.
      if (id === localModel && !next.includes(id)) setLocalModel(next[0] ?? '');
      // The first box ticked with no main model yet makes it the main one.
      if (!localModel && next.includes(id)) setLocalModel(id);
      return next;
    });
  };
  // A model cancelled in the drawer leaves the selection too: its tile must not
  // stay ticked on a download nobody wants any more.
  const queuedBefore = useRef<Set<string>>(new Set());
  useEffect(() => {
    dropCancelledPicks({ queue, installed, localModel, queuedBefore, setPickedLocal, setLocalModel });
  }, [queue, installed, localModel]);

  /** Picked models first, in the order they were picked, then the rest. */
  const orderPicked = <T extends { value: unknown }>(rows: T[]): T[] => [
    ...pickedLocal.map(id => rows.find(r => r.value === id)).filter((r): r is T => !!r),
    ...rows.filter(r => !pickedLocal.includes(r.value as string)),
  ];
  const { toFetch, toFetchGb, toFetchKey } = fetchPlanOf(pickedLocal, downloads, mode);
  useEffect(() => {
    planPickedDownloads(toFetchKey);
  }, [toFetchKey]);

  // Download handlers for local models
  const download = useCallback((id: string) => enqueueLocal(id), []);

  const cancelDownload = useCallback((id: string) => cancelModel(id), []);

  // Validation
  const { isMnemo, isCloud, isSelfHosted, keepStoredKey, canProceed } = readinessOf({
    mode, selectedCloudModel, storedKeyProviders, apiKey, selfHostedUrl, selfHostedModel, downloads, localModel, testingKey,
  });

  const handleCloudProviderSelect = (provId: CloudProviderId) => {
    setActiveCloudProvider(provId);
    const firstModel = CLOUD_PROVIDER_MODELS[provId]?.[0]?.value || '';
    setSelectedCloudModel(firstModel);
    setApiKey('');
    setTestError(null);
    setShowKey(false);
  };

  const handleContinue = async () => {
    if (!canProceed) return;
    setTestError(null);
    setTestCredit(null);

    if (isSelfHosted) {
      // Persisted HERE rather than through the profile: the address and the model
      // name have no field in OnboardingProfile, and this is the only place that
      // holds them. The main process writes the address to `cloud.baseUrl` and
      // encrypts the key; the later profile save carries no selfHostedBaseUrl, so
      // it cannot clear what this call just stored.
      let verdict: unknown;
      try {
        verdict = await window.mnemo.model.saveConfig({
          llmModel: 'selfhosted',
          selfHostedBaseUrl: selfHostedUrl.trim(),
          cloudModelOverrides: { selfhosted: selfHostedModel.trim() },
          ...(selfHostedKey.trim() ? { apiKeys: { selfhosted: selfHostedKey.trim() } } : {}),
        });
      } catch {
        setTestError(t('llm.connectionError'));
        return;
      }
      const refusal = keyStoreRefusal(verdict);
      if (refusal && !keyStoreWarning) { setKeyStoreWarning(refusal); return; }
      // No ping: their server may sit behind a gateway that answers only the
      // chat path, and a probe we invented failing is not a reason to block
      // someone from finishing setup. The card's own Check is the test, and it
      // is theirs to run.
      onNext({ llmModel: 'selfhosted' } as Partial<OnboardingProfile>);
      return;
    }

    if (isCloud) {
      setTestingKey(true);
      let verdict: unknown;
      try {
        // 0. A typed key is asked of the provider BEFORE it is saved: a key the
        // provider refuses must never be sealed into keys.enc. Only a clear AUTH
        // answer stops here; an unsupported provider (Vertex's file, MiniMax) or an
        // unreachable one goes on to the ping below, which says its own error.
        if (!keepStoredKey) {
          const pre = await withIpcTimeout(
            Promise.resolve(window.mnemo.model.listCloudModels?.(providerForModel(selectedCloudModel), apiKey.trim())),
            'model.listCloudModels',
          ).catch((err: unknown) => { console.warn('[StepLlm] key pre-check did not answer:', err); return undefined; });
          if (pre && pre.success === false && pre.code === 'AUTH') {
            setTestError(t('llm.invalidKey'));
            setTestingKey(false);
            return;
          }
        }
        // 1. Temporarily save config to use the current model & key for connection testing
        // An empty field over a sealed key switches the route only: the key stays.
        verdict = await window.mnemo.model.saveConfig(keepStoredKey
          ? { llmModel: selectedCloudModel }
          : { llmModel: selectedCloudModel, apiKeys: { [selectedCloudModel]: apiKey.trim() } });

        // 2. Perform a tiny, fast inference call to test connection and key validity
        const res = (await window.mnemo.model.infer({
          prompt: 'ping',
          maxTokens: 1,
          disableRAG: true,
          forceMode: 'cloud', // force cloud path, bypassing any local fallbacks
        })) as { success?: boolean; error?: string; errorCode?: string } | undefined;

        if (res && res.success === false) {
          setTestCredit(creditRefusalOf(res.errorCode));
          setTestError(failedTestLine(res, t));
          setTestingKey(false);
          return;
        }
      } catch {
        setTestError(t('llm.connectionError'));
        setTestingKey(false);
        return;
      }
      setTestingKey(false);
      // The provider accepted the key; now, did the machine KEEP it? Asked after
      // the ping so the person reads one thing at a time.
      const refusal = keyStoreRefusal(verdict);
      if (refusal && !keyStoreWarning) { setKeyStoreWarning(refusal); return; }
    }

    onNext({
      llmModel:  isMnemo ? 'mnemo-cloud' : isCloud ? selectedCloudModel : localModel,
      llmApiKey: isCloud && !keepStoredKey ? apiKey.trim() : undefined,
    } as Partial<OnboardingProfile>);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', textAlign: 'center' }}>

      <StepHead name={name} cameThroughEnterpriseDoor={cameThroughEnterpriseDoor} t={t} />

      {/* ── Mode Switcher: sponsored credits · BYOK · local ──────────────────── */}
      <ModeSwitch mode={mode} setMode={setMode} setTestError={setTestError} t={t} />

      {/* ── Dynamic Content Section ─────────────────────────────────────────── */}
      <div style={{
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '12px',
        padding: '12px',
        textAlign: 'left',
        minHeight: '170px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-start',
        gap: '10px',
      }}>
        {isMnemo ? (
          <MnemoPanel name={name} t={t} />
        ) : isSelfHosted ? (
          /* THEIR OWN SERVER — the same card as Settings › Intelligence, one
             component in two homes rather than a second implementation that
             would drift. It carries its own Check button, which is the only
             verification anybody can run against a server we cannot reach. */
          <SelfHostedCard
            baseUrl={selfHostedUrl}
            onBaseUrlChange={setSelfHostedUrl}
            model={selfHostedModel}
            onModelChange={setSelfHostedModel}
            apiKey={selfHostedKey}
            onApiKeyChange={setSelfHostedKey}
            hasStoredKey={false}
            selected
            onSelect={() => { /* choosing the mode already selected this route */ }}
          />
        ) : isCloud ? (
          <CloudPanel
            activeCloudProvider={activeCloudProvider} handleCloudProviderSelect={handleCloudProviderSelect}
            selectedCloudModel={selectedCloudModel} setSelectedCloudModel={setSelectedCloudModel}
            apiKey={apiKey} setApiKey={setApiKey} showKey={showKey} setShowKey={setShowKey}
            setTestError={setTestError} setKeyStoreWarning={setKeyStoreWarning} keepStoredKey={keepStoredKey} t={t}
          />
        ) : (
          <LocalPanel
            ramGb={ramGb} showOtherLocal={showOtherLocal} setShowOtherLocal={setShowOtherLocal} localRows={localRows}
            orderPicked={orderPicked} localModel={localModel} pickedLocal={pickedLocal} downloads={downloads}
            makeMain={makeMain} togglePicked={togglePicked} cancelDownload={cancelDownload} download={download}
            toFetch={toFetch} toFetchGb={toFetchGb} t={t}
          />
        )}

        <TestNotes testError={testError} testCredit={testCredit} keyStoreWarning={keyStoreWarning} />
      </div>

      {/* ── Voice Synthesis info banner ─────────────────────────────────────── */}
      <div style={{
        padding: '8px 10px',
        borderRadius: '9px',
        background: 'var(--accent-info-bg, rgba(59,130,246,0.06))',
        border: '1px solid var(--accent-info-border, rgba(59,130,246,0.25))',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        textAlign: 'left',
      }}>
        <span style={{ fontSize: '15px' }}>🎙️</span>
        <p style={{
          fontSize: '9.5px', color: 'var(--text-secondary)',
          margin: 0, lineHeight: 1.35,
        }}>
          {t('llm.voiceNote')}
        </p>
      </div>

      {/* ── Continue — gradient ring pill ─────────────────────────────────────── */}
      <ContinueButton
        handleContinue={handleContinue} canProceed={canProceed} testingKey={testingKey}
        isSelfHosted={isSelfHosted} mode={mode} localModel={localModel} t={t}
      />

      {/* Optional like the other model steps: move on with no model chosen
          (one can be set later in Settings). Nothing is saved, no key kept. */}
      <button
        type="button"
        data-testid="llm-skip"
        onClick={() => onNext({})}
        disabled={testingKey}
        style={{
          alignSelf: 'center', padding: '4px 8px', background: 'none', border: 'none',
          cursor: testingKey ? 'not-allowed' : 'pointer',
          fontSize: '11px', color: 'var(--text-muted)',
          textDecoration: 'underline', textUnderlineOffset: 3,
        }}
      >
        {t('llm.skipForNow')}
      </button>

      {/* Spinner keyframes inline helper */}
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>

    </div>
  );
}

// ── What the step does (called from its hooks, which stay in order above) ───

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;
type Downloads = ReturnType<typeof useQueueDownloads>;
type LocalRow = (typeof LLM_LOCAL_OPTIONS)[number];

/**
 * State recovery logic: the rail the step opens on, from the parent profile.
 * A fresh onboarding defaults to the sponsored 'mnemo' rail — zero key, zero setup,
 * the friction-free path for beta testers (credits are seeded from the beta license).
 * 🪤 'selfhosted' must be tested BEFORE isCloudModel, which answers true for it
 * on purpose (it goes over the network, so CloudRouter routes it). Without this
 * line first, coming back to this step with a self-hosted config would land on
 * the BYOK tab and getProviderFromModel would guess a provider nobody chose.
 */
function prevModeOf(profile: Partial<OnboardingProfile>, cameThroughEnterpriseDoor: boolean): LlmMode {
  return profile.llmModel
    ? (profile.llmModel === 'mnemo-cloud'
        ? 'mnemo'
        : profile.llmModel === 'selfhosted'
          ? 'selfhosted'
          : isCloudModel(profile.llmModel) ? 'cloud' : 'local')
    // Local by default: Mnemosyne credits need a wallet and a purchase that a
    // fresh install has not made yet (Tony, 30/10), so they come last.
    : cameThroughEnterpriseDoor ? 'selfhosted' : 'local';
}

function firstProviderOf(isPrevCloud: boolean, profile: Partial<OnboardingProfile>): CloudProviderId {
  return isPrevCloud && profile.llmModel ? getProviderFromModel(profile.llmModel) : 'google';
}

function firstCloudModelOf(isPrevCloud: boolean, profile: Partial<OnboardingProfile>): string {
  return isPrevCloud && profile.llmModel ? profile.llmModel : 'gemini-2.5-pro';
}

function firstApiKeyOf(isPrevCloud: boolean, profile: Partial<OnboardingProfile>): string {
  return isPrevCloud && profile.llmApiKey ? profile.llmApiKey : '';
}

function firstLocalModelOf(prevMode: LlmMode, profile: Partial<OnboardingProfile>): string {
  return prevMode === 'local' && profile.llmModel ? profile.llmModel : '';
}

/** Providers whose key is already sealed on this machine; returns the effect's cleanup. */
function readStoredKeyProviders(setStoredKeyProviders: Setter<Set<string>>): () => void {
  let cancelled = false;
  withIpcTimeout(Promise.resolve(window.mnemo?.model?.getCloudKeyStatus?.()), 'model.getCloudKeyStatus')
    .then(st => { if (!cancelled && st) setStoredKeyProviders(new Set(st.providers ?? [])); })
    .catch(err => console.warn('[StepLlm] key store status unreadable, a key must be typed:', err));
  return () => { cancelled = true; };
}

/** The saved self-hosted route read back into a blank form; returns the effect's cleanup. */
function readSavedSelfHosted(
  prevMode: LlmMode, llmModel: string | undefined, setSelfHostedUrl: Setter<string>, setSelfHostedModel: Setter<string>,
): (() => void) | undefined {
  if (prevMode !== 'selfhosted' || llmModel !== 'selfhosted') return;
  let cancelled = false;
  Promise.resolve(window.mnemo?.model?.getConfig?.()).then((cfg) => {
    if (cancelled || !cfg) return;
    const c = cfg as { cloud?: { baseUrl?: unknown }; cloudModelOverrides?: Record<string, unknown> };
    const url = typeof c.cloud?.baseUrl === 'string' ? c.cloud.baseUrl : '';
    const name = typeof c.cloudModelOverrides?.selfhosted === 'string' ? c.cloudModelOverrides.selfhosted : '';
    if (url) setSelfHostedUrl(prev => prev || url);
    if (name) setSelfHostedModel(prev => prev || name);
  }).catch((err) => {
    console.error('[StepLlm] saved self-hosted route unreadable, the form stays blank:', err);
  });
  return () => { cancelled = true; };
}

/** The models already on the disk; returns the effect's cleanup. */
function readInstalledModels(setInstalled: Setter<string[]>): () => void {
  let cancelled = false;
  window.mnemo?.model?.getInstalled?.().then((list: unknown) => {
    if (cancelled) return;
    setInstalled((Array.isArray(list) ? list : []).map(m => (m as { id?: string })?.id).filter((x): x is string => !!x));
  }).catch((err: unknown) => console.error('[StepLlm] installed-model listing failed:', err));
  return () => { cancelled = true; };
}

/** Worded refusal for a `saveConfig` verdict, or null when the key was stored. */
function keyStoreRefusalOf(res: unknown, t: T): string | null {
  const r = res as { success?: boolean; error?: string } | undefined;
  if (!r || r.success !== false) return null;
  const key = ({
    KEYSTORE_UNAVAILABLE: 'api.keyStoreUnavailable',
    KEYSTORE_REFUSED:     'api.keyStoreRefused',
    DISK_WRITE_FAILED:    'api.keyStoreDiskFailed',
  } as Record<string, string>)[r.error ?? ''] ?? 'common.saveFailed';
  return t(key as Parameters<typeof t>[0]);
}

/** A model cancelled in the drawer leaves the selection too. */
function dropCancelledPicks(d: {
  queue: QueueRow[]; installed: string[]; localModel: string; queuedBefore: MutableRefObject<Set<string>>;
  setPickedLocal: Setter<string[]>; setLocalModel: Setter<string>;
}): void {
  const now = new Set(d.queue.map(r => r.id));
  const dropped = [...d.queuedBefore.current].filter(id => !now.has(id) && !d.installed.includes(id));
  d.queuedBefore.current = now;
  if (dropped.length === 0) return;
  d.setPickedLocal(prev => {
    const next = prev.filter(id => !dropped.includes(id));
    if (dropped.includes(d.localModel)) d.setLocalModel(next[0] ?? '');
    return next;
  });
}

/** The picked models not yet on the disk nor on their way, what they weigh, and the key the recap reads. */
function fetchPlanOf(pickedLocal: string[], downloads: Downloads, mode: LlmMode): { toFetch: string[]; toFetchGb: number; toFetchKey: string } {
  const toFetch = pickedLocal.filter(id => !downloads[id] || downloads[id]?.status === 'error');
  const toFetchGb = toFetch.reduce((sum, id) => sum + (LLM_LOCAL_OPTIONS.find(o => o.value === id)?.sizeGb ?? 0), 0);
  // The picks not fetched yet, for the recap before awakening.
  const toFetchKey = mode === 'local' ? toFetch.join('|') : '';
  return { toFetch, toFetchGb, toFetchKey };
}

function planPickedDownloads(toFetchKey: string): void {
  planDownloads('llm', toFetchKey ? toFetchKey.split('|').map(id => {
    const m = LLM_LOCAL_OPTIONS.find(o => o.value === id);
    return { id, label: m?.label ?? id, kind: 'llm' as const, sizeLabel: m ? `${m.sizeGb.toFixed(1)} GB` : undefined };
  }) : []);
}

function enqueueLocal(id: string): void {
  const m = LLM_LOCAL_OPTIONS.find(o => o.value === id);
  enqueueModel({ id, label: m?.label ?? id, kind: 'llm', sizeLabel: m ? `${m.sizeGb.toFixed(1)} GB` : undefined });
}

/** Validation: which rail is on, and whether Continue may move. */
function readinessOf(d: {
  mode: LlmMode; selectedCloudModel: string; storedKeyProviders: Set<string>; apiKey: string;
  selfHostedUrl: string; selfHostedModel: string; downloads: Downloads; localModel: string; testingKey: boolean;
}) {
  const { mode, selectedCloudModel, storedKeyProviders, apiKey, selfHostedUrl, selfHostedModel, downloads, localModel, testingKey } = d;
  const isMnemo = mode === 'mnemo';      // sponsored Mnemosyne Cloud — keyless
  const isCloud = mode === 'cloud';      // BYOK — user brings their own API key
  const isSelfHosted = mode === 'selfhosted'; // their machine, their model, their network
  const providerMeta = isCloud ? CLOUD_PROVIDERS[selectedCloudModel] : null;
  const storedProvider = isCloud ? providerForUiModel(selectedCloudModel) : undefined;
  const keepStoredKey = !!storedProvider && storedKeyProviders.has(storedProvider) && apiKey.trim() === '';
  const keyValid = !isCloud || providerMeta?.isJson || apiKey.trim().length > 6 || keepStoredKey;
  // The address and the model name are both required, and the key is NOT: a
  // server on a private network usually has no auth, and gating on a key would
  // make a working deployment look unsupported.
  const selfHostedReady = !isSelfHosted
    || (selfHostedUrl.trim().length > 0 && selfHostedModel.trim().length > 0);
  // Local: a model must be picked, nothing is chosen for the person.
  // Local: a model must be picked AND on its way (waiting, downloading or on the
  // disk), the same rule as the memory step: Download is the way on.
  const mainStatus = downloads[localModel]?.status;
  // A failed download lets the person through too (its reason and Retry are on
  // screen): offline, a step with no way on would hold the whole setup.
  const localReady = mode !== 'local' || (localModel !== '' && (mainStatus === 'downloading' || mainStatus === 'ready' || mainStatus === 'error'));
  const canProceed = (!isCloud || keyValid) && selfHostedReady && localReady && !testingKey;
  return { isMnemo, isCloud, isSelfHosted, keepStoredKey, canProceed };
}

// ── What the step draws ─────────────────────────────────────────────────────

/** The logo, the title, and the note left by the enterprise door of screen one. */
function StepHead({ name, cameThroughEnterpriseDoor, t }: { name: string; cameThroughEnterpriseDoor: boolean; t: T }) {
  return (
    <>
      {/* ── Logo ─────────────────────────────────────────────────────────────── */}
      <motion.div
        initial={{ scale: 0.75, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        style={{ display: 'flex', justifyContent: 'center' }}
      >
        <InfinityLogo size={40} />
      </motion.div>

      {/* ── Header ───────────────────────────────────────────────────────────── */}
      <div>
        <p style={{
          fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px',
        }}>
          {t('llm.eyebrow').replace('{name}', name)}
        </p>
        <h2 style={{
          fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px',
        }}>
          {t('llm.title').replace('{name}', name)}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('llm.subtitle')}
        </p>
      </div>

      {/* The other end of the welcome-screen door. Without this line, choosing
          "we run our own server" on screen one would change the default rail
          four steps later with nothing on screen saying why — a control whose
          effect is invisible reads as a control that did nothing. It also says
          the other three rails are still reachable, because the door narrows
          nothing. */}
      {cameThroughEnterpriseDoor && (
        <div
          data-testid="llm-enterprise-note"
          style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            padding: '7px 10px', borderRadius: '9px', textAlign: 'left',
            background: 'var(--accent-info-bg)',
            border: '1px solid var(--accent-info-border)',
          }}
        >
          <Building2 size={14} strokeWidth={1.6} color="var(--accent-info-text)" style={{ flexShrink: 0 }} aria-hidden />
          <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
            {t('llm.enterprise_note')}
          </span>
        </div>
      )}
    </>
  );
}

/** Sponsored credits · BYOK · local · their own server. */
function ModeSwitch({ mode, setMode, setTestError, t }: { mode: LlmMode; setMode: Setter<LlmMode>; setTestError: Setter<string | null>; t: T }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
      {([
        { id: 'local', icon: '🔒', label: t('llm.mode_local'), hint: t('llm.mode_local_hint') },
        { id: 'cloud', icon: '🔑', label: t('llm.mode_cloud'), hint: t('llm.mode_cloud_hint') },
        // Same ⌂ as the settings row, so the two homes of this route look like
        // one thing rather than two features that happen to overlap.
        { id: 'selfhosted', icon: '⌂', label: t('llm.mode_selfhosted'), hint: t('llm.mode_selfhosted_hint') },
        // Last: a fresh install has no wallet and no credit yet.
        { id: 'mnemo', icon: '∞',  label: t('llm.mode_mnemo'), hint: t('llm.mode_mnemo_hint') },
      ] as const).map(m => {
        const active = mode === m.id;
        return (
          <motion.button
            key={m.id}
            data-testid={`llm-mode-${m.id}`}
            onClick={() => { setMode(m.id); setTestError(null); }}
            whileTap={{ scale: 0.97 }}
            style={{
              padding: '9px 5px', borderRadius: '10px', cursor: 'pointer',
              textAlign: 'center',
              border: `1px solid ${active ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
              background: active ? 'var(--active-bg)' : 'var(--bg-surface)',
              boxShadow: active ? '0 0 0 1px var(--infinity-flow-a), 0 0 10px -3px var(--infinity-glow)' : 'none',
              transition: 'all 180ms ease-out',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px',
            }}
          >
            <span style={{ fontSize: '16px' }}>{m.icon}</span>
            <span style={{ fontSize: '11.5px', fontWeight: active ? 600 : 500, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              {m.label}
            </span>
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
              {m.hint}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

function MnemoPanel({ name, t }: { name: string; t: T }) {
  return (
    /* SPONSORED MNEMOSYNE CLOUD — keyless, credit-gated (Gemini Flash-Lite) */
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ fontSize: '22px', lineHeight: 1 }}>∞</span>
        <div style={{ textAlign: 'left' }}>
          <p style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--infinity-flow-a)', margin: 0 }}>
            {t('llm.mnemo_eyebrow')}
          </p>
          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', margin: '2px 0 0 0' }}>
            {t('llm.mnemo_heading')}
          </p>
        </div>
      </div>
      {/* Said big, first: no subscription, what is used is what is paid. */}
      <div data-testid="llm-mnemo-payg" style={{ padding: '8px 12px', borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, color: 'var(--accent-success-text)', background: 'var(--accent-success-bg)', border: '1px solid var(--accent-success-border)' }}>
        {t('llm.mnemoPayg')}
      </div>
      <p style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0, textAlign: 'left' }}>
        {t('llm.mnemo_body').replace('{name}', name)}
      </p>
      <MnemoCreditPacks />
    </div>
  );
}

interface CloudPanelProps {
  activeCloudProvider: CloudProviderId;
  handleCloudProviderSelect(provId: CloudProviderId): void;
  selectedCloudModel: string;
  setSelectedCloudModel: Setter<string>;
  apiKey: string;
  setApiKey: Setter<string>;
  showKey: boolean;
  setShowKey: Setter<boolean>;
  setTestError: Setter<string | null>;
  setKeyStoreWarning: Setter<string | null>;
  keepStoredKey: boolean;
  t: T;
}

function CloudPanel({
  activeCloudProvider, handleCloudProviderSelect, selectedCloudModel, setSelectedCloudModel,
  apiKey, setApiKey, showKey, setShowKey, setTestError, setKeyStoreWarning, keepStoredKey, t,
}: CloudPanelProps) {
  return (
    <>
      {/* 4x2 Grid of Cloud Providers */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <p style={{
          fontSize: '9px', fontWeight: 700, letterSpacing: '0.08em',
          textTransform: 'uppercase', color: 'var(--text-muted)', margin: 0,
        }}>
          {t('llm.cloudProvider')}
        </p>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '5px',
        }}>
          {CLOUD_PROVIDERS_LIST.map(p => {
            const isActive = activeCloudProvider === p.id;
            return <ProviderButton key={p.id} p={p} isActive={isActive} handleCloudProviderSelect={handleCloudProviderSelect} />;
          })}
        </div>
      </div>

      {/* Model Pills selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {(CLOUD_PROVIDER_MODELS[activeCloudProvider] || []).map(m => {
            const isActive = selectedCloudModel === m.value;
            return (
              <button
                key={m.value}
                onClick={() => { setSelectedCloudModel(m.value); setApiKey(''); setShowKey(false); setTestError(null); }}
                style={{
                  padding: '4px 8px',
                  borderRadius: '20px',
                  cursor: 'pointer',
                  fontSize: '10.5px',
                  fontWeight: isActive ? 600 : 400,
                  border: `1px solid ${isActive ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
                  background: isActive ? 'var(--active-bg)' : 'transparent',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                  boxShadow: isActive ? '0 0 0 1px var(--infinity-flow-a), 0 0 6px -2px var(--infinity-glow)' : 'none',
                  transition: 'all 160ms ease-out',
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>
        <p style={{ fontSize: '10px', color: 'var(--text-muted)', margin: '1px 0 0 0' }}>
          {(() => {
            const m = CLOUD_PROVIDER_MODELS[activeCloudProvider]?.find(x => x.value === selectedCloudModel);
            return m?.descriptionKey ? t(m.descriptionKey as Parameters<typeof t>[0]) : m?.description;
          })()}
        </p>
      </div>

      {/* Several keys: the chat's model switch lists every provider that has
          one, so the same question can be put to each (ChatModelPill). */}
      <span data-testid="llm-multikey-badge" style={{ alignSelf: 'flex-start', fontSize: '10.5px', fontWeight: 600, lineHeight: 1.4, padding: '5px 10px', borderRadius: '10px', textAlign: 'left', color: 'var(--accent-info-text)', background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)' }}>
        {t('llm.multiKeyBadge')}
      </span>

      {/* API key / JSON input */}
      <CloudKeyInput
        selectedCloudModel={selectedCloudModel} apiKey={apiKey} setApiKey={setApiKey} showKey={showKey} setShowKey={setShowKey}
        setTestError={setTestError} setKeyStoreWarning={setKeyStoreWarning} keepStoredKey={keepStoredKey} t={t}
      />
    </>
  );
}

function ProviderButton({ p, isActive, handleCloudProviderSelect }: {
  p: (typeof CLOUD_PROVIDERS_LIST)[number]; isActive: boolean; handleCloudProviderSelect(provId: CloudProviderId): void;
}) {
  return (
    <button
      onClick={() => handleCloudProviderSelect(p.id)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        padding: '6px 2px',
        borderRadius: '8px',
        cursor: 'pointer',
        background: isActive ? 'var(--active-bg)' : 'var(--bg-surface)',
        border: `1px solid ${isActive ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
        boxShadow: isActive ? '0 0 0 1px var(--infinity-flow-a), 0 0 8px -3px var(--infinity-glow)' : 'none',
        transition: 'all 180ms ease-out',
        filter: isActive ? 'none' : 'saturate(0) opacity(0.55)',
      }}
      onMouseEnter={e => {
        if (!isActive) {
          e.currentTarget.style.filter = 'none';
          e.currentTarget.style.borderColor = 'var(--border-focus)';
        }
      }}
      onMouseLeave={e => {
        if (!isActive) {
          e.currentTarget.style.filter = 'saturate(0) opacity(0.55)';
          e.currentTarget.style.borderColor = 'var(--border-subtle)';
        }
      }}
    >
      <ProviderLogo id={p.logoId} size={20} />
      <span style={{
        fontSize: '9px',
        fontWeight: isActive ? 600 : 500,
        color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
        maxWidth: '96%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}>
        {p.name}
      </span>
    </button>
  );
}

/** The key field, or the service account's file for Vertex; nothing for a model with no provider entry. */
function CloudKeyInput({
  selectedCloudModel, apiKey, setApiKey, showKey, setShowKey, setTestError, setKeyStoreWarning, keepStoredKey, t,
}: Omit<CloudPanelProps, 'activeCloudProvider' | 'handleCloudProviderSelect' | 'setSelectedCloudModel'>) {
  const prov = CLOUD_PROVIDERS[selectedCloudModel];
  if (!prov) return null;
  const isVertex = prov.isJson;
  return (
    <div style={{ position: 'relative', marginTop: '2px' }}>
      {isVertex ? (
        /* A service account is a FILE the user downloads from GCP, and
           what the router hands to google-auth is a `keyFile` PATH.
           This used to be a textarea whose placeholder invited the JSON
           CONTENT, so whatever was pasted got stored as if it were a
           path — a credential that could never work, and that still
           made Vertex look configured everywhere. Same file picker as
           Settings › Intelligence, which had it right all along. */
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <div style={{
            flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: '8px',
            fontSize: '11px', fontFamily: 'monospace',
            background: 'var(--bg-surface)',
            border: apiKey ? '1px solid var(--infinity-flow-a)' : '1px solid var(--border-subtle)',
            color: apiKey ? 'var(--text-secondary)' : 'var(--text-muted)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {apiKey || t('llm.vertexNoFile')}
          </div>
          <button
            onClick={async () => {
              const p = await window.mnemo?.dialog?.selectFile?.([{ name: 'JSON', extensions: ['json'] }]);
              if (p) { setApiKey(p); setTestError(null); }
            }}
            style={{
              padding: '7px 12px', borderRadius: '8px', flexShrink: 0,
              background: 'var(--bg-surface)', border: '1px solid var(--border-focus)',
              color: 'var(--text-secondary)', fontSize: '11px', cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {t('llm.vertexBrowse')}
          </button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={e => { setApiKey(e.target.value); setTestError(null); setKeyStoreWarning(null); }}
            placeholder={keepStoredKey
              ? t('llm.keySavedPlaceholder')
              : prov.prefix ? t('llm.keyPlaceholder', { prefix: prov.prefix }) : '••••••••••••••••'}
            style={{
              width: '100%', padding: '7px 38px 7px 10px',
              borderRadius: '8px',
              fontSize: '11px', fontFamily: 'monospace',
              background: 'var(--bg-surface)',
              border: apiKey ? '1px solid var(--infinity-flow-a)' : '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)', outline: 'none',
              boxSizing: 'border-box',
            }}
          />
          <button
            onClick={() => setShowKey(s => !s)}
            tabIndex={-1}
            style={{
              position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)', fontSize: '11px',
            }}
          >
            {showKey ? '🙈' : '👁️'}
          </button>
        </div>
      )}
    </div>
  );
}

interface LocalPanelProps {
  ramGb: number | null | undefined;
  showOtherLocal: boolean;
  setShowOtherLocal: Setter<boolean>;
  localRows: { shown: LocalRow[]; hidden: LocalRow[] };
  orderPicked<R extends { value: unknown }>(rows: R[]): R[];
  localModel: string;
  pickedLocal: string[];
  downloads: Downloads;
  makeMain(id: string): void;
  togglePicked(id: string): void;
  cancelDownload(id: string): void;
  download(id: string): void;
  toFetch: string[];
  toFetchGb: number;
  t: T;
}

function LocalPanel({
  ramGb, showOtherLocal, setShowOtherLocal, localRows, orderPicked, localModel, pickedLocal, downloads,
  makeMain, togglePicked, cancelDownload, download, toFetch, toFetchGb, t,
}: LocalPanelProps) {
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <p style={{
            fontSize: '9px', fontWeight: 700, letterSpacing: '0.08em',
            textTransform: 'uppercase', color: 'var(--text-muted)', margin: 0,
          }}>
            {t('llm.localTitle')}
          </p>
          <span style={{ fontSize: '9px', color: 'var(--accent-success-text, #22c55e)', fontWeight: 600 }}>
            {t('llm.localBadge')}
          </span>
        </div>

        {/* The models as tiles, several may be picked (Tony, 30/10): a click
            makes a model the one she thinks with (and picks it), the corner
            box adds or removes one more to download. Size on disk on each. */}
        {/* What this machine holds, said before the tiles it decides. */}
        {ramGb != null && (
          <p data-testid="llm-ram-line" style={{ fontSize: '10.5px', color: 'var(--text-secondary)', margin: 0, textAlign: 'left' }}>
            {t('llm.ramLine', { ram: Math.round(ramGb) })}
          </p>
        )}
        <div data-testid="llm-local-tiles" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '6px', maxHeight: '260px', overflowY: 'auto', paddingRight: 2 }}>
          {/* The picked ones first, in the order they were picked; the rest as the filter ranks them. */}
          {orderPicked(showOtherLocal ? [...localRows.shown, ...localRows.hidden] : localRows.shown).map(m => {
            return (
              <LocalTile
                key={m.value as string} m={m} localModel={localModel} pickedLocal={pickedLocal} ramGb={ramGb} downloads={downloads}
                makeMain={makeMain} togglePicked={togglePicked} cancelDownload={cancelDownload} t={t}
              />
            );
          })}
        </div>
        {localRows.hidden.length > 0 && (
          <button
            onClick={() => setShowOtherLocal(v => !v)}
            aria-expanded={showOtherLocal}
            style={{
              alignSelf: 'center', padding: '4px 10px', borderRadius: '20px', cursor: 'pointer', fontSize: '10.5px',
              border: '1px dashed var(--border-subtle)', background: 'transparent', color: 'var(--text-muted)',
            }}
          >
            {showOtherLocal ? t('api.localFilter.showLess') : t('api.localFilter.showMore', { n: localRows.hidden.length })}
          </button>
        )}

        <p style={{ fontSize: '10px', color: 'var(--text-muted)', margin: '1px 0' }}>
          {LLM_LOCAL_OPTIONS.find(m => m.value === localModel)?.description}
        </p>
        {pickedLocal.length > 1 && (
          <span data-testid="llm-picked-badge" style={{ alignSelf: 'flex-start', fontSize: '10.5px', fontWeight: 600, padding: '4px 10px', borderRadius: 999, color: 'var(--accent-info-text)', background: 'var(--accent-info-bg)', border: '1px solid var(--accent-info-border)' }}>
            {t('llm.pickedBadge', { count: pickedLocal.length })}
          </span>
        )}

        {/* A failed download says why, with its retry (the house control). */}
        {pickedLocal.filter(id => downloads[id]?.status === 'error').map(id => (
          <DownloadControl key={id} modelId={id} dl={downloads[id]} onDownload={download} onCancel={cancelDownload} />
        ))}

        {/* One button for the whole selection, with what it takes on the disk. */}
        <button
          type="button"
          data-testid="llm-download-picked"
          disabled={toFetch.length === 0}
          onClick={() => { for (const id of toFetch) void download(id); }}
          style={{
            marginTop: '2px', padding: '10px 14px', borderRadius: '10px', cursor: toFetch.length === 0 ? 'default' : 'pointer',
            fontSize: '12px', fontWeight: 600, color: toFetch.length === 0 ? 'var(--text-muted)' : 'var(--text-primary)',
            background: 'var(--bg-surface)', border: `1px solid ${toFetch.length === 0 ? 'var(--border-subtle)' : 'var(--infinity-flow-a)'}`,
          }}
        >
          {pickedLocal.length === 0
            ? t('llm.pickFirst')
            : toFetch.length === 0
            ? t('llm.pickedAllFetched')
            : t('llm.downloadPicked', { count: toFetch.length, size: toFetchGb.toFixed(1) })}
        </button>
      </div>
    </>
  );
}

function LocalTile({ m, localModel, pickedLocal, ramGb, downloads, makeMain, togglePicked, cancelDownload, t }: {
  m: LocalRow;
} & Pick<LocalPanelProps, 'localModel' | 'pickedLocal' | 'ramGb' | 'downloads' | 'makeMain' | 'togglePicked' | 'cancelDownload' | 't'>) {
  const id = m.value as string;
  const isMain = localModel === id;
  const isPicked = pickedLocal.includes(id);
  const tooHeavy = fitsMachine(m.minRamGb, ramGb ?? null) === false;
  const dl = downloads[id];
  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`llm-tile-${id}`}
      aria-pressed={isMain}
      onClick={() => makeMain(id)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); makeMain(id); } }}
      style={{
        position: 'relative', textAlign: 'left', padding: '8px 10px', borderRadius: '10px', cursor: 'pointer',
        border: `1px solid ${isMain ? 'var(--infinity-flow-a)' : isPicked ? 'var(--accent)' : 'var(--border-subtle)'}`,
        background: isMain || isPicked ? 'var(--active-bg)' : 'transparent',
        boxShadow: isMain ? '0 0 0 1px var(--infinity-flow-a), 0 0 8px -2px var(--infinity-glow)' : 'none',
        transition: 'all 160ms ease-out', display: 'flex', flexDirection: 'column', gap: '3px',
      }}
    >
      <input
        type="checkbox"
        checked={isPicked}
        aria-label={t('llm.pickModel', { name: m.label })}
        onClick={e => e.stopPropagation()}
        onChange={() => togglePicked(id)}
        style={{ position: 'absolute', top: 8, right: 8, accentColor: 'var(--accent)' }}
      />
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)', paddingRight: 18 }}>
        <span>{m.icon} {m.label}</span>
        {llmRepo(id) && <HuggingFaceLink repo={llmRepo(id) as string} size={14} />}
      </span>
      <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
        {t('llm.tileSize', { size: m.sizeGb.toFixed(1), ram: m.minRamGb })}
      </span>
      {isMain && <span style={{ fontSize: '9.5px', fontWeight: 700, color: 'var(--infinity-flow-a)' }}>★ {t('llm.mainModel')}</span>}
      {tooHeavy && <span style={{ fontSize: '9.5px', color: 'var(--accent-warning-text)' }}>{t('api.localFilter.tooHeavy')}</span>}
      {dl && (
        <span style={{ fontSize: '9.5px', color: dl.status === 'error' ? 'var(--accent-danger-text)' : 'var(--accent-success-text)' }}>
          {dl.status === 'ready' ? `✓ ${t('llm.tileReady')}` : dl.status === 'error' ? t('llm.tileFailed') : `↓ ${dl.progress != null ? Math.round(dl.progress) + ' %' : (dl.speed || '…')}`}
          {dl.status === 'downloading' && (
            <button type="button" onClick={e => { e.stopPropagation(); cancelDownload(id); }} style={{ marginLeft: 6, padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: '9.5px', color: 'var(--accent-danger-text)', textDecoration: 'underline' }}>
              {t('api.cancel')}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** The refused test, the packs when it was for want of credit, the key the machine did not keep. */
function TestNotes({ testError, testCredit, keyStoreWarning }: { testError: string | null; testCredit: CreditRefusal | null; keyStoreWarning: string | null }) {
  return (
    <>
      {/* API testing error indicator */}
      {testError && (
        <div style={{
          fontSize: '10px',
          color: 'var(--accent-error-text, #ef4444)',
          background: 'var(--accent-error-bg, rgba(239,68,68,0.06))',
          border: '1px solid var(--accent-error-border, rgba(239,68,68,0.25))',
          padding: '6px 8px',
          borderRadius: '6px',
          lineHeight: 1.35,
        }}>
          ⚠️ {testError}
        </div>
      )}
      {/* Nothing is bought during onboarding (MnemoCreditPacks, Tony
          30/10): the packs on sale, and the box that opens the Wallet
          once the board is up. */}
      <CreditPacksWhen when={[testError, testCredit]} testId="llm-test-credit-packs" style={{ textAlign: 'left' }}>
        <MnemoCreditPacks />
      </CreditPacksWhen>

      {/* [B4] The key works but was not kept — the refusal's own sentence. The
          button stays live: the next press continues. */}
      {keyStoreWarning && (
        <div data-testid="llm-keystore-warning" role="alert" style={{
          fontSize: '10px',
          color: 'var(--accent-warning-text)',
          background: 'var(--accent-warning-bg)',
          border: '1px solid var(--accent-warning-border)',
          padding: '6px 8px',
          borderRadius: '6px',
          lineHeight: 1.35,
          textAlign: 'left',
        }}>
          ⚠️ {keyStoreWarning}
        </div>
      )}
    </>
  );
}

function ContinueButton({ handleContinue, canProceed, testingKey, isSelfHosted, mode, localModel, t }: {
  handleContinue(): Promise<void>; canProceed: boolean; testingKey: boolean; isSelfHosted: boolean; mode: LlmMode; localModel: string; t: T;
}) {
  return (
    <motion.button
      data-testid="llm-continue"
      onClick={handleContinue}
      disabled={!canProceed}
      whileTap={canProceed ? { scale: 0.972 } : {}}
      style={{
        width: '100%', padding: '12px 24px', borderRadius: '50px',
        fontSize: '13px', fontWeight: 500, letterSpacing: '0.05em',
        cursor: canProceed ? 'pointer' : 'not-allowed',
        background: 'var(--bg-surface)', border: 'none',
        color: canProceed ? 'var(--text-primary)' : 'var(--text-secondary)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
        transition: 'color 220ms ease-out, box-shadow 300ms ease-out, opacity 220ms ease-out',
        boxShadow: canProceed
          ? '0 0 0 1.5px var(--infinity-flow-a), 0 0 32px -6px var(--infinity-glow), inset 0 0 24px -10px var(--infinity-glow)'
          : '0 0 0 1px var(--border-subtle)',
        opacity: canProceed ? 1 : 0.4,
      }}
    >
      {testingKey ? (
        <>
          <span className="spinner" style={{
            width: '12px', height: '12px',
            border: '2px solid var(--text-muted)',
            borderTopColor: 'var(--infinity-flow-a)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
            display: 'inline-block',
          }} />
          {t('llm.testing')}
        </>
      ) : !canProceed ? (
        /* Name what is actually missing. "API key required" under a
           self-hosted form sends someone hunting for a key that most of
           these servers do not even have. */
        isSelfHosted ? t('llm.selfHostedNeeded')
          : mode === 'local' ? (localModel ? t('llm.downloadMainFirst') : t('llm.pickFirst'))
          : t('llm.keyRequired')
      ) : (
        t('llm.continue')
      )}
      {!testingKey && (
        <motion.span
          animate={{ x: canProceed ? 0 : 0, opacity: canProceed ? 0.7 : 0.3 }}
          style={{ display: 'inline-block', fontSize: '14px' }}
        >
          →
        </motion.span>
      )}
    </motion.button>
  );
}
