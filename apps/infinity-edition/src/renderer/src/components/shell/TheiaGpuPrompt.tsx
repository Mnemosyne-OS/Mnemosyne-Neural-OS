// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaGpuPrompt — « Pressé ? » (doc 86, the intensive-import GPU offer).
 *
 * Main pushes `theia:gpuHint` when an index pass counts enough pending images
 * to hurt on the CPU while a CUDA GPU sits idle. This card is that question.
 * Non-modal like IngestWavePrompt: the pass runs on CPU regardless — the human
 * chooses speed, the app never holds work hostage on a dialog.
 *
 * Three honest exits: switch now (progress + validated cuda, or the error),
 * keep the CPU (main re-offers next session at most), never again (config).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Zap } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

interface GpuHint { pendingCount: number; gpuName: string | null; wheelsPresent: boolean }

/** Measured lot-0 CPU rate (doc 86): 0.42 s/image — the card's honest ETA. */
const CPU_SECONDS_PER_IMAGE = 0.42;

const btn = (accent: boolean): React.CSSProperties => ({
  flex: accent ? 1.2 : 1,
  padding: '6px 8px', borderRadius: 7, cursor: 'pointer',
  fontSize: 11, fontWeight: accent ? 600 : 400, whiteSpace: 'nowrap',
  background: accent ? 'rgba(167,139,250,0.16)' : 'var(--bg-surface)',
  border: accent ? '1px solid rgba(167,139,250,0.45)' : '1px solid var(--border-subtle)',
  color: accent ? 'hsla(258,85%,78%,1)' : 'var(--text-secondary)',
});

export default function TheiaGpuPrompt() {
  const { t } = useI18n();
  const [hint, setHint] = useState<GpuHint | null>(null);
  const [phase, setPhase] = useState<'ask' | 'switching' | 'done' | 'failed'>('ask');
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const off = window.mnemo.theia.onGpuHint((p) => {
      setHint(p); setPhase('ask'); setPct(0); setError(null);
    });
    return () => { off(); };
  }, []);

  // The upgrade runs in main and streams the shared theia:progress channel —
  // follow only the 'gpu' kind here. Cleanup returned (rule 10).
  useEffect(() => {
    const off = window.mnemo.theia.onProgress((p) => {
      if (p.kind === 'gpu' && !p.done) setPct(p.pct);
    });
    return () => { off(); };
  }, []);

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const switchNow = useCallback(async () => {
    setPhase('switching'); setPct(0); setError(null);
    try {
      const res = await window.mnemo.theia.upgradeGpu();
      if (res?.success) {
        setPhase('done');
        closeTimer.current = setTimeout(() => setHint(null), 8_000);
      } else {
        setPhase('failed');
        setError(res?.error === 'ALREADY_RUNNING' ? t('theia.busy') : (res?.error ?? 'unknown'));
      }
    } catch (err) {
      setPhase('failed');
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [t]);

  const never = useCallback(async () => {
    try {
      const res = await window.mnemo.theia.dismissGpuHint();
      if (!res?.success) console.warn('[THEIA-GPU-PROMPT] dismiss failed:', res?.error);
    } catch (err) {
      console.warn('[THEIA-GPU-PROMPT] dismiss failed:', err);
    }
    setHint(null);
  }, []);

  if (!hint) return null;

  const cpuMin = Math.max(1, Math.round((hint.pendingCount * CPU_SECONDS_PER_IMAGE) / 60));

  return (
    <div style={{
      // Placement belongs to ShellCardStack; this card only knows its own
      // shape. `pointerEvents` opts back in over the stack's `none`.
      pointerEvents: 'auto',
      width: 340, maxWidth: '86vw',
      background: 'var(--bg-menu)', border: '1px solid rgba(167,139,250,0.35)',
      borderRadius: 12, padding: '13px 14px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Zap size={15} style={{ color: 'hsla(258,85%,78%,1)', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('theia.gpu.hintTitle')}
        </span>
        {phase !== 'switching' && (
          <button
            onClick={() => setHint(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
            aria-label={t('theia.gpu.hintLater')}
          >×</button>
        )}
      </div>

      {phase === 'ask' && (
        <>
          <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {t('theia.gpu.hintBody')
              .replace('{count}', String(hint.pendingCount))
              .replace('{min}', String(cpuMin))
              .replace('{name}', hint.gpuName ?? 'NVIDIA')}
            {' '}{t(hint.wheelsPresent ? 'theia.gpu.hintBodyReuse' : 'theia.gpu.hintBodyDownload')}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => void switchNow()} style={btn(true)}>{t('theia.gpu.hintSwitch')}</button>
            <button onClick={() => setHint(null)} style={btn(false)}>{t('theia.gpu.hintLater')}</button>
            <button onClick={() => void never()} style={btn(false)}>{t('theia.gpu.hintNever')}</button>
          </div>
        </>
      )}

      {phase === 'switching' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            <Loader2 size={12} className="mnemo-spin" /> {t('theia.gpu.hintUpgrading')} {pct}%
          </div>
          <div style={{ height: 5, borderRadius: 3, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, borderRadius: 3, background: 'var(--accent-violet, #7c4dff)', transition: 'width 0.3s ease' }} />
          </div>
        </>
      )}

      {phase === 'done' && (
        <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--accent-success-text, #7dd3a0)' }}>
          {t('theia.gpu.hintDone')}
        </div>
      )}

      {phase === 'failed' && (
        <div style={{
          fontSize: 10.5, lineHeight: 1.4, padding: '6px 8px', borderRadius: 6,
          color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
          border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
        }}>
          {t('theia.gpu.hintFailed').replace('{error}', error ?? 'unknown')}
        </div>
      )}
    </div>
  );
}
