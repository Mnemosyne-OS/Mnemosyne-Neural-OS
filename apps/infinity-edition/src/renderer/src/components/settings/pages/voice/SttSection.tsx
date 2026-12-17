// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SttSection — speech-to-text: default engine (local Whisper / cloud) and
 * per-model download management. Owns its own STT state.
 */
import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, Check, Cpu, Zap, Trash2, ChevronDown, ChevronRight } from 'lucide-react';
import { STT_MODELS, readSttModel, writeSttModel, isGpuSidecarModel, rankSttModels, sttNpuOffered } from '../../../widgets/chat/sttModels';
import { vendorOf, type GpuController } from '../gpuVendorModel';
import type { SttEngine } from '../../../widgets/chat/useSpeechToText';
import { sectionLabel } from './voiceSharedValues';
import { explainIpcError, orNoReason } from '../../../../lib/ipcErrors';
import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import { VOICE_ERROR_KEYS } from './voiceErrors';
import { EngineUpdateNotice, type EngineUpdate } from '../../EngineUpdateNotice';

const ENGINE_KEY = 'mnemo:chat_stt_engine';

/** Why the first model leads: the NVIDIA card, the NPU (doc 295), or the light model on the CPU. */
function recommendedWhyKey(hasNvidia: boolean | null, first: { engine?: string } | undefined): string {
  if (hasNvidia) return 'voice.recommendedWhyNvidia';
  return first?.engine === 'npu' ? 'voice.recommendedWhyNpu' : 'voice.recommendedWhyCpu';
}

interface SttSectionProps {
  t: (key: string) => string;
}

export function SttSection({ t }: SttSectionProps) {
  const [engine, setEngine] = useState<SttEngine>(() => {
    // The WRITE below is guarded and the read used to not be. This runs in a
    // useState initializer, so a throwing accessor (private context, blocked
    // site data) took the whole Voice tab down with it.
    try { return localStorage.getItem(ENGINE_KEY) === 'local' ? 'local' : 'cloud'; }
    catch (err) { console.warn('[stt] could not read the engine preference:', err); return 'cloud'; }
  });
  const [selected, setSelected] = useState<string>(readSttModel);
  /**
   * `undefined` = NOT ANSWERED YET. Deliberately not a boolean: a probe that
   * threw used to be written down as `false`, so every model on disk offered a
   * fresh multi-gigabyte download and the page said so with a straight face.
   */
  const [downloadedMap, setDownloadedMap] = useState<Record<string, boolean | undefined>>({});
  /** Whether the status probe has answered at all — the cloud/GPU lines depend on it. */
  const [probe, setProbe] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [cloud, setCloud] = useState<{ ready: boolean; provider: string }>({ ready: false, provider: '' });
  const [gpu, setGpu] = useState<{ ready: boolean; device: string; hasNvidia: boolean; cudaLibs: boolean }>({ ready: false, device: '', hasNvidia: false, cudaLibs: false });
  // Recipe update for the faster-whisper engine (main/models/engineRecipe.ts).
  const [gpuUpdate, setGpuUpdate] = useState<EngineUpdate | null>(null);
  // Whether this machine has an Intel NPU (doc 295): the hint, then OpenVINO's word.
  const [npu, setNpu] = useState<{ hint: boolean; seen: boolean | null } | null>(null);
  const [dl, setDl] = useState<{ id: string; pct: number } | null>(null);
  const [setup, setSetup] = useState<{ pct: number; stage?: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(() => readSttStatus({ setDownloadedMap, setProbe, setCloud, setGpu, setGpuUpdate, setNpu }), []);

  useEffect(() => { refresh(); }, [refresh]);

  // An NVIDIA card, from the machine's graphics controllers. Not stt.status
  // alone: it says « no NVIDIA » until the GPU engine is installed, so a fresh
  // install would have been told to prefer the small models. null = not read.
  const [nvidiaCard, setNvidiaCard] = useState<boolean | null>(null);
  useEffect(() => readNvidiaCard(setNvidiaCard), []);

  const pickEngine = (e: SttEngine) => { setEngine(e); try { localStorage.setItem(ENGINE_KEY, e); } catch { /* ignore */ } };
  const pickModel = (id: string) => {
    setSelected(id);
    writeSttModel(id);
    // The NPU process starts now rather than at the first order (~7.5 s load, doc 295 §3.2).
    if (STT_MODELS.find(m => m.id === id)?.engine === 'npu' && downloadedMap[id] === true) {
      window.mnemo.stt.warmGpu(id).catch((e: unknown) => console.warn('[stt] NPU Whisper warm-up failed:', e));
    }
  };

  const installGpuEngine = async (): Promise<boolean> => {
    setErr(null); setSetup({ pct: 0 });
    // Install-specific label so the global header reads as an installation.
    const label = t('voice.gpuEngineInstalling');
    const off = window.mnemo.stt.onSetupGpuProgress((p) => setSetup({ pct: p.pct, stage: p.stage }));
    try {
      const res = await window.mnemo.stt.setupGpu(label);
      if (!res?.success) { setErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS)); return false; }
      await refresh();
      return true;
    } catch (e) {
      // `try/finally` alone let a rejected invoke through: the panel cleaned up
      // and said nothing at all about the install that never started.
      setErr(e instanceof Error ? e.message : String(e));
      return false;
    } finally { off(); setSetup(null); }
  };

  const enableGpuAccel = async () => {
    setErr(null); setSetup({ pct: 0 });
    const label = t('voice.enablingGpu');
    const off = window.mnemo.stt.onSetupGpuProgress((p) => setSetup(p.stage === 'done' ? null : { pct: p.pct, stage: p.stage }));
    try {
      const res = await window.mnemo.stt.enableGpu(label);
      if (!res?.success) setErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      await refresh();
    } catch (e) {
      // `try/finally` alone let a rejected invoke through: the panel cleaned up
      // and said nothing at all about the install that never started.
      setErr(e instanceof Error ? e.message : String(e));
    } finally { off(); setSetup(null); }
  };

  const download = async (id: string) => {
    setErr(null); setDl({ id, pct: 0 });
    // Large models need the GPU engine. Rather than a separate manual step,
    // clicking Download installs the engine first (if missing), then fetches
    // the model — one action, no "now what?" gap after the engine install.
    if (isGpuSidecarModel(id) && !gpu.ready) {
      const ok = await installGpuEngine();
      if (!ok) { setDl(null); return; }
    }
    const label = STT_MODELS.find(m => m.id === id)?.label ?? id;
    const off = window.mnemo.stt.onDownloadProgress((p) => {
      const prog = p as { progress?: number };
      if (typeof prog?.progress === 'number') setDl({ id, pct: Math.round(prog.progress) });
    });
    // A large model may first auto-install the CUDA libs (NVIDIA GPU without
    // cuDNN); that phase reports here and shows as "Installing X%" on the row.
    const offSetup = window.mnemo.stt.onSetupGpuProgress((p) => {
      setSetup(p.stage === 'done' ? null : { pct: p.pct, stage: p.stage });
    });
    try {
      // Label rides along so the global header indicator shows a friendly name
      // and the download stays visible if the user leaves this page.
      const res = await window.mnemo.stt.downloadLocal(id, label);
      if (!res?.success) setErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { off(); offSetup(); setDl(null); setSetup(null); }
  };

  const remove = async (id: string) => {
    setErr(null); setConfirmDelete(null); setDeleting(id);
    try {
      const res = await window.mnemo.stt.deleteLocal(id);
      if (!res?.success) setErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setDeleting(null); }
  };

  const engineBtn = (e: SttEngine, label: string, sub: string) => {
    const active = engine === e;
    return (
      <button
        onClick={() => pickEngine(e)}
        style={{
          flex: 1, padding: '12px 14px', borderRadius: '10px', cursor: 'pointer', textAlign: 'left',
          background: active ? 'var(--nav-btn-active)' : 'var(--bg-surface)',
          border: `1.5px solid ${active ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
          color: 'var(--text-primary)',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: active ? 600 : 400 }}>{label}</div>
        {/* 2026-11-14 (voix-texte-10px): this line carries « needs an OpenAI or
            Gemini key », the reason the cloud does not work. 12 px, not 10. */}
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: 2 }}>{sub}</div>
      </button>
    );
  };

  // The engine probe seeing a card settles it; otherwise the controllers list.
  const hasNvidia: boolean | null = (probe === 'ok' && gpu.hasNvidia) ? true : nvidiaCard;
  const { recommended, others } = rankSttModels(hasNvidia, sttNpuOffered(npu));
  const firstSidecarId = [...recommended, ...others].find(m => m.engine === 'gpu-sidecar')?.id;
  const activeModel = STT_MODELS.find(m => m.id === selected);
  const activeDownloaded = downloadedMap[selected];   // undefined = not answered yet
  // Keep the model manager collapsed by default; force it open while any
  // download / install / delete is running so its progress stays visible.
  const modelsOpen = advanced || !!dl || !!setup || !!deleting;

  // One selectable/downloadable model row. Large models self-install the GPU
  // engine on download (no separate gate), so the button is always actionable.
  const modelRow = (m: typeof STT_MODELS[number]) => {
    const isSel = selected === m.id;
    const done = downloadedMap[m.id] === true;
    const unknown = downloadedMap[m.id] === undefined;
    const downloading = dl?.id === m.id;
    const installingEngine = downloading && !!setup; // engine phase of a big-model download
    return (
      <div
        key={m.id}
        onClick={() => pickModel(m.id)}
        style={{
          display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '10px', cursor: 'pointer',
          background: isSel ? 'var(--nav-btn-active)' : 'var(--bg-surface)',
          border: `1.5px solid ${isSel ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
        }}
      >
        <span style={{ width: 16, flexShrink: 0, color: 'var(--accent-violet, #7c4dff)' }}>{isSel ? '●' : '○'}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
            {m.label} <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>· {m.size}</span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: 2 }}>{t(m.noteKey)}</div>
        </div>
        {unknown && !downloading ? (
          // Neither "on disk" nor "missing" — offering Download here is how the
          // page invited a fresh multi-gigabyte fetch of a model already present.
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', flexShrink: 0 }}>{t('voice.checking')}</span>
        ) : done ? (
          confirmDelete === m.id ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t('voice.deleteConfirm')}</span>
              <button
                onClick={(e) => { e.stopPropagation(); remove(m.id); }}
                style={{ padding: '4px 10px', borderRadius: 6, fontSize: 11, cursor: 'pointer',
                  background: 'var(--accent-danger-bg, rgba(255,80,80,0.12))', border: '1px solid var(--accent-danger-hover, #ff6666)', color: 'var(--accent-danger-hover, #ff6666)' }}
              >{t('voice.delete')}</button>
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmDelete(null); }}
                style={{ padding: '4px 10px', borderRadius: 6, fontSize: 11, cursor: 'pointer',
                  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
              >{t('voice.cancel')}</button>
            </span>
          ) : (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent-success-text, #7dd3a0)' }}>
                <Check size={14} /> {t('voice.downloaded')}
              </span>
              <button
                onClick={(e) => { e.stopPropagation(); if (deleting !== m.id) setConfirmDelete(m.id); }}
                disabled={deleting === m.id}
                title={t('voice.deleteModel')}
                style={{ display: 'flex', alignItems: 'center', padding: 5, borderRadius: 6, cursor: deleting === m.id ? 'default' : 'pointer',
                  background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                {deleting === m.id ? <Loader2 size={13} className="mnemo-spin" /> : <Trash2 size={13} />}
              </button>
            </span>
          )
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); if (!downloading) download(m.id); }}
            disabled={downloading}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0,
              cursor: downloading ? 'default' : 'pointer', fontSize: 11,
              background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
            }}
          >
            {downloading ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
            {installingEngine
              ? `${t('voice.installing')} ${setup?.pct ?? 0}%`
              : downloading
                ? `${t('voice.downloading')} ${dl?.pct ?? 0}%`
                : (t('voice.download'))}
          </button>
        )}
      </div>
    );
  };

  // The GPU speech engine (faster-whisper), stated once, just above the first
  // large model in the list. Informational: downloading a large model installs it.
  const engineLine = engineLineView({ t, gpu, setup, probe, enableGpuAccel, gpuUpdate, installGpuEngine });
  const modelListItem = (m: typeof STT_MODELS[number]) =>
    m.id === firstSidecarId ? [engineLine, modelRow(m)] : modelRow(m);

  return (
    <>
      {/* Default engine */}
      <div>
        <div style={{ display: 'flex', gap: '10px' }}>
          {engineBtn('local', t('voice.engineLocal'),
            t('voice.engineLocalSub'))}
          {engineBtn('cloud', t('voice.engineCloud'), cloudSub(t, probe, cloud))}
        </div>

        {/* Cloud detail: which configured intelligence model powers transcription.
            Only once the probe has answered: `cloud` starts as « not ready », and
            an unread or failed probe drew « the cloud model cannot transcribe »
            with a button to the Keys over a key that may be set (review,
            2026-11-14). The tile above already says the state is unread. */}
        {engine === 'cloud' && probe === 'ok' && cloudDetail(t, cloud)}

        {/* Local detail: which model is active + whether it's ready. Keeps the
            common case ("just use it") clear without opening model management. */}
        {engine === 'local' && localDetail(t, activeModel, selected, activeDownloaded)}
      </div>

      {/* Advanced — collapsible model management (both tiers live here to keep
          the default view clean). Force-open while an operation is running. */}
      <div>
        <button
          onClick={() => setAdvanced(a => !a)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 4px',
            background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
        >
          <ChevronDown size={15} style={{ transform: modelsOpen ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
          <span style={{ fontSize: 12.5, fontWeight: 500 }}>{t('voice.advancedModels')}</span>
          <span style={{ flex: 1 }} />
          {!modelsOpen && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{recommended.length + others.length} {t('voice.modelsCount')}</span>}
        </button>

        {modelsOpen && modelsList({ t, recommended, others, hasNvidia, modelListItem, err })}
      </div>
    </>
  );
}


type SttModel = typeof STT_MODELS[number];
type CloudState = { ready: boolean; provider: string };
type GpuState = { ready: boolean; device: string; hasNvidia: boolean; cudaLibs: boolean };
/** Whether this machine has an Intel NPU (doc 295): the hint, then OpenVINO's word. */
type NpuState = { hint: boolean; seen: boolean | null };

/** What reading every model's status sets. */
interface StatusSink {
  setDownloadedMap: (v: Record<string, boolean | undefined>) => void;
  setProbe: (v: 'loading' | 'ok' | 'failed') => void;
  setCloud: (v: CloudState) => void;
  setGpu: (v: GpuState) => void;
  setGpuUpdate: (v: EngineUpdate | null) => void;
  setNpu: (v: NpuState | null) => void;
}

/** Per-model downloaded status + cloud + GPU-engine readiness; a model that answered nothing stays unread. */
async function readSttStatus(d: StatusSink): Promise<void> {
  const { setDownloadedMap, setProbe, setCloud, setGpu, setGpuUpdate, setNpu } = d;
  // Per-model downloaded status + cloud + GPU-engine readiness.
  const map: Record<string, boolean | undefined> = {};
  let answered = false;
  for (const m of STT_MODELS) {
    try {
      const res = await window.mnemo.stt.status(m.id);
      // A reply without `data` answered nothing. Writing `false` here is what
      // turned "main did not answer" into "you have not downloaded this".
      map[m.id] = res?.data ? !!res.data.localReady : undefined;
      if (res?.data) {
        answered = true;
        setCloud({ ready: res.data.cloudReady, provider: res.data.cloudProvider });
        setGpu({ ready: res.data.gpuEngineReady, device: res.data.gpuDevice, hasNvidia: res.data.gpuHasNvidia, cudaLibs: res.data.gpuCudaLibs });
        setGpuUpdate(res.data.gpuEngineUpdate ?? null);
        setNpu(res.data.npu ?? null);
      }
    } catch (err) {
      console.warn(`[stt] could not read the status of ${m.id}:`, err);
      map[m.id] = undefined;
    }
  }
  setDownloadedMap(map);
  setProbe(answered ? 'ok' : 'failed');
}

/** An NVIDIA card, from the machine's graphics controllers; null stays null when they cannot be read. */
function readNvidiaCard(setNvidiaCard: (v: boolean | null) => void): () => void {
  let alive = true;
  Promise.resolve()
    .then(() => window.mnemo?.metrics?.get?.() as Promise<{ gpuInfo?: { controllers?: GpuController[] } } | undefined>)
    .then(m => {
      const list = m?.gpuInfo?.controllers;
      if (alive && Array.isArray(list) && list.length > 0) setNvidiaCard(list.some(c => vendorOf(c) === 'nvidia'));
    })
    .catch((e: unknown) => console.warn('[stt] graphics controllers unreadable:', e));
  return () => { alive = false; };
}

/** What the GPU speech engine line reads. */
interface EngineLineCtx {
  t: (key: string) => string;
  gpu: GpuState;
  setup: { pct: number; stage?: string } | null;
  probe: 'loading' | 'ok' | 'failed';
  enableGpuAccel: () => Promise<void>;
  gpuUpdate: EngineUpdate | null;
  installGpuEngine: () => Promise<boolean>;
}

/** The GPU speech engine (faster-whisper), stated once above the first large model. */
function engineLineView(c: EngineLineCtx): JSX.Element {
  const { t, gpu, setup, probe, enableGpuAccel, gpuUpdate, installGpuEngine } = c;
  const cudaOn = gpu.ready && (gpu.device === 'cuda' || (gpu.hasNvidia && gpu.cudaLibs));
  return (
    <div key="gpu-engine-line">
      <div style={{
        padding: '10px 12px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 10,
        background: gpu.ready ? 'var(--accent-success-bg, rgba(52,199,89,0.08))' : 'var(--bg-surface)',
        border: `1px solid ${gpu.ready ? 'var(--accent-success-border, rgba(52,199,89,0.2))' : 'var(--border-subtle)'}`,
      }}>
        {cudaOn ? <Zap size={15} color="var(--accent-success-text, #7dd3a0)" /> : <Cpu size={15} color="var(--text-muted)" />}
        <div style={{ flex: 1, minWidth: 0, fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          {setup
            ? `${t('voice.gpuEngineInstalling')} · ${setup.stage ? `${setup.stage} · ` : ''}${t('voice.gpuEngineDownloadNote')}`
            : probe !== 'ok'
              // Nobody measured the engine — "downloading a model sets it
              // up for you" is a claim about a machine we could not read.
              ? t('voice.statusUnknown')
              : gpu.ready
                ? cudaOn
                  ? `${t('voice.gpuEngineReady')} · CUDA`
                  : gpu.hasNvidia
                    ? t('voice.gpuAvailable')
                    : `${t('voice.gpuEngineReady')} — ${t('voice.gpuEngineCpuNote')}`
                : t('voice.gpuEngineAuto')}
        </div>
        {gpu.ready && gpu.hasNvidia && !gpu.cudaLibs && !setup && (
          <button
            onClick={() => enableGpuAccel()}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0, cursor: 'pointer', fontSize: 11,
              background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-focus, #7c4dff)', color: 'var(--text-primary)',
            }}
          >
            <Zap size={13} /> {t('voice.enableGpu')}
          </button>
        )}
      </div>
      {gpu.ready && probe === 'ok' && (
        <div style={{ marginTop: 8 }}>
          <EngineUpdateNotice update={gpuUpdate} busy={setup !== null} onUpdate={() => { void installGpuEngine(); }} />
        </div>
      )}
    </div>
  );
}

/** The cloud tile's second line: unread, ready with its provider, or not ready. */
function cloudSub(t: (key: string) => string, probe: 'loading' | 'ok' | 'failed', cloud: CloudState): string {
  return probe !== 'ok' ? t('voice.statusUnknown')
    : cloud.ready ? `${t('voice.cloudReady')} · ${cloud.provider}`
    : t('voice.cloudNotReady');
}

/** Which configured intelligence model powers the cloud transcription, or what it needs. */
function cloudDetail(t: (key: string) => string, cloud: CloudState): JSX.Element {
  return (
    <div data-testid="stt-cloud-detail" style={{
      marginTop: 10, padding: '10px 12px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.5,
      background: cloud.ready ? 'var(--accent-success-bg)' : 'var(--accent-warning-bg)',
      border: `1px solid ${cloud.ready ? 'var(--accent-success-border)' : 'var(--accent-warning-border)'}`,
      color: cloud.ready ? 'var(--accent-success-text)' : 'var(--accent-warning-text)',
    }}>
      {cloud.ready
        ? `✓ ${t('voice.cloudUses')}: ${cloud.provider === 'openai' ? 'OpenAI whisper-1' : cloud.provider === 'gemini' ? 'Gemini' : cloud.provider === 'vertex' ? 'Gemini (Vertex)' : cloud.provider}`
        : `⚠ ${t('voice.cloudNeedsConfig')}${cloud.provider ? ` (${t('voice.cloudActive')}: ${cloud.provider})` : ''}`}
      {/* 2026-11-14 (renvois-sans-lien): the sentence names the AI page;
          the button opens its Keys tab, where OpenAI or Gemini is set up.
          Its label is the page's rail label, the one the sentence says. */}
      {!cloud.ready && (
        <button
          type="button"
          onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 8, padding: '4px 10px', borderRadius: 6,
            cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          }}
        >
          {t('nav.api')}
          <ChevronRight size={13} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Which local model is active, and whether it is ready. */
function localDetail(t: (key: string) => string, activeModel: SttModel | undefined, selected: string, activeDownloaded: boolean | undefined): JSX.Element {
  return (
    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.5,
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
      {t('voice.activeModel')}: <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{activeModel?.label ?? selected}</span>
      {' · '}
      {activeDownloaded === undefined
        ? <span style={{ color: 'var(--text-muted)' }}>{t('voice.checking')}</span>
        : activeDownloaded
          ? <span style={{ color: 'var(--accent-success-text, #7dd3a0)' }}>{t('voice.readyToUse')}</span>
          : <span style={{ color: 'var(--accent-warning-text, #e0a030)' }}>{t('voice.notDownloadedYet')}</span>}
    </div>
  );
}

/** What the model list reads. */
interface ModelsCtx {
  t: (key: string) => string;
  recommended: SttModel[];
  others: SttModel[];
  hasNvidia: boolean | null;
  modelListItem: (m: SttModel) => JSX.Element | JSX.Element[];
  err: string | null;
}

/** The best fit for this computer first, then the rest; one plain list on an unread machine. */
function modelsList(c: ModelsCtx): JSX.Element {
  const { t, recommended, others, hasNvidia, modelListItem, err } = c;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 6 }}>
      {/* Best fit for this computer first (rankSttModels), then the rest
          in order of fit. Unread machine: one plain list, no claim. */}
      {recommended.length > 0 && (
        <div data-testid="stt-recommended">
          <p style={sectionLabel}>{t('voice.recommendedModels')}</p>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 8px' }}>
            {t(recommendedWhyKey(hasNvidia, recommended[0]))}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recommended.map(m => modelListItem(m))}
          </div>
        </div>
      )}

      <div data-testid="stt-others">
        {recommended.length > 0 && <p style={sectionLabel}>{t('voice.otherModels')}</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {others.map(m => modelListItem(m))}
        </div>
      </div>

      {err && <div style={{ fontSize: 11, color: 'var(--accent-danger-hover, #ff6666)' }}>⚠ {err}</div>}
    </div>
  );
}
