// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoReclassifyProgressHost — the background repo sorts, on screen (doc 204 §12).
 *
 * A reclassification answers in seconds; the old vault then lets go of its
 * commits and code in the background, in small slices. This card says where
 * that is, lets the person pause and resume it, and closes by itself once a
 * sort is done. It asks main for the list once (a sort resumed at launch, or
 * started before this window opened), then follows the pushes.
 *
 * Mounted lazily by App on the primary window, next to the startup notice.
 *
 * @module components/vault/repoTriage/RepoReclassifyProgressHost
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { DONE_LINGER_MS, mergeStatus, percent, visibleJobs } from './reclassifyProgressModel';
import './repoTriage.css';

export default function RepoReclassifyProgressHost(): JSX.Element | null {
  const { t } = useI18n();
  const [jobs, setJobs] = useState<ReclassifyJobStatus[]>([]);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const close = useCallback((vaultId: string) => {
    setClosed(prev => new Set(prev).add(vaultId));
  }, []);

  const track = useCallback((status: ReclassifyJobStatus) => {
    setJobs(prev => mergeStatus(prev, status));
    const pending = timers.current.get(status.vaultId);
    if (pending) { clearTimeout(pending); timers.current.delete(status.vaultId); }
    if (status.state === 'done') {
      timers.current.set(status.vaultId, setTimeout(() => close(status.vaultId), DONE_LINGER_MS));
    } else {
      // A sort that starts again (resume, a new sort of the same vault) shows again.
      setClosed(prev => (prev.has(status.vaultId) ? new Set([...prev].filter(id => id !== status.vaultId)) : prev));
    }
  }, [close]);

  useEffect(() => {
    let alive = true;
    const off = window.mnemo.vault.onReclassifyProgress(track);
    withIpcTimeout(window.mnemo.vault.reclassifyJob({ action: 'list' }), 'vault.reclassifyJob')
      .then(res => {
        if (!alive) return;
        if (!res?.success) { console.warn('[reclassify-progress] list unavailable:', res?.error); return; }
        // A sort that finished in an earlier window life is no news.
        for (const s of res.data ?? []) if (s.state !== 'done') track(s);
      })
      .catch(err => console.warn('[reclassify-progress] list failed:', err));
    const pending = timers.current;
    return () => {
      alive = false;
      off();
      for (const tm of pending.values()) clearTimeout(tm);
      pending.clear();
    };
  }, [track]);

  const act = async (vaultId: string, action: 'pause' | 'resume') => {
    setBusy(vaultId);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.vault.reclassifyJob({ action, vaultId }), 'vault.reclassifyJob');
      if (!res?.success) throw new Error(res?.error ?? 'reclassifyJob failed');
      for (const s of res.data ?? []) if (s.vaultId === vaultId) track(s);
    } catch (err) {
      console.error('[reclassify-progress] action failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const shown = visibleJobs(jobs, closed);
  if (shown.length === 0) return null;
  const n = (x: number) => x.toLocaleString();

  return (
    <div className="rt-progress" role="status" aria-live="polite">
      {shown.map(s => (
        <div key={s.vaultId} className="rt-progress-card" data-state={s.state}>
          <div className="rt-progress-head">
            <span className="rt-progress-title">{t('repoTriage.job.title', { name: s.vaultName })}</span>
            <span className="rt-progress-pct">{percent(s)}%</span>
            {(s.state === 'done' || s.state === 'paused' || s.state === 'error') && (
              <button type="button" className="rt-progress-x" aria-label={t('repoTriage.job.close')} onClick={() => close(s.vaultId)}>×</button>
            )}
          </div>
          <div className="rt-progress-bar" aria-hidden="true"><span style={{ width: `${percent(s)}%` }} /></div>
          {s.gitTotal > 0 && (
            <div className="rt-progress-line">{t('repoTriage.job.git', { done: n(s.gitDone), total: n(s.gitTotal) })}</div>
          )}
          {s.filesTotal > 0 && (
            <div className="rt-progress-line">{t('repoTriage.job.files', { done: n(s.filesDone), total: n(s.filesTotal) })}</div>
          )}
          <div className="rt-progress-foot">
            <span className="rt-progress-state">
              {s.state === 'error'
                ? t('repoTriage.job.error', { error: s.error ?? '' })
                : t(`repoTriage.job.${s.state}`)}
            </span>
            {s.state === 'running' && s.phase === 'files' && (
              <button type="button" className="rt-progress-btn" disabled={busy === s.vaultId} onClick={() => void act(s.vaultId, 'pause')}>
                {t('repoTriage.job.pause')}
              </button>
            )}
            {(s.state === 'paused' || s.state === 'error') && (
              <button type="button" className="rt-progress-btn" disabled={busy === s.vaultId} onClick={() => void act(s.vaultId, 'resume')}>
                {t('repoTriage.job.resume')}
              </button>
            )}
          </div>
          {error && busy === null && <div className="rt-progress-line rt-progress-err">{error}</div>}
        </div>
      ))}
    </div>
  );
}
