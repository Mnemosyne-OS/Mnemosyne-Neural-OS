// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useCallback, useEffect, useState } from 'react';
import { Check, Cpu, Download, Film, Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab, settingsSub } from '../settingsLayout';
import { downloadLine } from '../../../lib/downloadLine';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import SplatSection from './video/SplatSection';
import Forge3dSection from './video/Forge3dSection';
import NvidiaSettings from './NvidiaSettings';

type ToolsStatus = NonNullable<Awaited<ReturnType<typeof window.mnemo.videoTools.status>>['data']>;
type Job = { pct: number; startedAt: number; bytes?: number; total?: number; bps?: number | null };

/** The encoders the film can be made with, named the way the person knows their machine. */
const ENCODERS = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libvpx-vp9'] as const;

const VIDEO_TABS = ['editing', 'nvidia'] as const;
type VideoTab = (typeof VIDEO_TABS)[number];
const VIDEO_TAB_KEY = 'mnemo:video_settings_tab';
const VIDEO_TAB_ICON: Record<VideoTab, typeof Film> = { editing: Film, nvidia: Cpu };
const isVideoTab = (v: unknown): v is VideoTab => (VIDEO_TABS as readonly unknown[]).includes(v);

/**
 * The tab a waiting link names, else the remembered one. Read before the
 * first render, so a link to Editing never mounts the NVIDIA tab on the way.
 */
function initialTab(): VideoTab {
  const link = peekSettingsDeepLink();
  if (link?.page === 'video' && isVideoTab(link.tab)) return link.tab;
  return readSettingsTab(VIDEO_TAB_KEY, VIDEO_TABS);
}

/**
 * Settings > Video (doc 89 §1): ffmpeg, downloaded here at the moment an app
 * needs it (a film to join, for now), with the download's real bar. Once it
 * is there, the encoder this machine has is asked and said.
 *
 * 2026-10-22, the shape of the other settings pages: Editing (ffmpeg, the
 * encoder) and the 3D objects each in their card, side by side when they fit.
 *
 * 2026-10-23, two tabs: Editing and 3D, then NVIDIA, which was its own rail
 * entry. The NVIDIA tab reads the model config, the GPU list and the text
 * encoder's state: mounted once visited, then kept (doc 169).
 */
export default function VideoSettings() {
  const { t } = useI18n();
  const [tab, setTab] = useState<VideoTab>(initialTab);
  const [nvidiaVisited, setNvidiaVisited] = useState(tab === 'nvidia');
  const pickTab = (next: VideoTab) => {
    setTab(next);
    if (next === 'nvidia') setNvidiaVisited(true);
    writeSettingsTab(VIDEO_TAB_KEY, next);
  };

  // A link's tab (an install door lands on Editing) is served for that visit
  // only: the remembered tab stays the person's own last pick (doc 169).
  // Served at mount and again when the link fires while the page is open.
  useEffect(() => {
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'video' || !link.tab) return;
      consumeSettingsDeepLink();
      if (isVideoTab(link.tab)) {
        setTab(link.tab);
        if (link.tab === 'nvidia') setNvidiaVisited(true);
      } else console.warn('[video settings] deep link to an unknown tab, ignored:', link.tab);
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
  }, []);
  const [status, setStatus] = useState<ToolsStatus | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [job, setJob] = useState<Job | null>(null);
  const [, setTick] = useState(0);
  const [encoder, setEncoder] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.videoTools.status();
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'status unreadable');
      setStatus(res.data);
      setLoadState('ready');
    } catch (e) {
      console.error('[video settings] status unreadable:', e);
      setLoadState('error');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // The bar follows main's pushes; the clock ticks between two of them.
  useEffect(() => window.mnemo.videoTools.onProgress((p) => {
    if (p.done) { setJob(null); return; }
    setJob((j) => ({ pct: p.pct, startedAt: j?.startedAt ?? Date.now(), bytes: p.bytes, total: p.total, bps: p.bps }));
  }), []);
  useEffect(() => {
    if (!job) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [job]);

  // Installed: which encoder makes the film here (a few frames encoded once, then cached in main).
  useEffect(() => {
    if (!status?.installed) return;
    let alive = true;
    window.mnemo.videoTools.encoder().then(
      (r) => { if (alive) setEncoder(r?.success && r.data ? r.data.encoder : null); },
      (e: unknown) => console.warn('[video settings] encoder not asked:', e),
    );
    return () => { alive = false; };
  }, [status?.installed]);

  const download = async () => {
    setErr(null);
    setJob({ pct: 0, startedAt: Date.now() });
    try {
      const res = await window.mnemo.videoTools.download();
      if (!res?.success) setErr(res?.error === 'ALREADY_RUNNING' ? t('video.busy') : (res?.error ?? 'download-failed'));
    } catch (e) {
      console.error('[video settings] download did not answer:', e);
      setErr(e instanceof Error ? e.message : String(e));
    }
    setJob(null);
    await refresh();
  };

  const mb = status?.downloadBytes ? Math.round(status.downloadBytes / 1_000_000) : null;
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px', borderRadius: 10, background: 'var(--bg-void, rgba(0,0,0,0.18))', border: '1px solid var(--border-subtle)' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('video.title')} subtitle={t('video.subtitle')} />

      <SettingsTabs
        tabs={VIDEO_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="video"
        label={t('video.tab.label')}
        tabLabel={id => t(`video.tab.${id}`)}
        icons={VIDEO_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="video" id="editing" active={tab === 'editing'}>
      {loadState === 'loading' && <div style={{ gridColumn: '1 / -1' }}><SettingsLoader label={t('video.loading')} /></div>}
      {loadState === 'error' && (
        <div style={{ ...row, gridColumn: '1 / -1', fontSize: 12.5, color: 'var(--text-muted)' }}>
          <span>{t('video.loadError')}</span>
          <button onClick={() => { setLoadState('loading'); void refresh(); }} style={{ padding: '5px 12px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer', background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
            {t('video.retry')}
          </button>
        </div>
      )}
      {status && (
        <>
          <SettingsCard title={t('video.tools.section')}>
          <div style={row}>
            <span style={{ flexShrink: 0, color: status.installed ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)' }}><Film size={16} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{t('video.tools.title', { version: status.version })}</div>
              {/* 2026-11-14 (settings-toggle-10px): what ffmpeg is for, read before
                  downloading it: the shared Settings sub-line, not 10.5 px muted. */}
              <div style={{ ...settingsSub, marginTop: 2 }}>{status.supported ? t('video.tools.sub') : t('video.tools.unsupported')}</div>
            </div>
            {status.installed ? <Check size={16} style={{ color: 'var(--accent-success-text, #7dd3a0)' }} /> : status.supported && (
              <button onClick={() => { if (!job) void download(); }} disabled={!!job}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: job ? 'default' : 'pointer', background: 'var(--accent-violet, #7c4dff)', border: 'none', color: 'var(--text-on-accent, #fff)' }}>
                {job ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                {job ? `${job.pct}%` : t('video.tools.download', { size: String(mb ?? '?') })}
              </button>
            )}
          </div>
          {job && (
            <div style={{ padding: '4px 2px 2px' }}>
              <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${job.pct}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
              </div>
              {(() => {
                const line = downloadLine(job, Date.now() - job.startedAt, t);
                return line && <div style={{ ...settingsSub, marginTop: 5, fontVariantNumeric: 'tabular-nums' }}>{line}</div>;
              })()}
            </div>
          )}
          {status.installed && (
            <div style={{ ...row, fontSize: 12.5 }}>
              <span style={{ color: 'var(--text-muted)' }}>{t('video.encoder.label')}</span>
              <span style={{ marginLeft: 'auto', color: 'var(--text-primary)' }}>
                {encoder === null ? <><Loader2 size={12} className="animate-spin" /> {t('video.encoder.probing')}</>
                  : (ENCODERS as readonly string[]).includes(encoder) ? t(`video.encoder.${encoder.replace(/-/g, '_')}`) : encoder}
              </span>
            </div>
          )}
          {err && <p role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text, #f87171)', margin: 0 }}>{err}</p>}
          </SettingsCard>
          <SettingsCard title={t('video.splat.section')}><SplatSection ffmpegInstalled={status.installed} /></SettingsCard>
          <SettingsCard title={t('video.forge3d.section')}><Forge3dSection /></SettingsCard>
        </>
      )}
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="video" id="nvidia" active={tab === 'nvidia'}>
        {nvidiaVisited && <NvidiaSettings />}
      </SettingsTabPanel>
    </div>
  );
}
