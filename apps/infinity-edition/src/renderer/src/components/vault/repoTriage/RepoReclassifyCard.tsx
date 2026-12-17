// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoReclassifyCard — the way back for a vault that already ingested a whole
 * git repo, docs, code and commits mixed (doc 204 §8).
 *
 * Shown in a vault's Sources when one of its targets is a repo root that reads
 * both the docs and the code. A click opens the triage modal in its
 * reclassify mode: Docs stay in this vault, Code and Git history leave for
 * children under it, after a confirmation that gives the counts.
 *
 * The analysis walks the repo, so it is asked once per folder and per session
 * (rule 15), and asked again after a reclassification.
 *
 * @module components/vault/repoTriage/RepoReclassifyCard
 */
import { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useI18n } from '../../../i18n/useI18n';
import { isMixedRepoTarget } from '../../../lib/repoSplitPlan';
import { analyzeRepoOnce, forgetRepoAnalysis } from './repoAnalysisCache';

const RepoTriageModal = lazyWithRetry(() => import('./RepoTriageModal'), { name: 'RepoTriageModal' });

interface Props {
  vault: {
    id: string; absolutePath: string; displayName: string;
    docWatchTargets: Array<{ path: string; enabled: boolean; extensions?: string[]; gitOnly?: boolean }>;
  };
  /** Called after a reclassification, with the line to say. */
  onDone: (notice: string) => void;
}

/** The card, shown only on a vault whose repo target reads docs AND code. */
export default function RepoReclassifyCard({ vault, onDone }: Props): JSX.Element | null {
  const { t } = useI18n();
  const [mixed, setMixed] = useState<{ target: Props['vault']['docWatchTargets'][number]; analysis: RepoFolderAnalysis } | null>(null);
  const [open, setOpen] = useState(false);
  const targetsKey = vault.docWatchTargets.map(x => `${x.path}|${(x.extensions ?? []).join(',')}|${x.gitOnly ? 1 : 0}|${x.enabled ? 1 : 0}`).join(';');

  useEffect(() => {
    let alive = true;
    setMixed(null);
    void (async () => {
      for (const target of vault.docWatchTargets) {
        if (!target.enabled || target.gitOnly) continue;
        const analysis = await analyzeRepoOnce(target.path);
        if (!alive) return;
        if (analysis && isMixedRepoTarget(analysis, target)) { setMixed({ target, analysis }); return; }
      }
    })();
    return () => { alive = false; };
    // targetsKey stands for the target list: a new array of equal targets must not re-walk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault.id, targetsKey]);

  if (!mixed) return null;

  return (
    <>
      <div
        data-testid="repo-reclassify-card"
        style={{
          // Visible on purpose (doc 204 §11): a mixed vault answers every question with soup.
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
          padding: '10px 12px', borderRadius: 8,
          border: '1px solid var(--accent-warning-border)', borderLeft: '3px solid var(--accent-warning)',
          background: 'var(--accent-warning-bg)',
          fontSize: 12, color: 'var(--accent-warning-text)',
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 14 }}>⚠</span>
        <span style={{ flex: '1 1 200px', minWidth: 0, fontWeight: 500 }}>{t('repoTriage.reclassify.card')}</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{
            padding: '5px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 600,
            border: '1px solid var(--accent-warning-border)', background: 'transparent', color: 'var(--accent-warning-text)',
          }}
        >
          {t('repoTriage.reclassify.open')}
        </button>
      </div>
      {open && (
        <ErrorBoundary fallbackLabel="RepoTriageModal" surface="repo-triage:reclassify"><Suspense fallback={null}>
          <RepoTriageModal
            state={{ phase: 'ready', folder: mixed.target.path, analysis: mixed.analysis }}
            onSplit={() => setOpen(false)}
            onOrdinary={() => setOpen(false)}
            onCancel={() => setOpen(false)}
            reclassify={{
              vault: { id: vault.id, absolutePath: vault.absolutePath, displayName: vault.displayName },
              targetPath: mixed.target.path,
              targetExtensions: mixed.target.extensions ?? [],
              onReclassified: applied => {
                forgetRepoAnalysis(mixed.target.path);
                setOpen(false);
                setMixed(null);
                onDone(t(applied.background ? 'repoTriage.reclassify.started' : 'repoTriage.reclassify.done', { name: vault.displayName }));
              },
            }}
          />
        </Suspense></ErrorBoundary>
      )}
    </>
  );
}
