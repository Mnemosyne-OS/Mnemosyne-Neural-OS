// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhraseMatteCard — Settings › Images › Tools, the phrase matte's three doors
 * (doc 189 §4): install it, let it serve the apps, remove it.
 *
 * The switch is OFF after every install: the engine takes the whole graphics
 * card while it works, so letting apps use it is the person's choice. Off, an
 * app's cut-out goes to BiRefNet exactly as before; the card says so.
 *
 * Own status and own progress subscription: the install runs in main and
 * survives leaving the page, this card reads it back on every mount.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Download, Loader2, Trash2 } from 'lucide-react';
import { useI18n, currentLang } from '../../../../i18n/useI18n';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { downloadLine } from '../../../../lib/downloadLine';
import { SettingsCard } from '../../SettingsCard';
import { Toggle } from '../voice/voiceShared';

type Status = PhraseMatteStatus;
type Progress = { pct: number; stage: string; received?: number; total?: number };

const GB = 1_000_000_000;
/** Gigabytes in the reader's own number format (4,9 in French, 4.9 in English). */
const fmtGb = (b: number) => (b / GB).toLocaleString(currentLang(), { maximumFractionDigits: 1 });
/** A card's memory as its box says it: nvidia-smi's MiB over 1024 (6141 MiB = « 6 GB »). */
const fmtCardGb = (mb: number) => (mb / 1024).toLocaleString(currentLang(), { maximumFractionDigits: 1 });
/** Codes the card says in words; any other code is shown as it came. */
const SAID_CODES = new Set([
  'NO_GPU', 'VRAM_TOO_SMALL', 'NO_CUDA', 'GPU_BUSY', 'MODEL_SIZE_MISMATCH', 'INSTALLING', 'BUSY',
  'IPC_TIMEOUT', 'PHRASE_MATTE_NOT_INSTALLED', 'BOOT_TIMEOUT', 'VOICE_HOLDS_CARD',
]);
const STAGES = new Set(['start', 'download', 'python', 'venv', 'torch', 'packages', 'code', 'verify', 'validate', 'done']);

const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 11, lineHeight: 1.5, margin: 0 };
const button: React.CSSProperties = {
  alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8,
  fontSize: 12, fontWeight: 600, cursor: 'pointer', background: 'var(--accent)', color: 'var(--text-on-accent)', border: 'none',
};
const ghost: React.CSSProperties = { ...button, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' };

export default function PhraseMatteCard() {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [install, setInstall] = useState<Progress | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [working, setWorking] = useState(false);
  const alive = useRef(true);
  /**
   * Where the download stood when the card first heard of it, to measure the
   * speed here: main sends bytes only, and changing main restarts the app.
   */
  const meterStart = useRef<{ at: number; received: number } | null>(null);
  /** Ticks once a second while an install runs, so the clock moves between pushes. */
  const [now, setNow] = useState(() => Date.now());

  const said = useCallback((code: string) => (SAID_CODES.has(code)
    ? t(`theia.phraseMatte.errCode.${code}` as Parameters<typeof t>[0])
    : code), [t]);

  const refresh = useCallback(async () => {
    await readStatus(alive, said, setStatus, setLoadError);
  }, [said]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const off = window.mnemo.phraseMatte.onInstallProgress((p) => {
      heardProgress(p, alive, meterStart, refresh, setInstall);
    });
    return () => { alive.current = false; off(); };
  }, [refresh]);

  // The clock under the bar: ticks only while an install runs, cleared after (rule 10).
  const ticking = install !== null || status?.installing === true;
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  const doInstall = async () => {
    setActionError(null);
    setInstall({ pct: 0, stage: 'start' });
    try {
      const r = await window.mnemo.phraseMatte.install();
      if (!r.success && alive.current) setActionError(t('theia.phraseMatte.err', { code: said(r.error ?? '?') }));
    } catch (err) {
      if (alive.current) setActionError(t('theia.phraseMatte.err', { code: said(err instanceof Error ? err.message : String(err)) }));
    } finally {
      if (alive.current) { setInstall(null); void refresh(); }
    }
  };

  const act = async (call: () => Promise<{ success: boolean; error?: string; data?: Status }>) => {
    setActionError(null);
    setWorking(true);
    try {
      const r = await withDeadlineCode(call(), 'IPC_TIMEOUT');
      if (!alive.current) return;
      if (r.success && r.data) setStatus(r.data);
      else if (!r.success) setActionError(t('theia.phraseMatte.err', { code: said(r.error ?? '?') }));
    } catch (err) {
      if (alive.current) setActionError(t('theia.phraseMatte.err', { code: said(err instanceof Error ? err.message : String(err)) }));
    } finally {
      if (alive.current) { setWorking(false); setConfirmRemove(false); }
    }
  };

  const title = t('theia.phraseMatte.section');
  if (loadError) {
    return (
      <SettingsCard title={title}>
        <p style={muted}>{t('theia.phraseMatte.unreadable', { error: loadError })}</p>
        <button style={ghost} onClick={() => { setLoadError(null); void refresh(); }}>{t('theia.retry')}</button>
      </SettingsCard>
    );
  }
  if (!status) {
    return <SettingsCard title={title}><p style={muted}>{t('theia.phraseMatte.reading')}</p></SettingsCard>;
  }

  const { installedAt, line, installed, running, stage } = derive(t, status, install, meterStart.current, now);
  const view: CardView = {
    t, status, install, alive, said, working, confirmRemove, setConfirmRemove, setActionError, doInstall, act, stage, line, installedAt,
  };

  return (
    <SettingsCard title={title}>
      <p style={muted}>{t('theia.phraseMatte.sub')}</p>

      {running && runningBlock(view)}

      {!running && !installed && notInstalledBlock(view)}

      {!running && installed && installedBlock(view)}

      {status.server.lastError && <p style={muted} data-testid="phrase-matte-server-error">{t('theia.phraseMatte.serverError', { error: status.server.lastError })}</p>}
      {actionError && <p style={{ ...muted, color: 'var(--accent-danger)' }} role="alert">{actionError}</p>}
    </SettingsCard>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the blocks read. */
interface CardView {
  t: Translate;
  status: Status;
  install: Progress | null;
  alive: MutableRefObject<boolean>;
  said: (code: string) => string;
  working: boolean;
  confirmRemove: boolean;
  setConfirmRemove: (v: boolean) => void;
  setActionError: (v: string | null) => void;
  doInstall: () => Promise<void>;
  act: (call: () => Promise<{ success: boolean; error?: string; data?: Status }>) => Promise<void>;
  stage: string | undefined;
  line: string | null;
  installedAt: string | null;
}

/** Reads main's status; a refusal or a throw becomes the unreadable line. */
async function readStatus(
  alive: MutableRefObject<boolean>,
  said: (code: string) => string,
  setStatus: (s: Status) => void,
  setLoadError: (e: string | null) => void,
): Promise<void> {
  try {
    const r = await withDeadlineCode(window.mnemo.phraseMatte.status(), 'IPC_TIMEOUT');
    if (!alive.current) return;
    if (r.success && r.data) { setStatus(r.data); setLoadError(null); }
    else setLoadError(said(r.error ?? '?'));
  } catch (err) {
    if (alive.current) setLoadError(said(err instanceof Error ? err.message : String(err)));
  }
}

/** One install push: the meter starts at the first bytes, done reads main back. */
function heardProgress(
  p: Progress,
  alive: MutableRefObject<boolean>,
  meterStart: MutableRefObject<{ at: number; received: number } | null>,
  refresh: () => Promise<void>,
  setInstall: (v: Progress | null) => void,
): void {
  if (!alive.current) return;
  if (p.stage === 'download' && p.received !== undefined && meterStart.current === null) {
    meterStart.current = { at: Date.now(), received: p.received };
  }
  if (p.stage === 'done') {
    meterStart.current = null;
    // Read main back: a card opened during the install (or paused from it)
    // otherwise keeps « installing » from its first read and spins forever.
    void refresh();
  }
  setInstall(p.stage === 'done' ? null : p);
}

/** What the card says from the status and the running install: the line, the stage, the speed. */
function derive(
  t: Translate,
  status: Status,
  install: Progress | null,
  start: { at: number; received: number } | null,
  now: number,
) {
  const installedAt = status.install?.at ?? null;
  const elapsedMs = start ? now - start.at : null;
  const bps = start && install?.received !== undefined && elapsedMs !== null && elapsedMs >= 2_000
    ? ((install.received - start.received) * 1000) / elapsedMs
    : null;
  const line = install?.stage === 'download'
    ? downloadLine({ bytes: install.received, total: install.total, bps }, elapsedMs, (k) => t(k as Parameters<typeof t>[0]))
    : null;
  const installed = installedAt !== null && status.filesReady;
  const running = install !== null || status.installing;
  const stage = install && STAGES.has(install.stage) ? t(`theia.phraseMatte.stage.${install.stage}` as Parameters<typeof t>[0]) : install?.stage;
  return { installedAt, line, installed, running, stage };
}

/** The install running: its stage, its line, the pause. */
function runningBlock(view: CardView): JSX.Element {
  const { t, install, alive, said, setActionError, stage, line } = view;
  return (
    <div data-testid="phrase-matte-installing" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={muted}>
        <Loader2 size={11} className="mnemo-spin" style={{ verticalAlign: '-1px', marginRight: 4 }} />
        {stage ?? t('theia.phraseMatte.stage.start')}
        {line ? ` · ${line}` : (install ? ` · ${t('theia.phraseMatte.pct', { pct: install.pct })}` : '')}
      </p>
      <button style={ghost} data-testid="phrase-matte-pause" onClick={() => { window.mnemo.phraseMatte.cancelInstall().catch((err: unknown) => { if (alive.current) setActionError(t('theia.phraseMatte.err', { code: said(err instanceof Error ? err.message : String(err)) })); }); }}>{t('theia.phraseMatte.pause')}</button>
    </div>
  );
}

/** Not installed: its size, a paused download, the install (greyed with the reason). */
function notInstalledBlock(view: CardView): JSX.Element {
  const { t, status, doInstall } = view;
  return (
    <>
      <p style={muted}>{t('theia.phraseMatte.installWhat', { gb: fmtGb(status.downloadBytes) })}</p>
      {status.partBytes > 0 && (
        <p style={muted} data-testid="phrase-matte-paused">{t('theia.phraseMatte.paused', { done: fmtGb(status.partBytes), total: fmtGb(status.downloadBytes) })}</p>
      )}
      {/* Greyed, never hidden: the person sees what exists and why this machine cannot run it. */}
      <button
        style={status.hardware.ok ? button : { ...button, opacity: 0.45, cursor: 'not-allowed' }}
        disabled={!status.hardware.ok}
        onClick={() => { void doInstall(); }}
        data-testid="phrase-matte-install"
      >
        <Download size={13} />{status.partBytes > 0 ? t('theia.phraseMatte.resume') : t('theia.phraseMatte.install')}
      </button>
      {status.hardware.reason === 'NO_GPU' && (
        <p style={muted} data-testid="phrase-matte-hardware">{t('theia.phraseMatte.noGpu')}</p>
      )}
      {status.hardware.reason === 'VRAM_TOO_SMALL' && (
        <p style={muted} data-testid="phrase-matte-hardware">
          {t('theia.phraseMatte.vramTooSmall', { have: status.hardware.haveMb !== null ? fmtCardGb(status.hardware.haveMb) : '?', need: fmtCardGb(status.hardware.needMb) })}
        </p>
      )}
    </>
  );
}

/** Installed: the switch, the date, the update, the removal asked twice. */
function installedBlock(view: CardView): JSX.Element {
  const { t, status, working, confirmRemove, setConfirmRemove, doInstall, act, installedAt } = view;
  return (
    <>
      <Toggle
        label={t('theia.phraseMatte.enabledLabel')}
        sub={status.enabled ? t('theia.phraseMatte.enabledOn') : t('theia.phraseMatte.enabledOff')}
        on={status.enabled}
        onToggle={() => { if (!working) void act(() => window.mnemo.phraseMatte.setEnabled(!status.enabled)); }}
      />
      <p style={muted} data-testid="phrase-matte-installed">
        {t('theia.phraseMatte.installedAt', { date: installedAt ? new Date(installedAt).toLocaleDateString() : '—' })}
        {status.server.warm ? ` · ${t('theia.phraseMatte.warm')}` : ''}
      </p>
      {status.update && (
        <>
          <p style={muted}>{t('theia.phraseMatte.update')}</p>
          <button style={ghost} onClick={() => { void doInstall(); }}>{t('theia.phraseMatte.updateBtn')}</button>
        </>
      )}
      <button
        style={ghost}
        disabled={working || status.server.busy}
        onClick={() => { if (confirmRemove) void act(() => window.mnemo.phraseMatte.remove()); else setConfirmRemove(true); }}
        data-testid="phrase-matte-remove"
      >
        <Trash2 size={13} />{confirmRemove ? t('theia.phraseMatte.removeConfirm') : t('theia.phraseMatte.remove')}
      </button>
    </>
  );
}
