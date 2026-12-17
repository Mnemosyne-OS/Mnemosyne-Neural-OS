// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useCallback, useEffect, useState } from 'react';
import { Box, Check, Download, FolderOpen, Loader2, Square } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { downloadLine } from '../../../../lib/downloadLine';
import { formatBytes } from '../../../shell/updateDownloadFormat';
import { settingsSub } from '../../settingsLayout';
import { clock, errorKey, stepNumber, stepsFor, trainPct, trainTiming } from './splatSectionModel';

type Status = NonNullable<Awaited<ReturnType<typeof window.mnemo.splat.status>>['data']>;
type Dl = { pct: number; startedAt: number; bytes?: number; total?: number; bps?: number | null };

/**
 * Settings > Video > « 3D object from a video » (doc 163 lot 1): COLMAP and
 * Brush downloaded here on the person's click, and the job running now. The
 * video is picked in the Objets 3D app, never here (Tony, 2026-10-21: Settings
 * installs, the app is where one works). Every number on screen was measured by main: the step,
 * the frames kept, the frames placed, the turn covered, the training step
 * Brush last wrote. Nothing starts on its own.
 * Its card (VideoSettings) carries the title.
 */
export default function SplatSection({ ffmpegInstalled }: { ffmpegInstalled: boolean }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [dl, setDl] = useState<Dl | null>(null);
  const [job, setJob] = useState<SplatJobView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.splat.status();
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'status unreadable');
      setStatus(res.data);
      setJob(res.data.job);
      setLoadState('ready');
    } catch (e) {
      console.error('[splat settings] status unreadable:', e);
      setLoadState('error');
    }
  }, []);

  // ffmpeg installed above changes what this section can do: asked again.
  useEffect(() => { void refresh(); }, [refresh, ffmpegInstalled]);

  useEffect(() => window.mnemo.splat.onToolsProgress((p) => {
    if (p.done) { setDl(null); return; }
    setDl((d) => ({ pct: p.pct, startedAt: d?.startedAt ?? Date.now(), bytes: p.bytes, total: p.total, bps: p.bps }));
  }), []);
  useEffect(() => window.mnemo.splat.onJob((v) => setJob(v)), []);

  // The clocks tick while something runs, and only then (rule 13's spirit).
  const live = !!dl || (!!job && stepNumber(job.step, job.scope) !== null);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [live]);

  const say = (code: string) => {
    const k = errorKey(code);
    return k ? t(k.key, { detail: k.detail }) : code;
  };

  const download = async () => {
    setErr(null);
    setDl({ pct: 0, startedAt: Date.now() });
    try {
      const res = await window.mnemo.splat.download();
      if (!res?.success) setErr(res?.error === 'ALREADY_RUNNING' ? t('video.splat.err.busy') : (res?.error ?? 'download-failed'));
    } catch (e) {
      console.error('[splat settings] download did not answer:', e);
      setErr(e instanceof Error ? e.message : String(e));
    }
    setDl(null);
    await refresh();
  };

  const act = async (what: 'continue' | 'cancel') => {
    if (!job) return;
    try {
      const res = what === 'continue' ? await window.mnemo.splat.continueJob(job.id) : await window.mnemo.splat.cancel(job.id);
      if (!res?.success) setErr(res?.error ?? `${what}-failed`);
    } catch (e) {
      console.error(`[splat settings] ${what} did not answer:`, e);
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const openFolder = async () => {
    if (!job) return;
    try {
      const res = await window.mnemo.dialog.openInOS(job.outDir);
      if (!res?.success) setErr(res?.error ?? 'open-failed');
    } catch (e) {
      console.error('[splat settings] folder did not open:', e);
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px', borderRadius: 10, marginBottom: 8, background: 'var(--bg-void, rgba(0,0,0,0.18))', border: '1px solid var(--border-subtle)' };
  // 2026-11-14 (settings-toggle-10px): the lines under each row (what to do
  // first, the counts, the step) take the shared Settings sub-line, not 10.5 px muted.
  const sub: React.CSSProperties = { ...settingsSub, marginTop: 2 };
  const btn = (primary: boolean): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
    background: primary ? 'var(--accent-violet, #7c4dff)' : 'var(--bg-void, rgba(0,0,0,0.25))',
    border: primary ? 'none' : '1px solid var(--border-subtle)', color: primary ? 'var(--text-on-accent, #fff)' : 'var(--text-secondary)',
  });
  const ok = 'var(--accent-success-text, #7dd3a0)';

  if (loadState === 'loading') return <p style={sub}><Loader2 size={11} className="animate-spin" /> {t('video.splat.loading')}</p>;
  if (loadState === 'error' || !status) {
    return (
      <div style={{ ...row, fontSize: 12.5, color: 'var(--text-muted)' }}>
        <span>{t('video.splat.loadError')}</span>
        <button style={btn(false)} onClick={() => { setLoadState('loading'); void refresh(); }}>{t('video.retry')}</button>
      </div>
    );
  }

  const running = !!job && stepNumber(job.step, job.scope) !== null;
  // Re-read at each render: the running clock below re-renders every second.
  const timing = job?.step === 'train' ? trainTiming(job, Date.now()) : null;
  const pct = job ? trainPct(job) : null;
  const view: SplatView = { t, status, dl, ok, sub, row, btn, download, running, act, timing, pct, openFolder, say };

  return (
    // Bare content: its card (Settings › Video) carries the title.
    <div>
      {toolsRow(view)}
      {dl && downloadBar(t, dl, sub)}

      {status.installed && !status.ffmpegInstalled && status.framesReader !== 'chromium' && <p style={{ ...sub, marginBottom: 8 }}>{t('video.splat.needFfmpeg')}</p>}

      {job && jobCard(view, job)}
      {err && <p style={{ fontSize: 11.5, color: 'var(--accent-danger-text, #f87171)', marginTop: 6 }}>{err}</p>}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the tools row and the job card read. */
interface SplatView {
  t: Translate;
  status: Status;
  dl: Dl | null;
  ok: string;
  sub: React.CSSProperties;
  row: React.CSSProperties;
  btn: (primary: boolean) => React.CSSProperties;
  download: () => Promise<void>;
  running: boolean;
  act: (what: 'continue' | 'cancel') => Promise<void>;
  timing: ReturnType<typeof trainTiming>;
  pct: number | null;
  openFolder: () => Promise<void>;
  say: (code: string) => string;
}

/** The tools: their version, what they will run on, the download. */
function toolsRow(view: SplatView): JSX.Element {
  const { t, status, dl, ok, sub, row, btn, download } = view;
  return (
    <div style={row}>
      <span style={{ flexShrink: 0, color: status.installed ? ok : 'var(--text-muted)' }}><Box size={16} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{status.version}</div>
        <div style={sub}>
          {!status.supported ? t(status.unsupportedReason ? `video.splat.unsupportedWhy.${status.unsupportedReason}` : 'video.splat.unsupported')
            : status.installed ? t(status.flavor === 'cuda' ? 'video.splat.readyCuda' : 'video.splat.readyCpu')
            : t(status.wantFlavor === 'cuda' ? 'video.splat.willCuda' : 'video.splat.willCpu')}
        </div>
      </div>
      {status.installed ? <Check size={16} style={{ color: ok }} /> : status.supported && (
        <button style={{ ...btn(true), cursor: dl ? 'default' : 'pointer' }} disabled={!!dl} onClick={() => { if (!dl) void download(); }}>
          {dl ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          {dl ? `${dl.pct}%` : t('video.splat.download', { size: status.downloadBytes ? formatBytes(status.downloadBytes) : '?' })}
        </button>
      )}
    </div>
  );
}

/** The download's bar and its line. */
function downloadBar(t: Translate, dl: Dl, sub: React.CSSProperties): JSX.Element {
  return (
    <div style={{ padding: '4px 2px 2px' }}>
      <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${dl.pct}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
      </div>
      {(() => {
        const line = downloadLine(dl, Date.now() - dl.startedAt, t);
        return line && <div style={{ ...sub, marginTop: 5, fontVariantNumeric: 'tabular-nums' }}>{line}</div>;
      })()}
    </div>
  );
}

/** The job's first line: the step, its clock, the cancel. */
function jobHeader(view: SplatView, job: SplatJobView): JSX.Element {
  const { t, ok, btn, running, act } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      {running && <Loader2 size={14} className="animate-spin" style={{ color: 'var(--text-muted)' }} />}
      {job.step === 'done' && <Check size={14} style={{ color: ok }} />}
      <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: 'var(--text-primary)' }}>
        {running ? t('video.splat.stepOf', { n: String(stepNumber(job.step, job.scope)), total: String(stepsFor(job.scope).length), step: t(`video.splat.step.${job.step}`) })
          : t(`video.splat.step.${job.step}`)}
      </div>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
        {clock((running ? Date.now() : job.stepStartedAt) - job.startedAt)}
      </span>
      {running && <button style={btn(false)} onClick={() => void act('cancel')}><Square size={11} />{t('video.splat.cancel')}</button>}
    </div>
  );
}

/** The training: the bar on the step Brush last wrote, or the wait for its first file. */
function trainBlock(view: SplatView, job: SplatJobView): JSX.Element {
  const { t, sub, timing, pct } = view;
  return (
    pct === null ? <div style={sub}>{t('video.splat.trainWaiting')}</div> : (
      <div>
        <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
        </div>
        <div style={{ ...sub, marginTop: 5 }}>
          {t('video.splat.trainStep', { step: String(job.trainStep), steps: String(job.trainSteps) })}
          {timing?.leftMs != null && <> · {t('video.splat.trainLeft', { left: clock(timing.leftMs) })}</>}
          {timing && <> · {t('video.splat.trainAgo', { ago: clock(timing.sinceMs) })}</>}
        </div>
      </div>
    )
  );
}

/** The job running now, or the last one, and what can be done with it. */
function jobCard(view: SplatView, job: SplatJobView): JSX.Element {
  const { t, sub, row, btn, act, openFolder, say } = view;
  return (
    <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch', gap: 8 }} data-testid="splat-job">
      {jobHeader(view, job)}
      <div style={{ ...sub, marginTop: 0, wordBreak: 'break-all' }}>{job.video}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 11, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {job.framesKept !== null && <span>{t('video.splat.frames', { kept: String(job.framesKept), total: String(job.framesTotal ?? '?') })}</span>}
        {job.posesPlaced !== null && <span>{t('video.splat.placed', { placed: String(job.posesPlaced), kept: String(job.framesKept ?? '?') })}</span>}
        {job.coverageDeg !== null && <span>{t('video.splat.coverage', { deg: String(job.coverageDeg) })}</span>}
      </div>
      {job.step === 'matte' && job.framesMatted != null && job.matteTotal != null && (
        <div style={sub}>{t('video.splat.matted', { n: String(job.framesMatted), total: String(job.matteTotal) })}</div>
      )}
      {job.step === 'train' && trainBlock(view, job)}
      {job.step === 'needsConfirm' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span style={{ flex: '1 1 260px', fontSize: 12, color: 'var(--text-primary)' }}>
            {job.coverageDeg === null ? t('video.splat.coverageUnknown') : t('video.splat.coverageShort', { deg: String(job.coverageDeg) })}
          </span>
          <button style={btn(true)} onClick={() => void act('continue')}>{t('video.splat.continue')}</button>
          <button style={btn(false)} onClick={() => void act('cancel')}>{t('video.splat.cancel')}</button>
        </div>
      )}
      {job.step === 'done' && (
        <button style={{ ...btn(false), alignSelf: 'flex-start' }} onClick={() => void openFolder()}><FolderOpen size={13} />{t('video.splat.openFolder')}</button>
      )}
      {job.step === 'failed' && job.error && <div style={{ fontSize: 11.5, color: 'var(--accent-danger-text, #f87171)' }}>{say(job.error)}</div>}
    </div>
  );
}
