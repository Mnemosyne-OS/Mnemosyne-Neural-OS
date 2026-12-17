// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoMixNoticeModal — the startup notice for vaults that ingested a git repo
 * whole (doc 204 §11). House HUD (skill style-cartouche).
 *
 * One row per mixed vault: its name, what the repo holds, « Trier » (opens the
 * triage window in its reclassify mode, with its dry run and its Confirm), and
 * « Ne plus me le dire ». « Plus tard » closes it for the session. Nothing is
 * changed from here: sorting still goes through the triage window.
 *
 * @module components/vault/repoTriage/RepoMixNoticeModal
 */
import { Suspense, useEffect, useState, type MouseEvent } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import type { NoticeVault } from './repoMixNoticeModel';
import './repoTriage.css';

const RepoTriageModal = lazyWithRetry(() => import('./RepoTriageModal'), { name: 'RepoTriageModal' });

interface Props {
  vaults: NoticeVault[];
  /** « Plus tard », Escape, a click outside, or the last vault handled. */
  onClose: () => void;
  /** « Ne plus me le dire » for one vault. */
  onNever: (vaultId: string) => void;
}

/** The notice: a list of mixed vaults, each one sorted through the triage window. */
export default function RepoMixNoticeModal({ vaults, onClose, onNever }: Props): JSX.Element | null {
  const { t } = useI18n();
  const [rows, setRows] = useState(vaults);
  const [sorting, setSorting] = useState<NoticeVault | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !sorting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sorting]);

  useEffect(() => { if (rows.length === 0) onClose(); }, [rows, onClose]);

  const drop = (id: string) => setRows(r => r.filter(x => x.vault.id !== id));
  const stop = (e: MouseEvent) => e.stopPropagation();
  const codeFiles = (a: RepoFolderAnalysis) => a.code.reduce((n, l) => n + l.files, 0);

  if (rows.length === 0) return null;

  return createPortal(
    <>
      <div className="rt-overlay" data-testid="repo-mix-notice" onClick={e => { e.stopPropagation(); if (!sorting) onClose(); }}>
        <div className="rt-root hud-root hud" role="dialog" aria-modal="true" aria-label={t('repoTriage.notice.title')} onClick={stop}>
          <div className="rt-head">
            <span className="lab rt-title">{t('repoTriage.notice.title')} · {rows.length}</span>
          </div>
          <ul className="rt-notice-list">
            {rows.map(row => (
              <li key={row.vault.id} className="hud rt-notice-row" data-testid={`repo-mix-row-${row.vault.id}`}>
                <div className="rt-notice-text">
                  <span className="rt-notice-name">{row.vault.displayName}</span>
                  <span className="lab">
                    {t('repoTriage.notice.line', {
                      name: row.analysis.name,
                      docs: row.analysis.docs.files,
                      code: codeFiles(row.analysis),
                      commits: row.analysis.commits ?? '?',
                    })}
                  </span>
                </div>
                <div className="rt-notice-actions">
                  <button type="button" onClick={() => { onNever(row.vault.id); drop(row.vault.id); }}>{t('repoTriage.notice.never')}</button>
                  <button type="button" className="primary" onClick={() => setSorting(row)}>{t('repoTriage.notice.sort')}</button>
                </div>
              </li>
            ))}
          </ul>
          {notice && <p className="rt-confirm" role="status">{notice}</p>}
          <div className="rt-actions">
            <button type="button" onClick={onClose}>{t('repoTriage.notice.later')}</button>
          </div>
        </div>
      </div>
      {sorting && (
        <ErrorBoundary fallbackLabel="RepoTriageModal" surface="repo-triage:mix-notice-modal"><Suspense fallback={null}>
          <RepoTriageModal
            state={{ phase: 'ready', folder: sorting.targetPath, analysis: sorting.analysis }}
            onSplit={() => setSorting(null)}
            onOrdinary={() => setSorting(null)}
            onCancel={() => setSorting(null)}
            reclassify={{
              vault: sorting.vault,
              targetPath: sorting.targetPath,
              targetExtensions: sorting.targetExtensions,
              onReclassified: applied => {
                setNotice(t(applied.background ? 'repoTriage.reclassify.started' : 'repoTriage.reclassify.done', { name: sorting.vault.displayName }));
                drop(sorting.vault.id);
                setSorting(null);
              },
            }}
          />
        </Suspense></ErrorBoundary>
      )}
    </>,
    document.body,
  );
}
