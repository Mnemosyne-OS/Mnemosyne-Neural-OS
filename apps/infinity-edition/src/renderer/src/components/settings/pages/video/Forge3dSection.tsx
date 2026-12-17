// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Forge3dSection — Settings › Video › Editing: the model behind the Forge 3D
 * app (doc 235). It is a download like every other engine, so it lives here,
 * beside « 3D objects from a video » (rule of 2026-10-09: the person
 * downloads in Settings; the cartridge only sends them here).
 *
 * Three states: loading, error (with a retry), data. The status and the
 * removal run under the 15 s deadline; the download owns its progress bar.
 *
 * @module settings/pages/video/Forge3dSection
 */
import { useCallback, useEffect, useState } from 'react';
import { Check, Download, Loader2, Trash2 } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { formatBytes } from '../../../shell/updateDownloadFormat';
import { SettingsLoader } from '../../SettingsLoader';

const buttonStyle = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0, fontSize: 11.5,
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

export default function Forge3dSection() {
  const { t } = useI18n();
  const [status, setStatus] = useState<Forge3dStatusView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.forge3d.status(), 'forge3d:status');
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'forge3d:status returned no data');
      setStatus(res.data);
      setLoadError(null);
    } catch (e) {
      console.error('[FORGE3D-SETTINGS] status failed:', e);
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => window.mnemo.forge3d.onSetupProgress((p) => setPct(p.done ? null : Math.round(p.pct))), []);

  const fail = (code: string | undefined) => setErr(`${t('video.forge3d.failed')} ${code ?? 'UNKNOWN'}`);

  const install = async () => {
    setErr(null);
    setPct(0);
    try {
      const res = await window.mnemo.forge3d.setup();
      if (!res?.success) fail(res?.error);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setPct(null);
      await refresh();
    }
  };

  const remove = async () => {
    setErr(null);
    setBusy(true);
    try {
      const res = await withIpcTimeout(window.mnemo.forge3d.remove(), 'forge3d:remove');
      if (!res?.success) fail(res?.error);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {!status && !loadError && <SettingsLoader label={t('video.forge3d.loading')} />}
      {loadError && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          <span>{t('video.forge3d.loadError')}</span>
          <button onClick={() => void refresh()} style={{ ...buttonStyle, cursor: 'pointer' }}>{t('video.forge3d.retry')}</button>
        </div>
      )}
      {status && (
        <>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('video.forge3d.body')}
            {status.supported && !status.ready && <> · {t('video.forge3d.size', { size: formatBytes(status.downloadBytes) })}</>}
            {!status.supported && <> · {t('video.forge3d.unsupported')}</>}
          </div>
          {status.supported && !status.ready && (
            <div>
              <button onClick={() => { if (pct === null) void install(); }} disabled={pct !== null}
                style={{ ...buttonStyle, cursor: pct !== null ? 'default' : 'pointer' }}>
                {pct !== null ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
                {pct !== null ? t('video.forge3d.installing', { pct }) : t('video.forge3d.install')}
              </button>
            </div>
          )}
          {status.supported && status.ready && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent-success-text)' }}>
                <Check size={14} /> {t('video.forge3d.ready')}
              </span>
              <button onClick={() => void remove()} disabled={busy || status.busy}
                title={t('video.forge3d.remove')} aria-label={t('video.forge3d.remove')}
                style={{ ...buttonStyle, padding: 5, cursor: busy || status.busy ? 'default' : 'pointer', color: 'var(--text-muted)' }}>
                {busy ? <Loader2 size={13} className="mnemo-spin" /> : <Trash2 size={13} />}
              </button>
            </div>
          )}
        </>
      )}
      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>⚠ {err}</div>}
    </div>
  );
}
