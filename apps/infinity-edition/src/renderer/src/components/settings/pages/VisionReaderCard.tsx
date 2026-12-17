// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VisionReaderCard — install / remove the local image reader (LFM3-VL).
 * Once installed, an image attached in local mode is read on this machine and
 * its description goes to the local model (main/models/visionLocal).
 *
 * Three states: loading, error (with a retry), data. The texts address nobody.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsCard } from '../SettingsCard';
import { SettingsLoader } from '../SettingsLoader';
import { formatBytes } from '../../shell/updateDownloadFormat';

interface VisionStatus { supported: boolean; ready: boolean; bytes: number }

const buttonStyle = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0, fontSize: 11.5,
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

export function VisionReaderCard() {
  const { t } = useI18n();
  const [status, setStatus] = useState<VisionStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /**
   * 2026-11-14 (ocr-vision-one-click-delete): removing the reader deletes a
   * ~1.3 GB download, and it ran on one click of an unworded 13 px bin. The
   * first click now arms the button for 4 s and its label becomes the
   * confirmation; the second one removes.
   */
  const [armed, setArmed] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (armTimer.current) clearTimeout(armTimer.current);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.vision.status();
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'vision:status returned no data');
      setStatus(res.data);
      // A remount during an install resumes the bar instead of offering a second one.
      setPct(res.data.installing ? res.data.installing.pct : null);
      setLoadError(false);
    } catch (e) {
      console.error('[VISION-SETTINGS] status failed:', e);
      setLoadError(true);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => window.mnemo.vision.onDownloadProgress((p) => setPct(p.pct)), []);

  const install = async () => {
    setErr(null);
    setPct(0);
    const res = await window.mnemo.vision.download();
    if (!res?.success) setErr(res?.error === 'ALREADY_INSTALLING' ? t('vision.busy') : `${t('vision.failed')} ${res?.error ?? ''}`.trim());
    setPct(null);
    await refresh();
  };

  const remove = async () => {
    setErr(null);
    setBusy(true);
    try {
      const res = await window.mnemo.vision.remove();
      if (!res?.success) setErr(`${t('vision.failed')} ${res?.error ?? ''}`.trim());
    } catch (e) {
      // A bridge that throws must not leave the button spinning with nothing said.
      console.error('[VISION-SETTINGS] remove failed:', e);
      setErr(`${t('vision.failed')} ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
    await refresh();
  };

  const onRemoveClick = () => {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      if (armTimer.current) clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (armTimer.current) clearTimeout(armTimer.current);
    setArmed(false);
    void remove();
  };

  return (
    <SettingsCard wide title={t('vision.title')}>
      {!status && !loadError && <SettingsLoader label={t('vision.loading')} />}
      {loadError && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          <span>{t('vision.loadError')}</span>
          <button onClick={() => void refresh()} style={{ ...buttonStyle, cursor: 'pointer' }}>{t('vision.retry')}</button>
        </div>
      )}
      {status && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('vision.body')}
            {!status.ready && status.supported && <> · {t('vision.size', { size: formatBytes(status.bytes) })}</>}
            {!status.supported && <> · {t('vision.unsupported')}</>}
          </div>
          {status.supported && status.ready && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--accent-success-text, #7dd3a0)' }}>
                <Check size={14} /> {t('vision.ready')}
              </span>
              <button onClick={onRemoveClick} disabled={busy} data-testid="vision-remove"
                style={{
                  ...buttonStyle, padding: '5px 10px', fontSize: 12, marginLeft: 6, cursor: busy ? 'default' : 'pointer',
                  background: armed ? 'var(--accent-danger-bg)' : 'transparent',
                  border: `1px solid ${armed ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
                  color: armed ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
                }}>
                {busy ? <Loader2 size={13} className="mnemo-spin" /> : <Trash2 size={13} />}
                {armed ? t('vision.removeConfirm') : t('vision.remove')}
              </button>
            </span>
          )}
          {status.supported && !status.ready && (
            <button onClick={() => { if (pct === null) void install(); }} disabled={pct !== null}
              style={{ ...buttonStyle, cursor: pct !== null ? 'default' : 'pointer' }}>
              {pct !== null ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
              {pct !== null ? `${t('vision.installing')} ${pct}%` : t('vision.install')}
            </button>
          )}
        </div>
      )}
      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-hover, #ff6666)' }}>⚠ {err}</div>}
    </SettingsCard>
  );
}
