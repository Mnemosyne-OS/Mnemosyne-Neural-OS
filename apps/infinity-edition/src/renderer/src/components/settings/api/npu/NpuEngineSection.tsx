// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NpuEngineSection — Settings › Intelligence, under the model card: the orb's local model on the
 * Intel NPU through OpenVINO GenAI (doc 294 §6).
 *
 * Three steps, each a long job started here and reported on `npu:progress`:
 * install the pinned OpenVINO, download the LFM3 twin, prepare (compile on
 * this NPU and check its answers against the CPU's). The switch turns on only
 * once the engine is prepared; off is the default.
 *
 * Three states: loading, error (with a retry), data. Every IPC await runs
 * under the 15 s ceiling (withIpcTimeout); the jobs outlive it by design.
 *
 * @module settings/api/npu/NpuEngineSection
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Zap, X } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { formatBytes } from '../../../shell/updateDownloadFormat';
import { SettingsLoader } from '../../SettingsLoader';
import { SettingsCard } from '../../SettingsCard';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { settingsSub } from '../../settingsLayout';
import NpuUseTwinButton from './NpuUseTwinButton';
import { nextNpuJob } from './npuSteps';
import NpuJobProgress from './NpuJobProgress';

const buttonStyle = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0, fontSize: 11.5,
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;
const rowStyle = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 30 } as const;

/** The reasons main can give, each with its own words. */
const REASONS = ['disabled', 'platform', 'no-twin', 'not-installed', 'not-prepared', 'model-missing', 'refused-session', 'failed'] as const;

/** A reason main gave, in the person's words; an unknown one as main wrote it. */
function reasonWords(t: (key: string) => string, r: string | null): string {
  return r && (REASONS as readonly string[]).includes(r) ? t(`video.npu.reason.${r}`) : (r ?? '');
}

/**
 * The card's state and its actions: the status read from main, its load error,
 * the running job, the last job error. `setupAll` runs the missing steps one
 * after the other, each started when the previous one says done, and turns
 * the engine on once it is prepared; an error stops it.
 */
function useNpuStatus() {
  const [status, setStatus] = useState<NpuStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<NpuProgressEvent | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [chaining, setChaining] = useState(false);
  const chainRef = useRef(false);

  const refresh = useCallback(async function readStatus(): Promise<NpuStatus | null> {
    try {
      const res = await withIpcTimeout(window.mnemo.npu.status(), 'npu:status');
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'npu:status returned no data');
      setStatus(res.data);
      setLoadError(null);
      return res.data;
    } catch (e) {
      console.error('[NPU-SETTINGS] status failed:', e);
      setLoadError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  const stopChain = useCallback(function stopChain() {
    chainRef.current = false;
    setChaining(false);
  }, []);

  const start = useCallback(async function startJob(job: NpuJob): Promise<void> {
    setErr(null);
    // Shown BEFORE the call: a job that fails at once sends its `done` before
    // the call returns, and a bar set after it would then spin forever.
    setProgress({ job, pct: 0, stage: 'start' });
    try {
      const res = await withIpcTimeout(window.mnemo.npu.start(job), 'npu:start');
      if (!res?.success) throw new Error(res?.error ?? 'UNKNOWN');
    } catch (e) {
      setProgress(null);
      setErr(e instanceof Error ? e.message : String(e));
      stopChain();
    }
  }, [stopChain]);

  const toggle = useCallback(async function setNpuEnabled(on: boolean): Promise<void> {
    setErr(null);
    try {
      const res = await withIpcTimeout(window.mnemo.npu.setEnabled(on), 'npu:setEnabled');
      if (!res?.success) setErr(res?.error ?? 'UNKNOWN');
      if (res?.data) setStatus(res.data);
      else await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [refresh]);

  /** The chain's next move once the status is known: the next job, or on, or stop. */
  const advance = useCallback(function advanceChain(s: NpuStatus | null): void {
    if (!chainRef.current || !s) return;
    const job = nextNpuJob(s);
    if (job) { void start(job); return; }
    stopChain();
    if (s.prepared?.sameAsCpu === true && !s.enabled) void toggle(true);
  }, [start, stopChain, toggle]);

  const setupAll = useCallback(function setupAll(): void {
    chainRef.current = true;
    setChaining(true);
    void refresh().then(advance);
  }, [refresh, advance]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => window.mnemo.npu.onProgress(function onNpuProgress(p) {
    if (!p.done) { setProgress(p); return; }
    setProgress(null);
    if (p.error) { setErr(p.error); stopChain(); }
    void refresh().then(advance);
  }), [refresh, advance, stopChain]);

  return { status, loadError, progress, err, setErr, refresh, start, toggle, setupAll, chaining };
}

/** The lines under the steps: what runs now, why the NPU was not used, the dev override, the last error. */
function NpuNotes({ status, err }: { status: NpuStatus; err: string | null }) {
  const { t } = useI18n();
  const last = status.last;
  return (
    <>
      {status.inUse && (
        <div style={{ ...settingsSub, color: 'var(--accent-success-text)' }}>
          {t('video.npu.inUse', { device: status.inUse.deviceName, s: (status.inUse.loadMs / 1000).toFixed(1) })}
        </div>
      )}
      {!status.inUse && status.enabled && last && !last.used && (
        <div style={settingsSub} title={last.detail ?? undefined}>
          {t('video.npu.notUsed', { reason: reasonWords(t, last.reason) })}
        </div>
      )}
      {status.devOverride && <div style={{ ...settingsSub, color: 'var(--accent-warning-text, var(--text-muted))' }}>{t('video.npu.devOverride')}</div>}
      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>⚠ {t('video.npu.failed')} {err}</div>}
    </>
  );
}

/** The one button that runs every missing step; shown while a step is missing or the chain runs. */
function SetupAllButton({ status, busy, chaining, onClick }: { status: NpuStatus; busy: boolean; chaining: boolean; onClick: () => void }) {
  const { t } = useI18n();
  if (!chaining && nextNpuJob(status) === null) return null;
  const off = busy || chaining;
  return (
    <button onClick={onClick} disabled={off} style={{ ...buttonStyle, alignSelf: 'flex-start', cursor: off ? 'default' : 'pointer', opacity: off ? 0.55 : 1 }}>
      {chaining ? <Loader2 size={13} className="mnemo-spin" /> : <Zap size={13} />} {chaining ? t('video.npu.setupAllRunning') : t('video.npu.setupAll')}
    </button>
  );
}

export default function NpuEngineSection() {
  const { t } = useI18n();
  const { status, loadError, progress, err, setErr, refresh, start, toggle, setupAll, chaining } = useNpuStatus();

  const cancel = async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.npu.cancel(), 'npu:cancel');
      if (!res?.success) setErr(res?.error ?? 'UNKNOWN');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const card = (body: React.ReactNode) => <SettingsCard title={t('video.npu.section')}>{body}</SettingsCard>;
  if (!status && !loadError) return card(<SettingsLoader label={t('video.npu.loading')} />);
  if (loadError || !status) {
    return card(
      <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
        <span>{t('video.npu.loadError')}</span>
        <button onClick={() => void refresh()} style={{ ...buttonStyle, cursor: 'pointer' }}>{t('video.npu.retry')}</button>
      </div>,
    );
  }
  // The NPU engine is measured on Windows only: no card elsewhere.
  if (!status.platformOk) return null;

  const busy = progress !== null || status.job !== null;
  const prepared = status.prepared?.sameAsCpu === true;
  const canEnable = prepared || status.devOverride;

  const step = (done: boolean, label: string, job: NpuJob, action: string, enabled: boolean) => (
    <>
    <div style={rowStyle}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: 'var(--text-primary)' }}>{label}</span>
      {done
        ? <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent-success-text)' }}><Check size={14} /> {t('video.npu.ready')}</span>
        : progress?.job === job
          ? <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              <Loader2 size={13} className="mnemo-spin" /> {t('video.npu.running', { pct: String(progress.pct) })}
              <button onClick={() => void cancel()} title={t('video.npu.cancel')} aria-label={t('video.npu.cancel')} style={{ ...buttonStyle, padding: 4, cursor: 'pointer' }}><X size={12} /></button>
            </span>
          : <button onClick={() => void start(job)} disabled={busy || !enabled} style={{ ...buttonStyle, cursor: busy || !enabled ? 'default' : 'pointer', opacity: busy || !enabled ? 0.55 : 1 }}>
              <Download size={13} /> {action}
            </button>}
    </div>
    {progress?.job === job && !done && <NpuJobProgress progress={progress} />}
    </>
  );

  return card(
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={{ ...settingsSub, margin: '0 0 4px', lineHeight: 1.5 }}>{t('video.npu.explain')}</p>
      <div style={rowStyle}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{t('video.npu.toggle')}</div>
          <div style={{ ...settingsSub, marginTop: 2 }}>{status.activeHasTwin ? t('video.npu.toggleSub') : t('video.npu.noTwin')}</div>
          {!status.activeHasTwin && <NpuUseTwinButton onChanged={() => void refresh()} />}
        </div>
        <HairlineToggle on={status.enabled} disabled={!status.enabled && !canEnable} onToggle={() => void toggle(!status.enabled)} label={t('video.npu.toggle')} />
      </div>

      <SetupAllButton status={status} busy={busy} chaining={chaining} onClick={setupAll} />
      {step(status.installed, t('video.npu.engine', { pin: status.pin }), 'install', t('video.npu.install'), true)}
      {status.installed && status.versionOk === false && status.pkgVersion && (
        <div style={{ ...settingsSub, color: 'var(--accent-warning-text, var(--text-muted))' }}>
          {t('video.npu.versionRefused', { version: status.pkgVersion, pin: status.pin })}
        </div>
      )}
      {step(status.model.present, t('video.npu.model', { size: formatBytes(status.model.bytes) }), 'download', t('video.npu.download'), true)}
      {step(prepared, t('video.npu.prepare'), 'prepare', t('video.npu.prepareAction'), status.installed && status.model.present)}
      {prepared && status.prepared && (
        <div style={settingsSub}>{t('video.npu.prepared', { s: (status.prepared.loadMs / 1000).toFixed(0) })}</div>
      )}

      <NpuNotes status={status} err={err} />
    </div>,
  );
}
