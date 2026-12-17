// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbCrosscheckSection — Settings › Voice › Orb: the orb's double check
 * (doc 207 §11.6). The decision model is a download like every other engine,
 * so its install, its on/off and its removal live here, beside the orb's other
 * settings; the notebook window keeps the same controls as a shortcut and is
 * where the flagged sentences are labelled (one button opens it).
 *
 * Three states: loading, error (with a retry), data. Every call but the
 * install runs under the 15 s deadline; the install owns its progress bar and
 * a remount during it resumes the bar from main's `installing`.
 *
 * 2026-11-14 (voix-retirer-modele-verif): the on/off is the shared Toggle row
 * (its label says what it does, its line says the threshold), and « Remove the
 * model » is a named button that asks twice. It was a grey 13 px bin right
 * after « Open the commands to review », and one click deleted a 440 MB
 * download.
 *
 * @module settings/pages/voice/OrbCrosscheckSection
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Download, Loader2, Trash2 } from 'lucide-react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { openOrbNotebook } from '../../../../lib/orbNotebookDeepLink';
import { formatBytes } from '../../../shell/updateDownloadFormat';
import { SettingsLoader } from '../../SettingsLoader';
import { needsDownload } from '../../../widgets/orbNotebook/orbNotebookModel';
import { Toggle } from './voiceShared';

type VoiceT = (key: string, vars?: Record<string, string | number>) => string;
type Status = NonNullable<Awaited<ReturnType<typeof window.mnemo.orbNotebook.status>>['data']>;

// 12 px: a Settings command is never smaller (it was 11.5).
const buttonStyle = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, flexShrink: 0, fontSize: 12,
  background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

/** How long « Remove the model » stays armed after its first click (the house two-step). */
const REMOVE_ARM_MS = 4000;

/** The double check's engine: download, on/off, remove, and the way to the notebook. */
export function OrbCrosscheckSection({ t }: { t: VoiceT }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  // WHICH call runs, not only that one does: a shared flag made « Remove the
  // model » grey out and spin while the switch was being set, which read as
  // the model being deleted (review, 2026-11-14).
  const [busy, setBusy] = useState<'toggle' | 'remove' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // The first click on « Remove the model » arms it; the second, within
  // REMOVE_ARM_MS, removes. The timer never outlives the section.
  const [removeArmed, setRemoveArmed] = useState(false);
  const removeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (removeTimer.current) clearTimeout(removeTimer.current);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.orbNotebook.status(), 'orbNotebook:status');
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'orbNotebook:status returned no data');
      setStatus(res.data);
      setPct(res.data.installing ? Math.round(res.data.installing.pct) : null);
      setLoadError(null);
    } catch (e) {
      console.error('[CROSSCHECK-SETTINGS] status failed:', e);
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const offProgress = window.mnemo.orbNotebook.onInstallProgress((p) => setPct(Math.round(p.pct)));
    const offChanged = window.mnemo.orbNotebook.onChanged(() => { void refresh(); });
    return () => { offProgress(); offChanged(); };
  }, [refresh]);

  const fail = (code: string | undefined) => setErr(`${t('orbCrosscheck.failed')} ${code ?? 'UNKNOWN'}`);

  const install = async () => {
    setErr(null);
    setPct(0);
    try {
      const res = await window.mnemo.orbNotebook.install();
      if (!res?.success) fail(res?.error);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setPct(null);
      await refresh();
    }
  };

  /** One short call (on/off, remove): a refusal is shown, never swallowed. */
  const run = async (call: () => Promise<{ success: boolean; error?: string }>, label: string, what: 'toggle' | 'remove') => {
    setErr(null);
    setBusy(what);
    try {
      const res = await withIpcTimeout(call(), label);
      if (!res?.success) fail(res?.error);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  /** Two clicks: the model is a 440 MB download that a slip of the pointer used to delete. */
  const onRemoveClick = () => {
    if (busy !== null) return;
    if (!removeArmed) {
      setRemoveArmed(true);
      if (removeTimer.current) clearTimeout(removeTimer.current);
      removeTimer.current = setTimeout(() => setRemoveArmed(false), REMOVE_ARM_MS);
      return;
    }
    if (removeTimer.current) clearTimeout(removeTimer.current);
    removeTimer.current = null;
    setRemoveArmed(false);
    void run(() => window.mnemo.orbNotebook.remove(), 'orbNotebook:remove', 'remove');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {!status && !loadError && <SettingsLoader label={t('orbCrosscheck.loading')} />}
      {loadError && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          <span>{t('orbCrosscheck.loadError')}</span>
          <button onClick={() => void refresh()} style={{ ...buttonStyle, cursor: 'pointer' }}>{t('orbCrosscheck.retry')}</button>
        </div>
      )}
      {status && (
        <>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('orbCrosscheck.body')}
            {status.supported && !status.ready && <> · {t('orbCrosscheck.size', { size: formatBytes(status.bytes) })}</>}
            {!status.supported && <> · {t('orbCrosscheck.unsupported')}</>}
          </div>

          {needsDownload(status) && pct === null && (
            <div role="status" style={{ fontSize: 11.5, color: 'var(--accent-warning-text)', lineHeight: 1.5 }}>
              {t('orbCrosscheck.needsDownload')}
            </div>
          )}

          {status.supported && !status.ready && (
            <div>
              <button onClick={() => { if (pct === null) void install(); }} disabled={pct !== null}
                style={{ ...buttonStyle, cursor: pct !== null ? 'default' : 'pointer' }}>
                {pct !== null ? <Loader2 size={13} className="mnemo-spin" /> : <Download size={13} />}
                {pct !== null ? t('orbCrosscheck.installing', { pct }) : t('orbCrosscheck.install')}
              </button>
            </div>
          )}

          {status.supported && status.ready && (
            <>
              {/* The whole row is the switch, its label says what it turns on and
                  its line says the threshold (it was a pill reading « On » / « Off »,
                  the state and not the action). While its own call runs the row
                  says so; a click while any call runs is dropped. */}
              <Toggle
                label={t('orbCrosscheck.toggle')}
                sub={status.enabled ? t('orbCrosscheck.onHint', { pct: Math.round(status.threshold * 100) }) : t('orbCrosscheck.offHint')}
                on={status.enabled}
                busy={busy === 'toggle'}
                onToggle={() => { if (busy === null) void run(() => window.mnemo.orbNotebook.setEnabled(!status.enabled), 'orbNotebook:setEnabled', 'toggle'); }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--accent-success-text)' }}>
                  <Check size={14} /> {t('orbCrosscheck.ready')}
                </span>
                <button onClick={openOrbNotebook} style={{ ...buttonStyle, cursor: 'pointer' }}>
                  <BookOpen size={13} /> {t('orbCrosscheck.openNotebook')}
                </button>
                <button
                  onClick={onRemoveClick} disabled={busy !== null} data-testid="orb-crosscheck-remove"
                  aria-busy={busy === 'remove' || undefined}
                  style={{
                    ...buttonStyle, cursor: busy !== null ? 'default' : 'pointer',
                    background: removeArmed ? 'var(--accent-danger-bg)' : buttonStyle.background,
                    border: `1px solid ${removeArmed ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
                    color: removeArmed ? 'var(--accent-danger-text)' : buttonStyle.color,
                  }}
                >
                  {busy === 'remove' ? <Loader2 size={13} className="mnemo-spin" /> : <Trash2 size={13} />}
                  {removeArmed ? t('orbCrosscheck.removeConfirm') : t('orbCrosscheck.remove')}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-hover)' }}>⚠ {err}</div>}
    </div>
  );
}
