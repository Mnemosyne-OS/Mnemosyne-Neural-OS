// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebSettings — configure the opt-in, sovereign web search backend.
 *
 * Two tiers, because this page serves two people:
 *  - SIMPLE (default) — the Hermes tile alone (one click, searches go to third
 *    parties, consent first), the status card, the master switch and Hermes' panel.
 *    Everything that decides answer QUALITY is preset to the values measured to
 *    work and is not shown; a wrong value there is invisible in the UI but ruins
 *    every answer, so it is not a casual choice.
 *  - ADVANCED (one disclosure) — the other providers (SearXNG: confidential, needs
 *    Docker; Jina: a free key) with their settings, the page reader, and the
 *    quality levers. It stays open while one of those providers is in use.
 *
 * This file owns STATE and IPC only; the three sections render it. See ./web/.
 *
 * @module settings/pages/WebSettings
 */
import { useState, useEffect, useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { ChevronDown } from 'lucide-react';
import { useI18n, translate } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { SettingsLoader } from '../SettingsLoader';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';
import { panelCard } from '../panelStyles';
import { WebStatusCard, type TestState } from './web/WebStatusCard';
import { SearxngPanel } from './web/SearxngPanel';
import { SEARXNG_CMD } from './web/searxngCommand';
import { DOCKER_REPOLL_MS, shouldRepollDocker, type DockerVerdict } from './web/dockerRecheck';
import { WebProSection } from './web/WebProSection';
import { WebProviderTiles } from './web/WebProviderTiles';
import { WebPageReaderChoice } from './web/WebPageReaderChoice';
import { HermesConsentDialog } from './web/HermesConsentDialog';
import { HermesPanel } from './web/HermesPanel';
import { ADVANCED_TILES, SIMPLE_TILES, isAdvancedOpen, isProviderReady, pickAction, type WebProviderId } from './web/webProviderModel';
import { RECOMMENDED, isOffRecommended } from './web/webProRecommended';
import { labelStyle, inputStyle, row, switchRow, hint } from './web/webStyles';
import { copyToClipboard } from '../../../utils/clipboard';

interface WebConfig {
  enabled: boolean;
  provider: WebProviderId;
  searxngUrl: string;
  maxResults: number;
  reformulate: boolean;
  depth: 'fast' | 'deep';
  strictRelevance: boolean;
  triggerWords: string[];
  jinaApiKey?: string;
  /** Stamped by main when the person agreed to third-party search via Hermes. */
  hermesConsentAt?: string | null;
  /** Who reads full pages; absent = Jina (the behaviour before the choice). */
  pageReader?: 'jina' | 'local';
}

/** A settings patch; `hermesConsent` is turned into a date by main. */
type WebPatch = Partial<Omit<WebConfig, 'hermesConsentAt'>> & { hermesConsent?: boolean };

/** Shipping defaults. The quality levers match {@link RECOMMENDED} by construction. */
const DEFAULTS: WebConfig = {
  enabled: false, provider: 'jina', searxngUrl: '', maxResults: 5,
  reformulate: RECOMMENDED.reformulate, depth: 'fast',
  strictRelevance: RECOMMENDED.strictRelevance, triggerWords: [],
};

export default function WebSettings() {
  const { t } = useI18n();
  const [cfg, setCfg] = useState<WebConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState(0);
  const [test, setTest] = useState<TestState>({ kind: 'idle' });
  const [copied, setCopied] = useState(false);
  const [showCmd, setShowCmd] = useState(false);
  /** Editable text for the trigger textarea; the config holds the parsed list. */
  const [triggersText, setTriggersText] = useState('');
  // Local SearXNG container — Docker availability, container state, live start phase.
  // 'unknown' until the probe answers (G11): the page used to START at 'ready',
  // so a Launch button was live before anyone had measured whether Docker
  // existed — same shape as web/WebStatusCard, which never guesses either.
  const [docker, setDocker] = useState<DockerVerdict>('unknown');
  const [container, setContainer] = useState<'absent' | 'stopped' | 'running'>('absent');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  // G24: the verdict is DATED and re-measured. `checkedAt` is the last probe
  // that ANSWERED (null until one has — no time is claimed before), `probing`
  // is whether one is in flight (the button is disabled, and no second probe
  // starts: the main-side probe is bounded at 15 s, two could overlap).
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const probeInFlight = useRef(false);
  // Pro mode is a view preference, not app state — it never leaves this machine.
  const [pro, setPro] = useState(() => localStorage.getItem('mnemo:web_pro_mode') === '1');
  /** Is Hermes installed here? null = not measured (yet). */
  const [hermesInstalled, setHermesInstalled] = useState<boolean | null>(null);
  /** The last Hermes probe did not answer — "checking" would be a lie from here on. */
  const [hermesProbeFailed, setHermesProbeFailed] = useState(false);
  const [askConsent, setAskConsent] = useState(false);
  const [switching, setSwitching] = useState(false);
  useEffect(() => { localStorage.setItem('mnemo:web_pro_mode', pro ? '1' : '0'); }, [pro]);

  /** A SearXNG phase code, in the user's language — or the code itself when the
   *  locale has no sentence for it, never the locale KEY. */
  const sayWebError = useCallback((code: string): string => {
    const key = `web.err_${code}`;
    const said = t(key);
    return said === key ? code : said;
  }, [t]);

  useEffect(() => loadConfig(setCfg, setTriggersText, setError), []);

  /** Put the page back on what main holds — after a refused or failed save,
   *  the optimistic value on screen is one main did not store. */
  const reloadConfig = useCallback(() => rereadConfig(setCfg), []);

  const persist = useCallback(
    (patch: WebPatch) => savePatch(patch, { setError, setCfg, setTest, setSavedAt }, reloadConfig, sayWebError),
    [reloadConfig, sayWebError],
  );

  /** Hermes install state — a file probe in main, cheap, read on mount and after an install. */
  const refreshHermes = useCallback(() => probeHermes(setHermesProbeFailed, setHermesInstalled), []);
  // Only the Hermes tile needs the answer — no probe for a Jina or SearXNG user.
  const isHermes = cfg?.provider === 'hermes';
  useEffect(() => { if (isHermes) void refreshHermes(); }, [isHermes, refreshHermes]);

  const pickProvider = useCallback(
    (picked: WebProviderId) => pickWith(cfg, picked, persist, setAskConsent, setSwitching),
    [cfg, persist],
  );

  /** Take the consent back. Main switches web search off in the same write
   *  and picks no other provider — the tile stays where the person left it. */
  const withdrawHermes = useCallback(async () => {
    setSwitching(true);
    try { await persist({ hermesConsent: false }); } finally { setSwitching(false); }
  }, [persist]);

  const confirmHermes = useCallback(async () => {
    setAskConsent(false);
    setSwitching(true);
    // "One click" means the web works after it: agreeing also switches web search on.
    try { await persist({ provider: 'hermes', hermesConsent: true, enabled: true }); } finally { setSwitching(false); }
  }, [persist]);

  const runTest = useCallback(() => testSearch(setTest), []);

  /**
   * Docker + container state. Runs on mount, every DOCKER_REPOLL_MS while the
   * verdict is not `ready`, and on the Recheck button. Never two at once.
   */
  const refreshContainer = useCallback(
    () => probeContainer(probeInFlight, { setProbing, setDocker, setContainer, setCheckedAt }),
    [],
  );

  useEffect(() => {
    if (cfg?.provider !== 'searxng') return;
    void refreshContainer();
  }, [cfg?.provider, refreshContainer]);

  // G24: a verdict measured once at mount is not a live verdict. While Docker
  // is not ready (the human is probably starting it right now) the page keeps
  // looking; once ready it rests, and the button remains. Cleared on unmount
  // and on every dependency change (rule 10).
  useEffect(
    () => dockerPoll(cfg?.provider, docker, busy, refreshContainer),
    [cfg?.provider, docker, busy, refreshContainer],
  );

  const startContainer = useCallback(
    () => startSearxng({ setBusy, setPhase, setError, setCfg, setContainer, setDocker }, runTest, refreshContainer, sayWebError),
    [refreshContainer, runTest, sayWebError],
  );

  const stopContainer = useCallback(() => stopSearxng({ setBusy, setError, setTest }, refreshContainer), [refreshContainer]);

  // 🪤 NOT `navigator.clipboard`: it rejects whenever this window lacks focus
  // and the button did nothing. The house helper tries the host first.
  /** The "copied" flash's timer, so it dies with the page (rule 10). */
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const copyCmd = useCallback(() => copyCommand(copiedTimer, setCopied, setError), []);

  if (!cfg) return <SettingsLoader label={t('common.loading')} />;

  // Is the selected provider actually usable? Jina needs a key, SearXNG an instance,
  // Hermes the person's agreement and an install.
  const ready = isProviderReady(cfg, hermesInstalled);
  const offRecommended = isOffRecommended(cfg.reformulate, cfg.strictRelevance);
  const advanced = isAdvancedOpen(cfg.provider, pro, cfg.enabled || ready);
  const view: WebView = {
    t, cfg, setCfg, switching, pickProvider, askConsent, setAskConsent, confirmHermes, hermesInstalled, hermesProbeFailed,
    refreshHermes, withdrawHermes, ready, advanced, test, runTest, persist, pro, setPro, offRecommended, docker, container, busy,
    phase, checkedAt, probing, refreshContainer, showCmd, setShowCmd, copied, copyCmd, startContainer, stopContainer, triggersText,
    setTriggersText,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SettingsPageHeader title={t('web.title')} subtitle={t('web.subtitle')} />

      {error && (
        <div style={{
          padding: '10px', borderRadius: '8px', fontSize: '12px', marginBottom: '18px',
          background: 'color-mix(in srgb, var(--accent-red, #ff1744) 10%, transparent)',
          border: '1px solid var(--accent-red, #ff1744)', color: 'var(--accent-red, #ff1744)',
        }}>
          {error}
        </div>
      )}

      {/* 2026-10-23, the shape of the other settings pages: the engine and its
          state side by side, the advanced fold on the whole row under them. */}
      {engineCards(view)}

      {advancedPanel(view)}

      {savedAt > 0 && !error && (
        <div style={{ fontSize: '11px', color: 'var(--accent-success-text, #34d399)', marginTop: '16px' }}>✓ {t('web.saved')}</div>
      )}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the two regions read. */
interface WebView {
  t: Translate;
  cfg: WebConfig; setCfg: Dispatch<SetStateAction<WebConfig | null>>;
  switching: boolean; pickProvider: (picked: WebProviderId) => Promise<void>;
  askConsent: boolean; setAskConsent: (v: boolean) => void; confirmHermes: () => Promise<void>;
  hermesInstalled: boolean | null; hermesProbeFailed: boolean; refreshHermes: () => Promise<void>; withdrawHermes: () => Promise<void>;
  ready: boolean; advanced: { open: boolean; forced: boolean }; test: TestState; runTest: () => Promise<void>;
  persist: (patch: WebPatch) => Promise<boolean>; pro: boolean; setPro: (v: boolean) => void; offRecommended: boolean;
  docker: DockerVerdict; container: 'absent' | 'stopped' | 'running'; busy: boolean; phase: string | null;
  checkedAt: number | null; probing: boolean; refreshContainer: () => Promise<void>;
  showCmd: boolean; setShowCmd: (v: boolean) => void; copied: boolean; copyCmd: () => void;
  startContainer: () => Promise<void>; stopContainer: () => Promise<void>;
  triggersText: string; setTriggersText: (v: string) => void;
}

/** Reads the saved config once; returns the cleanup that drops a late answer. */
function loadConfig(
  setCfg: Dispatch<SetStateAction<WebConfig | null>>,
  setTriggersText: (v: string) => void,
  setError: (v: string | null) => void,
): () => void {
  let alive = true;
  window.mnemo.web.getConfig()
    .then(r => {
      if (!alive) return;
      if (r?.success && r.data) {
        setCfg({ ...DEFAULTS, ...r.data });
        setTriggersText((r.data.triggerWords ?? []).join('\n'));
      } else {
        setCfg({ ...DEFAULTS });
        setError(r?.error ?? null);
      }
    })
    .catch(e => { if (alive) { setCfg({ ...DEFAULTS }); setError(String(e)); } });
  return () => { alive = false; };
}

/** Put the page back on what main holds — after a refused or failed save,
 *  the optimistic value on screen is one main did not store. */
async function rereadConfig(setCfg: Dispatch<SetStateAction<WebConfig | null>>): Promise<void> {
  try {
    const r = await window.mnemo.web.getConfig();
    if (r?.success && r.data) setCfg({ ...DEFAULTS, ...r.data });
  } catch (e) {
    console.warn('[WebSettings] config re-read failed:', e);
  }
}

/** What a save sets. */
interface SaveSink {
  setError: (v: string | null) => void;
  setCfg: Dispatch<SetStateAction<WebConfig | null>>;
  setTest: (v: TestState) => void;
  setSavedAt: (v: number) => void;
}

/** Saves a patch, optimistic first; main's answer is the truth, a refusal puts the page back. */
async function savePatch(
  patch: WebPatch,
  d: SaveSink,
  reloadConfig: () => Promise<void>,
  sayWebError: (code: string) => string,
): Promise<boolean> {
  const { setError, setCfg, setTest, setSavedAt } = d;
  setError(null);
  const visible: Partial<WebConfig> = { ...patch };
  delete (visible as { hermesConsent?: unknown }).hermesConsent;
  setCfg(prev => (prev ? { ...prev, ...visible } : prev));
  // Any change can invalidate the last verdict — never keep showing a stale green.
  setTest({ kind: 'idle' });
  try {
    const r = await window.mnemo.web.setConfig(patch);
    if (!r?.success) {
      setError(r?.error ? sayWebError(r.error) : translate('common.saveFailed'));
      await reloadConfig();
      return false;
    }
    // Main's answer is the truth: it stamps the consent date itself.
    if (r.data && typeof r.data === 'object') setCfg({ ...DEFAULTS, ...(r.data as Partial<WebConfig>) });
    setSavedAt(Date.now());
    return true;
  } catch (e) {
    setError(String(e));
    await reloadConfig();
    return false;
  }
}

/** Hermes install state — a file probe in main, cheap, read on mount and after an install. */
async function probeHermes(
  setHermesProbeFailed: (v: boolean) => void,
  setHermesInstalled: (v: boolean | null) => void,
): Promise<void> {
  setHermesProbeFailed(false);
  try {
    const r = await window.mnemo.hermes.status();
    const known = !!(r?.success && r.data);
    if (!known) console.warn('[WebSettings] Hermes status probe answered without data:', r?.error);
    setHermesInstalled(known ? !!r.data?.installed : null);
    setHermesProbeFailed(!known);
  } catch (e) {
    console.warn('[WebSettings] Hermes status probe failed:', e);
    setHermesInstalled(null);
    setHermesProbeFailed(true);
  }
}

/** A tile picked: nothing, the consent asked, or a switch. */
async function pickWith(
  cfg: WebConfig | null,
  picked: WebProviderId,
  persist: (patch: WebPatch) => Promise<boolean>,
  setAskConsent: (v: boolean) => void,
  setSwitching: (v: boolean) => void,
): Promise<void> {
  if (!cfg) return;
  const action = pickAction(cfg.provider, picked, cfg.hermesConsentAt);
  if (action === 'none') return;
  if (action === 'ask-consent') { setAskConsent(true); return; }
  setSwitching(true);
  try { await persist({ provider: picked }); } finally { setSwitching(false); }
}

/** One search through the configured provider; every outcome is a verdict. */
async function testSearch(setTest: (v: TestState) => void): Promise<void> {
  setTest({ kind: 'running' });
  try {
    const r = await window.mnemo.web.test();
    const d = r?.data;
    if (!r?.success || !d) {
      setTest({ kind: 'done', ok: false, relevant: false, ms: 0, count: 0, error: r?.error ?? 'test failed' });
      return;
    }
    setTest({ kind: 'done', ok: d.ok, relevant: d.relevant, ms: d.ms, count: d.count, sample: d.sample, error: d.error });
  } catch (e) {
    setTest({ kind: 'done', ok: false, relevant: false, ms: 0, count: 0, error: String(e) });
  }
}

/** What a container probe sets. */
interface ProbeSink {
  setProbing: (v: boolean) => void;
  setDocker: (v: DockerVerdict) => void;
  setContainer: (v: 'absent' | 'stopped' | 'running') => void;
  setCheckedAt: (v: number | null) => void;
}

/** Docker + container state. Never two at once. */
async function probeContainer(probeInFlight: MutableRefObject<boolean>, d: ProbeSink): Promise<void> {
  const { setProbing, setDocker, setContainer, setCheckedAt } = d;
  if (probeInFlight.current) return;
  probeInFlight.current = true;
  setProbing(true);
  try {
    const r = await window.mnemo.web.searxngStatus();
    if (r?.success && r.data) {
      setDocker(r.data.docker);
      setContainer(r.data.container);
      setCheckedAt(Date.now());
    }
  } catch (err) {
    // The state stays as it was — a probe that failed measured nothing, and
    // `checkedAt` keeps the stamp of the last probe that DID answer. Logged
    // (rule 7); the Launch button surfaces the real error on demand.
    console.warn('[WebSettings] SearXNG status probe failed:', err);
  } finally {
    probeInFlight.current = false;
    setProbing(false);
  }
}

/** Re-probes while Docker is not ready; returns the cleanup. */
function dockerPoll(
  provider: WebProviderId | undefined,
  docker: DockerVerdict,
  busy: boolean,
  refreshContainer: () => Promise<void>,
): (() => void) | undefined {
  if (provider !== 'searxng' || !shouldRepollDocker(docker, busy)) return undefined;
  const id = setInterval(() => { void refreshContainer(); }, DOCKER_REPOLL_MS);
  return () => clearInterval(id);
}

/** What a container start sets. */
interface StartSink {
  setBusy: (v: boolean) => void;
  setPhase: (v: string | null) => void;
  setError: (v: string | null) => void;
  setCfg: Dispatch<SetStateAction<WebConfig | null>>;
  setContainer: (v: 'absent' | 'stopped' | 'running') => void;
  setDocker: (v: DockerVerdict) => void;
}

/** Starts the local SearXNG container, its phases told as they come. */
async function startSearxng(
  d: StartSink,
  runTest: () => Promise<void>,
  refreshContainer: () => Promise<void>,
  sayWebError: (code: string) => string,
): Promise<void> {
  const { setBusy, setPhase, setError, setCfg, setContainer, setDocker } = d;
  setBusy(true);
  setPhase('checking');
  setError(null);
  const off = window.mnemo.web.onSearxngProgress(({ phase: p }) => setPhase(p));
  try {
    const r = await window.mnemo.web.searxngStart();
    const d = r?.data;
    if (d?.ok) {
      // Main persisted provider+URL and broadcast it; mirror it locally so the field
      // fills in without a round trip.
      setCfg(prev => (prev ? { ...prev, provider: 'searxng', searxngUrl: d.url } : prev));
      setContainer('running');
      await runTest();
    } else {
      // 🪤 `t()` returns the KEY for a missing entry, so `t(k) || d.error`
      // never fell back and an unlisted phase printed `web.err_SOMETHING`.
      setError(d?.error ? sayWebError(d.error) : (r?.error ?? translate('web.startFailed')));
      if (d?.docker) setDocker(d.docker);
      await refreshContainer();
    }
  } catch (e) {
    setError(String(e));
  } finally {
    off();
    setBusy(false);
    setPhase(null);
  }
}

/** Stops the local SearXNG container. */
async function stopSearxng(
  d: { setBusy: (v: boolean) => void; setError: (v: string | null) => void; setTest: (v: TestState) => void },
  refreshContainer: () => Promise<void>,
): Promise<void> {
  const { setBusy, setError, setTest } = d;
  setBusy(true);
  setError(null);
  try {
    const r = await window.mnemo.web.searxngStop();
    if (!r?.success || !r.data?.ok) setError(r?.data?.error ?? r?.error ?? translate('web.stopFailed'));
    setTest({ kind: 'idle' });   // a stopped instance can't still be "working"
    await refreshContainer();
  } catch (e) {
    setError(String(e));
  } finally {
    setBusy(false);
  }
}

/** Copies the docker command; a refusal is said. */
function copyCommand(
  copiedTimer: MutableRefObject<ReturnType<typeof setTimeout> | null>,
  setCopied: (v: boolean) => void,
  setError: (v: string | null) => void,
): void {
  void copyToClipboard(SEARXNG_CMD).then(ok => {
    if (!ok) { setError(translate('web.copyFailed')); return; }
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1800);
  });
}

/** The one-click engine and its state, side by side. */
function engineCards(view: WebView): JSX.Element {
  const { t, cfg, switching, pickProvider, askConsent, setAskConsent, confirmHermes, hermesInstalled, hermesProbeFailed, refreshHermes, withdrawHermes, ready, advanced, test, runTest, persist } = view;
  return (
    <div style={settingsCardGrid}>
    <SettingsCard title={t('web.simpleTitle')}>
    <WebProviderTiles
      ids={SIMPLE_TILES}
      title={t('web.simpleTitle')}
      provider={cfg.provider}
      onPick={p => { void pickProvider(p); }}
      busy={switching}
      hideTitle
    />

    {askConsent && (
      <HermesConsentDialog
        onCancel={() => setAskConsent(false)}
        onConfirm={() => { void confirmHermes(); }}
      />
    )}

    {cfg.provider === 'hermes' && (
      <HermesPanel
        installed={hermesInstalled}
        probeFailed={hermesProbeFailed}
        consentAt={cfg.hermesConsentAt}
        onRecheck={() => { void refreshHermes(); }}
        onWithdraw={() => { void withdrawHermes(); }}
        onAgree={() => setAskConsent(true)}
        busy={switching}
      />
    )}
    </SettingsCard>

    <SettingsCard title={t('web.card.status')}>
    {/* 2026-11-14 (WEB-1): with « Advanced mode » folded, the credential
        field « below » is hidden, so the hint names where the engines are
        instead (a fresh install sits on the unset Jina default). */}
    <WebStatusCard
      ready={ready}
      notReadyHintKey={cfg.provider === 'hermes'
        ? 'web.statusNotConfiguredHintHermes'
        : !advanced.open ? 'web.statusNotConfiguredHintPick' : undefined}
      enabled={cfg.enabled} test={test} onTest={runTest} />

    <div style={switchRow}>
      <div>
        <div style={labelStyle}>{t('web.enable')}</div>
        <div style={hint}>{t('web.enableHint')}</div>
      </div>
      <HairlineToggle on={cfg.enabled} onToggle={() => persist({ enabled: !cfg.enabled })} />
    </div>
    </SettingsCard>
    </div>
  );
}

/** The advanced fold: the other providers, the page reader, the quality levers. */
function advancedPanel(view: WebView): JSX.Element {
  const { t, cfg, setCfg, switching, pickProvider, advanced, persist, pro, setPro, offRecommended, docker, container, busy, phase, checkedAt, probing, refreshContainer, showCmd, setShowCmd, copied, copyCmd, startContainer, stopContainer, triggersText, setTriggersText } = view;
  return (
    <div style={panelCard}>

    {/* One disclosure for everything that is not the one-click route: the other
        providers, the page reader, the quality levers. It cannot close on the
        provider in use (isAdvancedOpen). */}
    <button
      type="button"
      onClick={() => { if (!advanced.forced) setPro(!pro); }}
      aria-expanded={advanced.open}
      disabled={advanced.forced}
      data-testid="web-advanced-toggle"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 4px', marginTop: '6px',
        background: 'transparent', border: 'none', color: 'var(--text-secondary)', textAlign: 'left',
        cursor: advanced.forced ? 'default' : 'pointer',
      }}
    >
      <ChevronDown size={15} style={{ transform: advanced.open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 12.5, fontWeight: 500 }}>{t('web.proMode')}</span>
        {!advanced.open && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('web.proModeSub')}</span>}
      </span>
      <span style={{ flex: 1 }} />
      {/* A degraded config must not hide behind a tidy collapsed panel. */}
      {!advanced.open && offRecommended && (
        <span style={{ fontSize: 10, color: 'var(--accent-orange, #f59e0b)' }}>{t('web.proModeTweaked')}</span>
      )}
    </button>

    {advanced.open && (
      <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
        <WebProviderTiles
          ids={ADVANCED_TILES}
          title={t('web.advancedTilesTitle')}
          provider={cfg.provider}
          onPick={p => { void pickProvider(p); }}
          busy={switching}
        />

        {/* Only the credential the ACTIVE provider needs — the other would be noise. */}
        {cfg.provider === 'jina' ? (
          <div style={row}>
            <label style={labelStyle}>{t('web.jinaKey')}</label>
            <input
              type="password"
              style={inputStyle}
              value={cfg.jinaApiKey ?? ''}
              placeholder="jina_…"
              onChange={e => setCfg({ ...cfg, jinaApiKey: e.target.value })}
              onBlur={e => persist({ jinaApiKey: e.target.value.trim() })}
            />
            <div style={hint}>
              {t('web.jinaKeyRequired')}{' '}
              <a href="https://jina.ai" target="_blank" rel="noreferrer" style={{ color: 'var(--accent-link, #4ea1ff)' }}>
                {t('web.jinaGetKey')}
              </a>
            </div>
          </div>
        ) : cfg.provider === 'searxng' && (
          <SearxngPanel
            url={cfg.searxngUrl}
            docker={docker}
            container={container}
            busy={busy}
            phase={phase}
            checkedAt={checkedAt}
            probing={probing}
            onRecheck={() => { void refreshContainer(); }}
            showCmd={showCmd}
            copied={copied}
            onUrlChange={v => setCfg({ ...cfg, searxngUrl: v })}
            onUrlCommit={v => persist({ searxngUrl: v })}
            onToggleCmd={() => setShowCmd(!showCmd)}
            onCopyCmd={copyCmd}
            onStart={startContainer}
            onStop={stopContainer}
            onSwitchToJina={() => persist({ provider: 'jina' })}
          />
        )}

        <WebPageReaderChoice
          reader={cfg.pageReader === 'local' ? 'local' : 'jina'}
          provider={cfg.provider}
          onChange={r => { void persist({ pageReader: r }); }}
          busy={switching}
        />

        <WebProSection
          reformulate={cfg.reformulate}
          strictRelevance={cfg.strictRelevance}
          depth={cfg.depth}
          maxResults={cfg.maxResults}
          triggersText={triggersText}
          onTriggersTextChange={setTriggersText}
          onPatch={persist}
        />
      </div>
    )}
    </div>
  );
}
