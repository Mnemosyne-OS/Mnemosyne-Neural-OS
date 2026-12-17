// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GpuSection — Settings › Appearance › Performance: the preferred GPU for
 * rendering (e.g. the Neural Map), with dedicated-GPU detection warnings and a
 * confirmation modal. Its card (AppearanceSettings) carries the title. Fully
 * self-contained: its state never leaves this component (the appearance reset
 * intentionally leaves GPU mode untouched).
 */
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import CustomSelect from '../../ui/CustomSelect';
import { Settings2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { GlyphWarning } from '../../ui/Glyphs';

type GpuMode = 'default' | 'high-performance' | 'low-power';

interface GpuController { model?: string }

export default function GpuSection() {
  const { t } = useI18n();
  const [gpuMode, setGpuMode] = useState<GpuMode>('default');
  const [hasChanged, setHasChanged] = useState(false);
  /** The controller list, or `null` while nobody has read it — and `null` for
   *  good when the read failed. An empty ARRAY would mean "this machine has no
   *  graphics controller", which is a measurement, and the difference is what
   *  decides whether the page is allowed to tell someone they have no
   *  dedicated GPU. */
  const [gpus, setGpus] = useState<GpuController[] | null>(null);
  const [showGpuModal, setShowGpuModal] = useState(false);
  const [gpuModalText, setGpuModalText] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    window.mnemo.profile.get().then((prof: any) => {
      if (alive && prof && prof.gpuMode) setGpuMode(prof.gpuMode);
    }).catch((err: unknown) => console.error('[GpuSection] profile.get failed:', err));
    // Fetch GPU list for detection
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    window.mnemo.metrics.get().then((metrics: any) => {
      if (!alive) return;
      const controllers = metrics?.gpuInfo?.controllers;
      if (Array.isArray(controllers)) setGpus(controllers);
    }).catch((err: unknown) => {
      // Left at null on purpose: an unreadable list is an UNKNOWN, and the
      // caller below renders that as its own sentence rather than as "no
      // dedicated GPU". Logged so a machine that never detects has a trace.
      console.error('[GpuSection] metrics.get failed — GPU list unknown:', err);
    });
    return () => { alive = false; };
  }, []);

  /**
   * `true` / `false` / `null` for "nobody could look".
   *
   * An EMPTY list counts as unknown, not as "no card": the inline banner
   * already refused to draw on `gpus.length === 0` for that reason, and the
   * modal — which is the path a person actually hits — did not.
   */
  const hasDedicatedGpu = (): boolean | null => {
    if (gpus === null || gpus.length === 0) return null;
    return gpus.length >= 2 || gpus.some(g => {
      const m = (g.model || '').toLowerCase();
      return m.includes('nvidia') || m.includes('geforce') || m.includes('rtx') || m.includes('gtx') || m.includes('radeon') || m.includes('amd');
    });
  };

  /** The sentence a mode deserves — including the one for "we could not look". */
  const verdictText = (dedicated: boolean | null): string =>
    dedicated === null ? t('appearance.gpuUnknown')
      : dedicated ? t('appearance.gpuDetectedSuccess')
      : t('appearance.gpuNotDetectedWarning');

  const handleGpuChange = async (mode: GpuMode) => {
    const before = gpuMode;
    setGpuMode(mode);
    setHasChanged(true);
    setSaveError(null);
    try {
      // `profile:save` rejects when it cannot write. Without this catch the
      // restart notice below appeared over a preference that was never stored,
      // and the old value came back at the next boot with nothing said.
      await window.mnemo.profile.save({ gpuMode: mode });
    } catch (err) {
      console.error('[GpuSection] profile.save failed:', err);
      setSaveError(err instanceof Error ? err.message : String(err));
      // 🚨 A refused write puts the selector BACK: what the disk holds is the
      // old mode, and a selector left on the new one shows a choice that was
      // never stored (the OcrSettings / GestureSettings rule).
      setGpuMode(before);
      setHasChanged(false);
      return;
    }

    if (mode === 'high-performance') {
      setGpuModalText(verdictText(hasDedicatedGpu()));
      setShowGpuModal(true);
    } else if (mode === 'low-power') {
      setGpuModalText(t('appearance.gpuLowPowerSuccess'));
      setShowGpuModal(true);
    }
  };

  return (
    <>
      {/* GPU Selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>

        <div
          onClickCapture={() => {
            // `=== false` and not `!`: an unknown must not re-open the "you have
            // no dedicated GPU" warning, which is what a bare falsy test did on
            // every machine whose controller list could not be read.
            if (gpuMode === 'high-performance' && hasDedicatedGpu() === false) {
              setGpuModalText(t('appearance.gpuNotDetectedWarning'));
              setShowGpuModal(true);
            }
          }}
          style={{ width: '100%' }}
        >
          <CustomSelect
            value={gpuMode}
            onChange={v => handleGpuChange(v as GpuMode)}
            options={[
              { value: 'default',          label: t('appearance.gpuDefault') },
              { value: 'high-performance', label: t('appearance.gpuHighPerformance') },
              { value: 'low-power',        label: t('appearance.gpuLowPower') },
            ]}
          />
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{t('appearance.gpuModeDesc')}</div>

        {gpuMode === 'high-performance' && hasDedicatedGpu() === false && (
          <div
            onClick={() => {
              setGpuModalText(t('appearance.gpuNotDetectedWarning'));
              setShowGpuModal(true);
            }}
            style={{
              marginTop: '6px',
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'var(--accent-danger-bg, rgba(255, 68, 68, 0.08))',
              border: '1px solid var(--accent-danger-border, rgba(255, 68, 68, 0.2))',
              color: 'var(--accent-danger-text, #ff5555)',
              fontSize: '11px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              transition: 'background 0.2s',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><GlyphWarning size={11} /> {t('appearance.gpuNotDetected')}</span>
            <span style={{ textDecoration: 'underline', fontSize: '10px', fontWeight: 600 }}>{t('appearance.gpuDetails')}</span>
          </div>
        )}

        {saveError && (
          <div
            data-testid="gpu-save-error"
            style={{
              marginTop: '8px', padding: '10px 12px', borderRadius: '8px', fontSize: '11px', lineHeight: 1.4,
              background: 'var(--accent-danger-bg, rgba(255, 68, 68, 0.08))',
              border: '1px solid var(--accent-danger-border, rgba(255, 68, 68, 0.25))',
              color: 'var(--accent-danger-text, #ff5555)',
            }}
          >
            {t('common.saveFailed')} {saveError}
          </div>
        )}

        {/* A restart is only worth asking for once the new mode is on disk —
            hence `saveError` gating it, not just `hasChanged`. */}
        {hasChanged && !saveError && (
          <div style={{
            marginTop: '8px',
            padding: '10px 12px',
            borderRadius: '8px',
            background: 'var(--accent-warning-bg, rgba(255, 152, 0, 0.08))',
            border: '1px solid var(--accent-warning-border, rgba(255, 152, 0, 0.2))',
            color: 'var(--accent-warning-text, #ff9800)',
            fontSize: '11px',
            lineHeight: '1.4'
          }}>
            ⚠ {t('appearance.gpuRestartNotice')}
          </div>
        )}
      </div>

      {/* Custom GPU Warning/Confirmation Modal — PORTALED to body, like the
          appearance reset's: on the canvas plane a transformed ancestor turns
          `position: fixed` into plane-relative placement, so the modal landed
          inside the zoomed settings window instead of over the screen. */}
      {showGpuModal && createPortal(
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(0, 0, 0, 0.75)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={() => setShowGpuModal(false)}
        >
          <div
            style={{
              background: 'var(--bg-panel, #1e1e1e)',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
              borderRadius: '16px',
              padding: '24px',
              width: '450px',
              maxWidth: '90vw',
              boxShadow: '0 12px 40px rgba(0, 0, 0, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Settings2 size={20} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
              <h3 style={{ fontSize: '16px', fontWeight: 500, color: 'var(--text-primary)', margin: 0 }}>
                {t('appearance.gpuMode')}
              </h3>
            </div>

            <div style={{
              fontSize: '13px',
              color: 'var(--text-secondary, #e0e0e0)',
              lineHeight: '1.6',
              whiteSpace: 'pre-line',
              fontFamily: 'monospace'
            }}>
              {gpuModalText}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
              <button
                onClick={() => setShowGpuModal(false)}
                style={{
                  padding: '8px 20px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  background: 'var(--accent-info-bg)',
                  border: '1px solid var(--accent-info-border)',
                  color: 'var(--accent-info-text)',
                  fontWeight: 600,
                  transition: 'opacity 0.2s',
                }}
              >
                {t('common.ok')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
