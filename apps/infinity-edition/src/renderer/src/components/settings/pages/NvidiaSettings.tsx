// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NvidiaSettings — dedicated CUDA acceleration page for NVIDIA GPU owners.
 *
 * The packaged installer ships the CPU/Vulkan llama backends by default (the
 * heavy CUDA binaries were dropped to keep the download small). NVIDIA users can
 * opt into GPU acceleration here.
 *
 * SAFE-BY-DESIGN: the toggle flips `local.gpuBackend` between 'auto' (ON) and
 * 'cpu' (OFF) — NOT a hard 'cuda'. 'auto' makes the worker try CUDA FIRST and
 * then fall back to Vulkan/CPU on its own (see llama.worker.ts), so enabling this
 * can never brick local inference even when the CUDA backend binaries are absent.
 * Forcing 'cuda' would throw when unavailable — we deliberately avoid it.
 *
 * Self-contained: reads/writes the model config over IPC, detects the NVIDIA card
 * from the metrics GPU controllers, and warns when no NVIDIA GPU is present.
 *
 * 2026-10-22, the shape of the other settings pages: three cards — the card
 * and CUDA, why it is worth it, and the text encoder on the card.
 *
 * 2026-10-23, no longer a page: the NVIDIA tab of Settings › Video (one rail
 * entry fewer, the graphics card next to the encoder that uses it). It renders
 * its cards only; the tab panel lays them out, the page carries the header.
 *
 * 2026-10-23, AMD and Intel too (the tab is now « GPU »): the banner names
 * whatever card is there (settings/pages/gpuVendorModel), the switch speaks of Vulkan
 * when the card is not an NVIDIA one, and a line says the backend the local
 * model REALLY loaded on, read from `model:getStatus`.
 */
import { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { Toggle } from './voice/voiceShared';
import EmbedSpaceSection from './EmbedSpaceSection';
import { SettingsCard } from '../SettingsCard';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { BetaBadge } from '../BetaBadge';
import { pickCard, loadView, backendLabel, type GpuController, type LoadView } from './gpuVendorModel';

/** Official NVIDIA "eye" mark, in the brand green (#76B900). */
function NvidiaLogo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="NVIDIA">
      <path
        fill="#76B900"
        d="M189 202v-38c4-.3 8-.5 12-.5 104-3 172 89 172 89s-73 101-152 101c-11 0-21-2-32-5V314c40 6 48-11 72-51l-53-44c-7 6-13 15-21 27v-44zm0-125v57l12-1c144-9 238 118 238 118s-108 131-220 131c-10 0-20-1-30-3v35c8 1 17 2 26 2 105 0 181-54 254-117 12 10 62 33 72 44-70 58-232 105-324 105-9 0-17-1-25-1V77h-3zm0 373v30c-97-17-124-118-124-118s47-52 124-56v33h-1c-40-5-72 33-72 33s18 65 73 78z"
      />
    </svg>
  );
}

export default function NvidiaSettings() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(false);
  const [changed, setChanged] = useState(false);
  /**
   * The graphics controllers, and how far the question got.
   *
   * `probing` is not cosmetic: the banner used to render as soon as the CONFIG
   * call answered, while the metrics call was still in flight, so every machine
   * flashed "No NVIDIA GPU detected" — and a metrics call that threw left that
   * sentence standing forever, on a probe that never ran. A card that is not
   * there and a list nobody could read are different answers and get different
   * words.
   */
  const [gpuProbe, setGpuProbe] = useState<'probing' | 'read' | 'unreadable'>('probing');
  const [gpus, setGpus] = useState<GpuController[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  /** The local model's last load, as main reports it; `undefined` while asking. */
  const [load, setLoad] = useState<LoadView | null | undefined>(undefined);

  // ── Load current backend + GPU list ────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    void readGpuSetup(() => cancelled, { setEnabled, setError, setLoaded, setGpus, setGpuProbe });
    return () => { cancelled = true; };
  }, []);

  // The backend the local model loaded on: measured by the worker, never guessed.
  useEffect(() => {
    let cancelled = false;
    readLoad(() => cancelled, setLoad);
    return () => { cancelled = true; };
  }, []);

  const picked = pickCard(gpus);
  const nvidiaGpu = picked?.vendor === 'nvidia' ? picked.card : undefined;
  const otherGpu = picked && picked.vendor !== 'nvidia' ? picked.card : undefined;
  const loadLine = loadLineOf(t, load);
  const vram = (g: GpuController) => (g.vramTotal ? ` · ${Math.round(g.vramTotal)} MB VRAM` : '');

  const toggle = useCallback(() => saveBackend(!enabled, { setEnabled, setChanged, setError }), [enabled]);

  return (
    <>
      <SettingsCard title={t('nvidia.card.gpu')} aside={<NvidiaLogo size={22} />}>
      {/* GPU detection line — three answers, three sentences. */}
      {loaded && detectionLine({ t, nvidiaGpu, otherGpu, picked, gpuProbe, vram })}

      {/* CUDA toggle */}
      {/* CUDA only exists on an NVIDIA card; anywhere else the same switch means Vulkan. */}
      <Toggle
        label={otherGpu ? t('nvidia.gpuToggleLabel') : t('nvidia.toggleLabel')}
        sub={otherGpu ? t('nvidia.gpuToggleSub') : t('nvidia.toggleSub')}
        on={enabled}
        onToggle={toggle}
      />

      {/* What the local model really loaded on (the worker's own report). */}
      {loadLine && (
        <div data-testid="gpu-load" style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
          {loadLine}
          {load && load.kind === 'gpu' && load.partial && (
            <div style={{ color: 'var(--accent-warning-text, #ff9800)', marginTop: 2 }}>{t('nvidia.load.partial')}</div>
          )}
        </div>
      )}

      {/* Restart notice + one-click relaunch */}
      {changed && restartNotice({ t, restarting, setRestarting, setError })}

      {/* Error state */}
      {error && (
        <div role="alert" style={{
          padding: '10px 12px', borderRadius: 8, fontSize: 11, lineHeight: 1.4,
          background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
          border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.2))',
          color: 'var(--accent-danger-text, #ff5555)',
        }}>
          {t('nvidia.error')} {error}
        </div>
      )}
      </SettingsCard>

      {/* Why CUDA is better: said only where CUDA can exist (or where no card was recognised). */}
      {!otherGpu && whyCard(t)}

      {/* The text encoder on the card (doc 160): its own state, its own card.
          It runs on NVIDIA only (embedGpuSidecar needs nvidia-smi): under an AMD or
          Intel card read as such it would only answer « no NVIDIA card », so it is
          left out. An unread list keeps it, the machine may well have one. */}
      {!otherGpu && (
        <SettingsCard wide title={t('nvidia.embed.title')} aside={<BetaBadge />}><EmbedSpaceSection /></SettingsCard>
      )}
    </>
  );
}


type Translate = ReturnType<typeof useI18n>['t'];

/** What reading the config and the card sets. */
interface SetupSink {
  setEnabled: (v: boolean) => void;
  setError: (v: string | null) => void;
  setLoaded: (v: boolean) => void;
  setGpus: (v: GpuController[]) => void;
  setGpuProbe: (v: 'probing' | 'read' | 'unreadable') => void;
}

/** Reads the backend switch, then the graphics controllers; a list nobody could read is said as such. */
async function readGpuSetup(isCancelled: () => boolean, d: SetupSink): Promise<void> {
  const { setEnabled, setError, setLoaded, setGpus, setGpuProbe } = d;
  try {
    const cfg = (await withIpcTimeout(Promise.resolve(window.mnemo?.model?.getConfig?.()), 'model.getConfig')) as
      | { local?: { gpuBackend?: string } }
      | undefined;
    // Anything but explicit 'cpu' means GPU acceleration is on (default 'auto').
    if (!isCancelled() && cfg) setEnabled((cfg.local?.gpuBackend ?? 'auto') !== 'cpu');
  } catch (err) {
    if (!isCancelled()) setError(String(err));
  } finally {
    if (!isCancelled()) setLoaded(true);
  }
  try {
    const metrics = (await withIpcTimeout(Promise.resolve(window.mnemo?.metrics?.get?.()), 'metrics.get')) as
      | { gpuInfo?: { controllers?: GpuController[] } }
      | undefined;
    if (isCancelled()) return;
    const controllers = metrics?.gpuInfo?.controllers;
    // An empty list is not a reading either: systeminformation returns one
    // on hosts where it cannot enumerate, and "no controllers at all" is
    // not a machine anyone is running this on.
    if (Array.isArray(controllers) && controllers.length > 0) {
      setGpus(controllers);
      setGpuProbe('read');
    } else {
      setGpuProbe('unreadable');
    }
  } catch (err) {
    // Still best-effort — the toggle works without detection — but the
    // failure is SAID, not turned into a verdict about the hardware.
    if (!isCancelled()) setGpuProbe('unreadable');
    console.error('[NvidiaSettings] metrics.get failed — GPU list unknown:', err);
  }
}

/** The backend the local model loaded on: measured by the worker, never guessed. */
function readLoad(isCancelled: () => boolean, setLoad: (v: LoadView | null | undefined) => void): void {
  withIpcTimeout(Promise.resolve(window.mnemo?.model?.getStatus?.()), 'model.getStatus').then(
    (status) => { if (!isCancelled()) setLoad(loadView(status)); },
    (err: unknown) => {
      if (!isCancelled()) setLoad(null);
      console.error('[NvidiaSettings] model.getStatus failed — backend unknown:', err);
    },
  );
}

/** The line saying what the local model really loaded on; null while asking. */
function loadLineOf(t: Translate, load: LoadView | null | undefined): string | null {
  return load === undefined ? null
    : load === null ? t('nvidia.load.unreadable')
    : load.kind === 'none' ? t('nvidia.load.none')
    : load.kind === 'cpu' ? t('nvidia.load.cpu')
    : load.gpuLayers !== null && load.totalLayers !== null
      ? t('nvidia.load.gpuLayers', { backend: backendLabel(load.backend), gpu: load.gpuLayers, total: load.totalLayers })
      : t('nvidia.load.gpu', { backend: backendLabel(load.backend) });
}

/** Flips the backend: ON is auto (CUDA first, with its fallback), OFF is CPU; a refusal reverts the switch. */
async function saveBackend(next: boolean, d: { setEnabled: (v: boolean) => void; setChanged: (v: boolean) => void; setError: (v: string | null) => void }): Promise<void> {
  const { setEnabled, setChanged, setError } = d;
  setEnabled(next);
  setChanged(true);
  setError(null);
  try {
    // Shallow-merged in the main process — resend the whole `local` block so we
    // don't drop the active model / engine when flipping the backend.
    const cfg = (await withIpcTimeout(Promise.resolve(window.mnemo?.model?.getConfig?.()), 'model.getConfig')) as
      | { local?: Record<string, unknown> }
      | undefined;
    // ON → 'auto' (CUDA-preferred WITH graceful Vulkan/CPU fallback), never a
    // hard 'cuda' that could fail to load. OFF → 'cpu' (deterministic baseline).
    const res = await withIpcTimeout(Promise.resolve(window.mnemo?.model?.saveConfig?.({
      local: { ...(cfg?.local ?? {}), gpuBackend: next ? 'auto' : 'cpu' },
    })), 'model.saveConfig');
    // `model:saveConfig` answers a refusal instead of throwing: without this
    // the switch stayed flipped and asked for a restart over a backend that
    // was never stored.
    if (res && res.success === false) throw new Error(res.error ?? 'save refused');
  } catch (err) {
    setError(String(err));
    setEnabled(!next); // revert optimistic state on failure
    setChanged(false);
  }
}

/** The relaunch: the app exits on success, so only a failure comes back here. */
async function restartApp(setRestarting: (v: boolean) => void, setError: (v: string | null) => void): Promise<void> {
  setRestarting(true);
  try {
    const res = await window.mnemo?.system?.restart?.();
    // The app exits on success, so this only runs if the relaunch failed.
    if (res && res.success === false) {
      setError(res.error ?? 'restart failed');
      setRestarting(false);
    }
  } catch (err) {
    setError(String(err));
    setRestarting(false);
  }
}

/** The card detected: NVIDIA, another vendor, none, or a list nobody could read. */
function detectionLine(c: { t: Translate; nvidiaGpu: GpuController | undefined; otherGpu: GpuController | undefined; picked: ReturnType<typeof pickCard>; gpuProbe: 'probing' | 'read' | 'unreadable'; vram: (g: GpuController) => string }): JSX.Element {
  const { t, nvidiaGpu, otherGpu, picked, gpuProbe, vram } = c;
  return (
    <div data-testid="nvidia-detection" style={{
      padding: '10px 12px', borderRadius: 10, border: '1px solid',
      borderColor: nvidiaGpu ? 'color-mix(in srgb, var(--brand-nvidia, #8fce00) 35%, transparent)'
        : otherGpu ? 'color-mix(in srgb, var(--accent-success-text, #7dd3a0) 35%, transparent)' : 'var(--border-subtle)',
      background: nvidiaGpu ? 'color-mix(in srgb, var(--brand-nvidia, #8fce00) 8%, transparent)'
        : otherGpu ? 'color-mix(in srgb, var(--accent-success-text, #7dd3a0) 8%, transparent)' : 'var(--bg-void, rgba(0,0,0,0.18))',
      display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5,
      color: nvidiaGpu ? 'var(--brand-nvidia, #8fce00)' : otherGpu ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)',
    }}>
      <span style={{ fontSize: 16 }}>{picked ? '✓' : 'ⓘ'}</span>
      <span>
        {gpuProbe === 'probing' ? t('nvidia.detecting')
          : gpuProbe === 'unreadable' ? t('nvidia.detectUnknown')
          : nvidiaGpu ? `${t('nvidia.detected')} ${nvidiaGpu.model || 'NVIDIA GPU'}${vram(nvidiaGpu)}`
          : otherGpu ? `${t('nvidia.detectedOther')} ${otherGpu.model || otherGpu.vendor || 'GPU'}${vram(otherGpu)}`
          : t('nvidia.noneDetected')}
      </span>
    </div>
  );
}

/** The restart notice and its one-click relaunch. */
function restartNotice(c: { t: Translate; restarting: boolean; setRestarting: (v: boolean) => void; setError: (v: string | null) => void }): JSX.Element {
  const { t, restarting, setRestarting, setError } = c;
  return (
    <div style={{
      padding: '12px 14px', borderRadius: 8, fontSize: 12, lineHeight: 1.4,
      background: 'var(--accent-warning-bg, rgba(255,152,0,0.08))',
      border: '1px solid var(--accent-warning-border, rgba(255,152,0,0.2))',
      color: 'var(--accent-warning-text, #ff9800)',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    }}>
      <span>⚠ {t('nvidia.restartNotice')}</span>
      <button
        onClick={() => restartApp(setRestarting, setError)}
        disabled={restarting}
        style={{
          flexShrink: 0, padding: '7px 16px', borderRadius: 8, fontSize: 12, fontWeight: 600,
          cursor: restarting ? 'default' : 'pointer', whiteSpace: 'nowrap',
          // Fixed amber + white text — readable in both light and dark themes
          // (the warning-text var is a dark brown in light mode → unreadable).
          background: '#f59e0b', border: 'none', color: '#ffffff',
          opacity: restarting ? 0.6 : 1, transition: 'opacity 150ms',
        }}
      >
        {restarting ? t('nvidia.restarting') : t('nvidia.restartBtn')}
      </button>
    </div>
  );
}

/** Why CUDA is better: said only where CUDA can exist. */
function whyCard(t: Translate): JSX.Element {
  return (
    <SettingsCard title={t('nvidia.whyTitle')}>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {['whySpeed', 'whyOffload', 'whyBattery', 'whyLocal'].map(k => (
          <li key={k} style={{ display: 'flex', gap: 10, fontSize: 13, color: 'var(--text-secondary, #ddd)', lineHeight: 1.5 }}>
            <span style={{ color: 'var(--brand-nvidia)', flexShrink: 0 }}>▸</span>
            <span>{t(`nvidia.${k}` as Parameters<typeof t>[0])}</span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
