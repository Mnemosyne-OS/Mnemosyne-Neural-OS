// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgentsSettings — Réglages › Agents (doc 133).
 *
 * The coding agents that run on the person's machines. Its first section is
 * herdr, the multiplexer that runs them: the app installs a pinned copy
 * itself (doc 133 lot 1b, Tony's decision of 2026-10-01, "like Hermes").
 * Its own page, like P2P, because it is a thing one names over the phone
 * ("Settings, then Agents").
 *
 * The install panel has a sentence for every state it can be in, and says
 * nothing it has not read: checking, unreadable (with a retry), no build for
 * this machine, installed (version and date), absent (one button), running
 * (step, a bar ONLY while bytes are counted, and a clock), stopped, failed
 * (a sentence for the codes we know, and the raw code beside it).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal, Plug, Network, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { BetaBadge } from '../BetaBadge';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { peekSettingsDeepLink, consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';
import { button, hint, panel } from './web/webStyles';
import MachinesSection from './agents/MachinesSection';
import RemoteAgentsSection from './agents/RemoteAgentsSection';
import { AgentConnectPanel } from '../../agentConnect/AgentConnectPanel';

/** The installer's state as the bridge types it. Derived, not named: the
 *  interface in global.d.ts sits outside `declare global` and is invisible here. */
type InstallState = NonNullable<Awaited<ReturnType<Window['mnemo']['herdr']['managedInstallStatus']>>['data']>;

const POLL_MS = 1_000;
const STAGES = ['download', 'verify', 'place', 'check'] as const;

/** The sentence key for a failure code main reported, or null for an unknown one. */
function failureKey(code: string): string | null {
  if (code === 'CHECKSUM_MISMATCH') return 'agents.failChecksum';
  if (code.startsWith('SIZE_MISMATCH')) return 'agents.failSize';
  if (code.startsWith('VERSION_') || code === 'EXE_MISSING_AFTER_UNPACK') return 'agents.failVersion';
  if (code.startsWith('DOWNLOAD_STALLED')) return 'agents.failStalled';
  if (code.startsWith('DOWNLOAD_HTTP_') || code === 'fetch failed') return 'agents.failDownload';
  if (code === 'UNSUPPORTED_PLATFORM') return 'agents.unsupported';
  return null;
}

type WatchState = NonNullable<Awaited<ReturnType<Window['mnemo']['herdr']['watchStatus']>>['data']>;

/** How often the page re-reads the watcher while it is open. */
const WATCH_POLL_MS = 3_000;

/**
 * What the watcher of the local herdr sees (doc 133 lot 2), and the button
 * that opens herdr in a terminal. herdr closed and herdr running each say
 * so; a watcher state that could not be read says nothing it did not read.
 */
function HerdrWatchRow(): JSX.Element {
  const { t } = useI18n();
  const [watch, setWatch] = useState<WatchState | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async () => {
    try {
      const r = await window.mnemo.herdr.watchStatus();
      if (aliveRef.current && r?.success && r.data) setWatch(r.data);
    } catch (e) {
      console.warn('[AgentsSettings] herdr watch status read failed:', e);
    }
  }, []);

  // Read now, then every few seconds while the page is open (rule 10).
  useEffect(() => {
    void read();
    const id = setInterval(() => { void read(); }, WATCH_POLL_MS);
    return () => clearInterval(id);
  }, [read]);

  const open = useCallback(async () => {
    setOpenError(null);
    setOpening(true);
    try {
      const r = await window.mnemo.herdr.openTerminal();
      if (aliveRef.current && !r?.success) setOpenError(r?.error ?? 'OPEN_FAILED');
    } catch (e) {
      if (aliveRef.current) setOpenError(String(e));
    } finally {
      if (aliveRef.current) setOpening(false);
    }
  }, []);

  const line = !watch ? null
    : watch.phase === 'watching' ? t('agents.watchOn', { n: watch.cards })
      : watch.phase === 'connecting' ? t('agents.watchConnecting')
        : watch.phase === 'server-down' ? downLine(watch.lastError, t)
          : null;

  return (
    <div style={{ marginTop: 12 }} data-testid="herdr-watch">
      {line && watch && <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid={`herdr-watch-${watch.phase}`}>{line}</div>}
      <button type="button" data-testid="herdr-open" disabled={opening} onClick={() => { void open(); }} style={{ ...button, padding: '5px 10px', fontSize: 11, marginTop: 8 }}>
        {t('agents.open')}
      </button>
      {openError && (
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="herdr-open-error">
          {t('agents.openFailed')} <code>{openError}</code>
        </div>
      )}
      {watch?.phase === 'watching' && <LaunchForm />}
    </div>
  );
}

/**
 * Why herdr is down, in the words of what failed (verification pass 05/10):
 * "it is closed, open it" only when herdr SAID it is not running. A status
 * that could not be read (antivirus, broken install) or a running server that
 * refuses the connection are other causes, and opening herdr does not fix them.
 */
function downLine(lastError: string | null, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (!lastError) return t('agents.watchDown');
  if (lastError.startsWith('STATUS_')) return t('agents.watchUnreadable', { error: lastError });
  return t('agents.watchRefused', { error: lastError });
}

/**
 * The agents offered in the picker: the common ones of herdr's list
 * (`HERDR_AGENT_KINDS` in main, which checks the choice again). The names are
 * products, the same in every language.
 */
const LAUNCH_KINDS: ReadonlyArray<{ kind: string; label: string }> = [
  { kind: 'claude', label: 'Claude Code' },
  { kind: 'codex', label: 'Codex' },
  { kind: 'gemini', label: 'Gemini CLI' },
  { kind: 'hermes', label: 'Hermes' },
  { kind: 'opencode', label: 'OpenCode' },
  { kind: 'copilot', label: 'GitHub Copilot CLI' },
  { kind: 'cursor', label: 'Cursor' },
  { kind: 'qwen', label: 'Qwen Code' },
];

/**
 * Start an agent in a folder (doc 133 lot 3d). One agent, one folder, one
 * button. The card appears on the board from herdr's own events; this form
 * only says whether herdr took the start, and why not.
 */
function LaunchForm(): JSX.Element {
  const { t } = useI18n();
  const [kind, setKind] = useState('claude');
  const [cwd, setCwd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: true; name: string } | { ok: false; code: string } | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const pick = useCallback(async () => {
    try {
      const dir = await window.mnemo.dialog.selectFolder({ title: t('agents.launchPick') });
      if (aliveRef.current && dir) { setCwd(dir); setResult(null); }
    } catch (e) {
      console.warn('[AgentsSettings] folder picker failed:', e);
    }
  }, [t]);

  const go = useCallback(async () => {
    if (!cwd || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await window.mnemo.herdr.launch({ kind, cwd });
      if (!aliveRef.current) return;
      setResult(r?.success && r.data ? { ok: true, name: r.data.name } : { ok: false, code: r?.error ?? 'LAUNCH_FAILED' });
    } catch (e) {
      if (aliveRef.current) setResult({ ok: false, code: String(e) });
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [kind, cwd, busy]);

  const failure = result && !result.ok
    ? (result.code === 'NOT_A_FOLDER' ? t('agents.launchNotAFolder') : t('agents.launchFailed'))
    : null;

  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }} data-testid="herdr-launch">
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('agents.launchTitle')}</div>
      <div style={{ ...hint, marginTop: 4 }}>{t('agents.launchHint')}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
        <label style={{ ...hint, display: 'flex', alignItems: 'center', gap: 6 }}>
          {t('agents.launchKind')}
          <select data-testid="herdr-launch-kind" value={kind} onChange={(e) => setKind(e.target.value)}
            style={{ fontSize: 11.5, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-panel)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
            {LAUNCH_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
        </label>
        <button type="button" data-testid="herdr-launch-pick" onClick={() => { void pick(); }} style={{ ...button, padding: '5px 10px', fontSize: 11 }}>
          {t('agents.launchPick')}
        </button>
      </div>
      <div style={{ ...hint, marginTop: 6 }} data-testid="herdr-launch-folder">
        <span style={{ marginRight: 6 }}>{t('agents.launchFolder')}</span>
        {cwd ? <code style={{ wordBreak: 'break-all' }}>{cwd}</code> : t('agents.launchNoFolder')}
      </div>
      <button type="button" data-testid="herdr-launch-go" disabled={!cwd || busy} onClick={() => { void go(); }} style={{ ...button, marginTop: 8 }}>
        {busy ? t('agents.launchStarting') : t('agents.launchGo')}
      </button>
      {result?.ok && (
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--accent-success-text)' }} data-testid="herdr-launch-ok">
          {t('agents.launchOk', { name: result.name })}
        </div>
      )}
      {failure && result && !result.ok && (
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="herdr-launch-error">
          {failure} <code>{result.code}</code>
        </div>
      )}
    </div>
  );
}

function HerdrSection(): JSX.Element {
  const { t, lang } = useI18n();
  const [state, setState] = useState<InstallState | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async () => {
    try {
      const r = await window.mnemo.herdr.managedInstallStatus();
      if (!aliveRef.current) return;
      if (!r?.success || !r.data) { setReadFailed(true); return; }
      setReadFailed(false);
      setState(r.data);
      setNow(Date.now());
      if (!r.data.running && r.data.error) setError(r.data.error);
    } catch (e) {
      console.warn('[AgentsSettings] herdr status read failed:', e);
      if (aliveRef.current) setReadFailed(true);
    }
  }, []);

  useEffect(() => { void read(); }, [read]);

  // Poll while a job runs; the same tick moves the clock. Cleared on stop and unmount (rule 10).
  const running = state?.running === true;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => { void read(); }, POLL_MS);
    return () => clearInterval(id);
  }, [running, read]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const r = await window.mnemo.herdr.managedInstall();
      if (!aliveRef.current) return;
      if (!r?.success) { setError(r?.error ?? 'INSTALL_REFUSED'); return; }
      if (r.data) setState(r.data);
      setNow(Date.now());
    } catch (e) {
      if (aliveRef.current) setError(String(e));
    }
  }, []);

  const stop = useCallback(async () => {
    try {
      await window.mnemo.herdr.managedInstallCancel();
    } catch (e) {
      console.warn('[AgentsSettings] herdr cancel failed:', e);
    }
    void read();
  }, [read]);

  const header = (
    <>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>herdr</div>
      <div style={{ ...hint, marginTop: 4 }}>{t('agents.herdrWhat')}</div>
    </>
  );
  // Doc 133 §7 decision 5 is still open; until then the screen says what herdr does on the network.
  const footer = (
    <>
      <div style={{ ...hint, marginTop: 10 }}>{t('agents.license')}</div>
      <div style={{ ...hint, marginTop: 4 }} data-testid="herdr-network">{t('agents.network')}</div>
    </>
  );

  if (!state) {
    return (
      <div style={panel} data-testid={readFailed ? 'herdr-read-failed' : 'herdr-checking'}>
        {header}
        <div style={{ ...hint, marginTop: 10 }}>{readFailed ? t('agents.statusFailed') : t('agents.checking')}</div>
        {readFailed && (
          <button type="button" onClick={() => { void read(); }} style={{ ...button, padding: '5px 10px', fontSize: 11, marginTop: 8 }}>
            {t('agents.retry')}
          </button>
        )}
      </div>
    );
  }

  if (state.installed && !running) {
    const ms = Date.parse(state.installed.installedAt);
    return (
      <div style={panel} data-testid="herdr-installed">
        {header}
        <div style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: 'var(--accent-success-text)' }}>
          {t('agents.installed', { version: state.installed.version })}
        </div>
        {/* 🎭 An unreadable stamp is not a date. */}
        {Number.isFinite(ms) && (
          <div style={{ ...hint, marginTop: 4 }}>{t('agents.installedOn', { date: new Date(ms).toLocaleDateString(lang) })}</div>
        )}
        {state.exe && <code style={{ ...hint, display: 'block', marginTop: 4, wordBreak: 'break-all' }}>{state.exe}</code>}
        <HerdrWatchRow />
        {footer}
      </div>
    );
  }

  if (!state.asset) {
    return (
      <div style={panel} data-testid="herdr-unsupported">
        {header}
        <div style={{ ...hint, marginTop: 10 }}>{t('agents.unsupported')}</div>
        {footer}
      </div>
    );
  }

  const stageIdx = state.stage ? STAGES.indexOf(state.stage as typeof STAGES[number]) : -1;
  const startedMs = state.startedAt ? Date.parse(state.startedAt) : NaN;
  const elapsed = Number.isFinite(startedMs) ? Math.max(0, Math.round((now - startedMs) / 1000)) : null;
  const shownError = error ?? (!running ? state.error : null);
  const errKey = shownError ? failureKey(shownError) : null;

  return (
    <div style={panel} data-testid="herdr-install">
      {header}
      <div style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('agents.missing')}</div>
      <div style={{ ...hint, marginTop: 4 }}>{t('agents.installSize', { mb: Math.round(state.asset.bytes / 1_000_000) })}</div>
      {running ? (
        <div style={{ marginTop: 10 }} data-testid="herdr-progress">
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            {stageIdx >= 0
              ? t('agents.step', { n: stageIdx + 1, of: STAGES.length, stage: t(`agents.stage_${STAGES[stageIdx]}`) })
              : t('agents.checking')}
            {elapsed !== null && ` · ${elapsed} s`}
          </div>
          {/* A bar only while bytes are counted: a bar parked at a guess reads as a fact. */}
          {state.pct !== null && (
            <div data-testid="herdr-bar" style={{ marginTop: 6, height: 4, borderRadius: 2, background: 'var(--border-subtle)', overflow: 'hidden' }}>
              <div style={{ width: `${state.pct}%`, height: '100%', background: 'var(--accent)' }} />
            </div>
          )}
          <button type="button" data-testid="herdr-cancel" onClick={() => { void stop(); }} style={{ ...button, padding: '5px 10px', fontSize: 11, marginTop: 8 }}>
            {t('agents.cancel')}
          </button>
        </div>
      ) : (
        <button type="button" data-testid="herdr-install-button" onClick={() => { void start(); }} style={{ ...button, marginTop: 10 }}>
          {t('agents.install')}
        </button>
      )}
      {!running && state.cancelled && !shownError && (
        <div style={{ ...hint, marginTop: 8 }} data-testid="herdr-cancelled">{t('agents.cancelled')}</div>
      )}
      {shownError && (
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="herdr-error">
          {errKey ? t(errKey) : t('agents.failed')} <code>{shownError}</code>
        </div>
      )}
      {footer}
    </div>
  );
}

/**
 * 2026-10-23, the shape of the other settings pages: three tabs. Connect (a
 * coding agent on this machine, and one that runs elsewhere), herdr (agents in
 * terminals on this PC) and Machines.
 */
const AGENT_TABS = ['connect', 'herdr', 'machines'] as const;
type AgentTab = (typeof AGENT_TABS)[number];
const AGENT_TAB_KEY = 'mnemo:agents_settings_tab';
const AGENT_TAB_ICON: Record<AgentTab, LucideIcon> = { connect: Plug, herdr: Terminal, machines: Network };

export default function AgentsSettings(): JSX.Element {
  const { t } = useI18n();
  const [tab, setTab] = useState<AgentTab>(() => readSettingsTab(AGENT_TAB_KEY, AGENT_TABS));
  const pickTab = (next: AgentTab) => { setTab(next); writeSettingsTab(AGENT_TAB_KEY, next); };
  // A link to a tab (the orb's guided path opens « Connecter », doc 182 §11.7).
  // Served at mount and when it fires while the page is open, the VoiceSettings
  // pattern; `setTab`, not `pickTab`: a link never overwrites the person's own pick.
  useEffect(() => {
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'agents' || !link.tab) return;
      consumeSettingsDeepLink();
      if ((AGENT_TABS as readonly string[]).includes(link.tab)) setTab(link.tab as AgentTab);
      else console.warn('[AgentsSettings] deep link to an unknown tab, ignored:', link.tab);
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
  }, []);
  return (
    <div data-testid="settings-agents" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader
        icon={<Terminal size={18} />}
        title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>{t('agents.title')}<BetaBadge /></span>}
        subtitle={t('agents.subtitle')}
      />
      <SettingsTabs
        tabs={AGENT_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="agents"
        label={t('agents.tab.label')}
        tabLabel={id => t(`agents.tab.${id}`)}
        icons={AGENT_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="agents" id="connect" active={tab === 'connect'}>
        {/* Doc 155 lot 3: the person's coding agent reaches the app's own MCP
            servers. Doc 167: an agent that runs elsewhere reaches the memory
            through OAuth. One layout for both (2026-11-27): each column keeps its
            own height, so no hole opens under a short card. */}
        <RemoteAgentsSection
          lead={(
            <SettingsCard title={t('agentConnect.settingsTitle')}>
              <div data-testid="agents-connect"><AgentConnectPanel /></div>
            </SettingsCard>
          )}
        />
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="agents" id="herdr" active={tab === 'herdr'}>
        <HerdrSection />
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="agents" id="machines" active={tab === 'machines'}>
        <MachinesSection />
      </SettingsTabPanel>
    </div>
  );
}
