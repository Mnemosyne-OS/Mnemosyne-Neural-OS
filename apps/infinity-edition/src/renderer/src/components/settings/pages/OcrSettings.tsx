// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OcrSettings — pick + install a local OCR engine for scanned PDFs and images.
 * Every engine is free since 2026-12-03, the heavy/GPU one (MinerU) included.
 * Mirrors the STT model-manager pattern (SttSection): install / ready / remove +
 * progress.
 *
 * 2026-10-22, the shape of the other settings pages: the engines in one card,
 * one line under each control. No tabs: one list does not need them. The texts
 * address nobody (no tu, no vous).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Check, Trash2, Cpu, Zap, Hourglass } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { EngineUpdateNotice, type EngineUpdate } from '../EngineUpdateNotice';
import { explainIpcError, orNoReason, type ErrorTable } from '../../../lib/ipcErrors';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';
import { VisionReaderCard } from './VisionReaderCard';
import { OcrCompareCard } from './OcrCompareCard';

/**
 * Everything `ocr:download` / `ocr:extract` refuse with, except
 * ALREADY_INSTALLING, which is not a failure and is handled at its call site.
 */
const OCR_ERROR_KEYS: ErrorTable = {
  ANOTHER_INSTALL_RUNNING: 'ocr.busy',
  LICENSE_REQUIRED: 'ocr.licenseRequired',
  OCR_WINDOWS_X64_ONLY: 'ocr.windowsOnly',
  OCR_GLM_IMAGE_TYPE: 'ocr.glmImageType',
  OCR_LIGHTON_IMAGE_TYPE: 'ocr.lightonImageType',
};

interface EngineInfo { id: string; label: string; gpu: boolean; blurb?: 'light' | 'heavy' | 'glm' | 'lighton'; available?: boolean; reason?: 'PLATFORM' }

/** What an engine row reads from the page: its translator, its state and its actions. */
interface EngineRowContext {
  t: (key: string, vars?: Record<string, string | number>) => string;
  ready: Record<string, boolean>;
  active: string;
  dl: { engine: string; pct: number; stage?: string } | null;
  updates: Record<string, EngineUpdate | null>;
  pickActive: (engine: string) => Promise<void>;
  install: (engine: string) => Promise<void>;
  removeButton: (id: string) => JSX.Element;
  stageLabel: (s?: string) => string;
}

/** One engine: the radio, its name and blurb, its action, then its update notice or install progress. */
function engineRowView(e: EngineInfo, ctx: EngineRowContext) {
  const { t, ready, active, dl, updates, pickActive, install } = ctx;
  const isReady = !!ready[e.id];
  const isActive = active === e.id;
  const downloading = dl?.engine === e.id;
  return (
    <div key={e.id} style={{ marginBottom: 10 }}>
    <div
      onClick={() => pickActive(e.id)}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: 12,
        cursor: isReady ? 'pointer' : 'default',
        background: isActive && isReady ? 'var(--nav-btn-active, var(--bg-surface-hover))' : 'var(--bg-surface)',
        border: `1.5px solid ${isActive && isReady ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
      }}
    >
      <span style={{ width: 16, flexShrink: 0, color: 'var(--accent-violet, #7c4dff)' }}>{isActive && isReady ? '●' : '○'}</span>
      {e.gpu ? <Zap size={16} color="var(--accent-warning-text, #e0a030)" /> : <Cpu size={16} color="var(--text-muted)" />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, color: 'var(--text-primary)', fontWeight: isActive ? 600 : 500 }}>
          {e.label}
          {isActive && isReady && <span style={{ fontSize: 10, color: 'var(--accent-success-text, #7dd3a0)', marginLeft: 8 }}>· {t('ocr.active')}</span>}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.4 }}>
          {t(`ocr.${e.blurb ?? (e.gpu ? 'heavy' : 'light')}`)}
        </div>
      </div>

      {engineRowAction(e, ctx, isReady, downloading)}
    </div>

    {isReady && !downloading && (
      <EngineUpdateNotice update={updates[e.id]} onUpdate={() => install(e.id)} />
    )}

    {engineInstallProgress(ctx, downloading)}

    </div>
  );
}

/** The right of a row: ready (with its remove button), not runnable on this machine, or the install button. */
function engineRowAction(e: EngineInfo, ctx: EngineRowContext, isReady: boolean, downloading: boolean) {
  const { t, dl, install, removeButton } = ctx;
  return isReady ? (
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }} onClick={(ev) => ev.stopPropagation()}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent-success-text, #7dd3a0)' }}>
          <Check size={14} /> {t('ocr.ready')}
        </span>
        {/* « Test » moved into the compare card (doc 240), which tries
            every engine on the same pages. The remove button asks a
            second click (ocr-vision-one-click-delete, 2026-11-14). */}
        {removeButton(e.id)}
      </span>
    ) : e.available === false ? (
      // This machine cannot run it (GLM-OCR's binary is Windows x64 for now):
      // say so where the install button would be, never offer an install
      // that is bound to fail.
      <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0, maxWidth: 220, textAlign: 'right', lineHeight: 1.4 }}>
        {t('ocr.windowsOnly')}
      </span>
    ) : (
      <button
        onClick={(ev) => { ev.stopPropagation(); if (!downloading) install(e.id); }}
        disabled={downloading}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0,
          cursor: downloading ? 'default' : 'pointer', fontSize: 11.5,
          background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
        }}
      >
        {downloading ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
        {downloading ? `${t('ocr.installing')} ${dl?.pct ?? 0}%` : t('ocr.install')}
      </button>
  );
}

/** The install bar under the row of the engine being installed. */
function engineInstallProgress(ctx: EngineRowContext, downloading: boolean) {
  const { dl, stageLabel } = ctx;
  return downloading && (
    <div style={{ padding: '10px 14px 2px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Loader2 size={12} className="mnemo-spin" /> {stageLabel(dl?.stage)}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>{dl?.pct ?? 0}%</span>
      </div>
      <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${dl?.pct ?? 0}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
      </div>
    </div>
  );
}

export default function OcrSettings() {
  const { t } = useI18n();
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [active, setActive] = useState('rapidocr');
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [updates, setUpdates] = useState<Record<string, EngineUpdate | null>>({});
  const [dl, setDl] = useState<{ engine: string; pct: number; stage?: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [pendingPdfs, setPendingPdfs] = useState(0);
  /**
   * 2026-11-14 (ocr-vision-one-click-delete): removing an engine deletes up to
   * ~1.4 GB that must be downloaded again, and it ran on one click of a 13 px
   * bin 8 px from « Test ». Now the house two-step: the first click arms the
   * engine's button for 4 s and its label becomes the confirmation, the second
   * one removes.
   */
  const [armedRemove, setArmedRemove] = useState<string | null>(null);
  const removeArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (removeArmTimer.current) clearTimeout(removeArmTimer.current);
  }, []);

  // Map each backend install stage to a friendly, localized label.
  const STAGE_KEY: Record<string, string> = {
    venv: 'env', pip: 'deps', torch: 'gpu', mineru: 'engine', ocr: 'engine', pdf: 'engine', models: 'models', warm: 'final', done: 'final',
  };
  const stageLabel = (s?: string) => t('ocr.stage.' + (s ? (STAGE_KEY[s] ?? 'final') : 'env'));

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.ocr.engines();
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'ocr:engines returned no data');
      setEngines(res.data.engines);
      setActive(res.data.active);
      setPendingPdfs(res.data.pendingPdfs ?? 0);
      const map: Record<string, boolean> = {};
      const upd: Record<string, EngineUpdate | null> = {};
      for (const e of res.data.engines) {
        try { const st = await window.mnemo.ocr.status(e.id); map[e.id] = !!st?.data?.ready; upd[e.id] = st?.data?.update ?? null; }
        catch (statusErr) { console.error('[OCR-SETTINGS] status failed for', e.id, statusErr); map[e.id] = false; upd[e.id] = null; }
      }
      setReady(map);
      setUpdates(upd);
      setLoadState('ready');
    } catch (loadErr) {
      console.error('[OCR-SETTINGS] engines refresh failed:', loadErr);
      setLoadState('error');
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Persist the install bar across navigation: the setup runs in main and keeps
  // going even if this page unmounts, so seed from the live install state and then
  // follow the progress stream (clearing when a stage reports 'done').
  useEffect(() => {
    let mounted = true;
    window.mnemo.ocr.installState().then(r => { if (mounted && r?.data) setDl(r.data); }).catch(() => { /* none */ });
    const off = window.mnemo.ocr.onDownloadProgress((p) => {
      if (!mounted) return;
      if (p.stage === 'done' || p.pct >= 100) { setDl(null); void refresh(); }
      else setDl({ engine: p.engine, pct: p.pct, stage: p.stage });
    });
    return () => { mounted = false; off(); };
  }, [refresh]);

  const install = async (engine: string) => {
    setErr(null); setDl({ engine, pct: 0 });
    const res = await window.mnemo.ocr.download(engine);
    if (res?.success) {
      const act = await window.mnemo.ocr.setActive(engine);
      if (!act?.success) setErr(explainIpcError(act?.error, t, orNoReason(t), OCR_ERROR_KEYS));
      setDl(null); await refresh();
    }
    // ALREADY_INSTALLING is not a failure: the progress bar is already saying it.
    else if (res?.error === 'ALREADY_INSTALLING') { /* progress already shown */ }
    else { setErr(explainIpcError(res?.error, t, orNoReason(t), OCR_ERROR_KEYS)); setDl(null); }
  };

  // Both handlers below are `ipcMain.handle`s that catch their own throws and
  // answer `{ success: false, error }` — so a `try/catch` around them sees
  // NOTHING, and the old code took a refusal for a success.
  const remove = async (engine: string) => {
    setRemoving(engine);
    setErr(null);
    try {
      const res = await window.mnemo.ocr.deleteEngine(engine);
      if (!res?.success) setErr(explainIpcError(res?.error, t, orNoReason(t), OCR_ERROR_KEYS));
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setRemoving(null); }
  };

  /** First click arms (4 s), second click removes: see `armedRemove`. */
  const onRemoveClick = (engine: string) => {
    if (removing) return;
    if (armedRemove !== engine) {
      setArmedRemove(engine);
      if (removeArmTimer.current) clearTimeout(removeArmTimer.current);
      removeArmTimer.current = setTimeout(() => setArmedRemove(null), 4000);
      return;
    }
    if (removeArmTimer.current) clearTimeout(removeArmTimer.current);
    setArmedRemove(null);
    void remove(engine);
  };

  const pickActive = async (engine: string) => {
    if (!ready[engine]) return;
    const previous = active;
    setActive(engine);
    setErr(null);
    try {
      const res = await window.mnemo.ocr.setActive(engine);
      // Put the radio BACK on a refusal: leaving it on the engine the user
      // clicked shows a choice that was never stored, and the old one comes
      // back at the next refresh with nothing said in between.
      if (!res?.success) {
        setActive(previous);
        setErr(explainIpcError(res?.error, t, orNoReason(t), OCR_ERROR_KEYS));
      }
    } catch (e) {
      setActive(previous);
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  /**
   * Doc 240: « Keep this one » in the compare card. Throws the refusal in the
   * page's own words, so the card shows why the engine was not kept.
   */
  const keepEngine = async (engine: string): Promise<void> => {
    const res = await window.mnemo.ocr.setActive(engine);
    if (!res?.success) throw new Error(explainIpcError(res?.error, t, orNoReason(t), OCR_ERROR_KEYS));
    setActive(engine);
    await refresh();
  };

  /** The two-click remove button, shared by the engine rows and the compare card's cleanup. */
  const removeButton = (id: string) => (
    <button
      onClick={() => onRemoveClick(id)} disabled={removing !== null}
      data-testid={`ocr-remove-${id}`}
      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, fontSize: 12,
        cursor: removing !== null ? 'default' : 'pointer',
        background: armedRemove === id ? 'var(--accent-danger-bg)' : 'transparent',
        border: `1px solid ${armedRemove === id ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
        color: armedRemove === id ? 'var(--accent-danger-text)' : 'var(--text-secondary)' }}
    >
      {removing === id ? <Loader2 size={13} className="mnemo-spin" /> : <Trash2 size={13} />}
      {armedRemove === id ? t('ocr.removeConfirm') : t('ocr.remove')}
    </button>
  );

  const engineRow = (e: EngineInfo) => engineRowView(e, { t, ready, active, dl, updates, pickActive, install, removeButton, stageLabel });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('ocr.title')} subtitle={t('ocr.subtitle')} />

      <div style={settingsCardGrid}>
      <SettingsCard wide title={t('ocr.engine')}>
      {loadState === 'loading' && <SettingsLoader label={t('ocr.loading')} />}
      {loadState === 'error' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 12, fontSize: 12.5,
          background: 'var(--bg-surface)', border: '1.5px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
          <span>{t('ocr.loadError')}</span>
          <button
            onClick={() => { setLoadState('loading'); void refresh(); }}
            style={{ padding: '5px 12px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
              background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {t('ocr.retry')}
          </button>
        </div>
      )}
      {loadState === 'ready' && <div>{engines.map(engineRow)}</div>}

      {pendingPdfs > 0 && (
        <div style={{
          padding: '11px 13px', borderRadius: 10, fontSize: 11.5, lineHeight: 1.5,
          background: 'var(--accent-warning-bg, rgba(255,160,40,0.08))',
          border: '1px solid var(--accent-warning-border, rgba(255,160,40,0.18))',
          color: 'var(--accent-warning-text)',
          display: 'flex', alignItems: 'flex-start', gap: '7px',
        }}>
          <Hourglass size={13} style={{ flexShrink: 0, marginTop: '1px' }} /> {pendingPdfs} {t('ocr.pendingNote')}
        </div>
      )}

      {/* 2026-11-14 (ocr-python-note-false): « Python 3.10+ required » is gone.
          The app installs its own Python (main/models/managedPython), so the
          line sent people to install one by hand for nothing. */}
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('ocr.note')}
      </div>

      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-hover, #ff6666)' }}>⚠ {err}</div>}
      </SettingsCard>

      {loadState === 'ready' && (
        <OcrCompareCard
          engines={engines} ready={ready} active={active}
          onKeep={keepEngine} removeButton={removeButton} errorKeys={OCR_ERROR_KEYS}
        />
      )}

      <VisionReaderCard />
      </div>
    </div>
  );
}
