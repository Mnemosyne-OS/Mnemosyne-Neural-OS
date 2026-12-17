// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GraphifyConnectorPanel — the setup panel of the graphify tile in Settings ›
 * Connectors (doc 208 §5.2, §5.11).
 *
 * - Every project graphify already mapped, under the watched folders and the
 *   folders the person pointed at: the date of its `graph.json`, and « behind »
 *   when a commit of the folder is newer (unknown is said, never « up to
 *   date »).
 * - A project no vault watches gets ONE offer: watch its SOURCE folder, through
 *   the brick that already links a folder (LinkFolderSection, preset). Never
 *   `graphify-out/`: main turns a picked or watched `graphify-out/` into its
 *   project, so the path offered is always the project's.
 * - Nothing found: the two commands and what the graph is for (GraphifyHowTo).
 *   graphify's credit and repository always.
 *
 * Read-only until the person presses: graphify is never run from here.
 *
 * @module settings/pages/GraphifyConnectorPanel
 */
import { Suspense, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import GraphifyHowTo, { GraphifyCredit } from '../../onboarding/GraphifyHowTo';
import { addGraphifyRoot, graphifyAgeKey, removeGraphifyRoot, type GraphifyScanState } from '../../onboarding/graphifyScan';

const LinkFolderSection = lazyWithRetry(() => import('./LinkFolderSection'), { name: 'LinkFolderSection' });

const AGE_CLASS = { behind: 'cx-issue-line', current: 'cx-ok-line', unknown: 'cx-lab' } as const;

interface Props {
  scan: GraphifyScanState;
  roots: string[];
  onRootsChange: (roots: string[]) => void;
  /** The vault watching `path` (the folder itself or a parent), or null. */
  watchedBy: (path: string) => string | null;
  /** A folder was linked: the page reads its state again and scans again. */
  onLinked: () => void;
  /** The tile's issue: `graphify-output` when the map is watched instead of the code. */
  outputWatched: boolean;
  when: (iso: string | null) => string;
}

export default function GraphifyConnectorPanel({ scan, roots, onRootsChange, watchedBy, onLinked, outputWatched, when }: Props): JSX.Element {
  const { t } = useI18n();
  /** The project whose source folder is being linked, one at a time. */
  const [linking, setLinking] = useState<string | null>(null);

  const pick = async (): Promise<void> => {
    try {
      const path = await window.mnemo.dialog.selectFolder();
      if (path) onRootsChange(addGraphifyRoot(path));
    } catch (err) {
      console.error('[GraphifyConnectorPanel] folder picker failed:', err);
    }
  };

  const projects = scan.status === 'done' ? scan.data.projects : [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="graphify-panel">
      {outputWatched && <div className="cx-issue-line" data-testid="graphify-output-watched">{t('connectors.graphify.outputWatched')}</div>}

      {scan.status === 'loading' && <div className="cx-lab" data-testid="graphify-loading">{t('graphify.searching')}</div>}
      {scan.status === 'error' && <div className="cx-error" data-testid="graphify-error">{t('graphify.error').replace('{error}', scan.error)}</div>}
      {scan.status === 'done' && scan.data.refused.map((r) => (
        <div key={`${r.path}:${r.error}`} className="cx-issue-line" data-testid="graphify-refused">
          {t('graphify.refused').replace('{path}', r.path).replace('{reason}', r.error)}
        </div>
      ))}

      {projects.length > 0 && (
        <ul className="cx-folder-list" data-testid="graphify-projects">
          {projects.map((p) => {
            const age = graphifyAgeKey(p.stale);
            const vault = watchedBy(p.path);
            return (
              <li key={p.path} data-testid="graphify-project" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                <span className="cx-mono">{p.path}</span>
                <span className="cx-lab">
                  {t('graphify.graphOf').replace('{date}', p.graphAt ? when(p.graphAt) : t('graphify.dateUnknown'))}
                  {' · '}
                  <span className={AGE_CLASS[age]} data-testid="graphify-age" data-age={age} title={p.lastCommitAt ? when(p.lastCommitAt) : undefined}>{t(`graphify.age.${age}`)}</span>
                </span>
                {vault !== null ? (
                  <span className="cx-access" data-testid="graphify-watched">{t('connectors.graphify.watchedIn').replace('{vault}', vault)}</span>
                ) : linking === p.path ? (
                  <ErrorBoundary fallbackLabel="LinkFolderSection" surface="settings:connectors:graphify"><Suspense fallback={<div className="cx-lab">{t('connectors.loading')}</div>}>
                    <LinkFolderSection presetPath={p.path} onLinked={() => { setLinking(null); onLinked(); }} plainButtons />
                  </Suspense></ErrorBoundary>
                ) : (
                  <div>
                    <button type="button" className="cx-primary" onClick={() => setLinking(p.path)} data-testid="graphify-watch">
                      {t('graphify.watch')}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {scan.status === 'done' && scan.data.truncated && <div className="cx-lab">{t('graphify.truncated')}</div>}

      {roots.length > 0 && (
        <ul className="cx-folder-list" data-testid="graphify-roots">
          {roots.map((r) => (
            <li key={r}>
              <span className="cx-lab">{t('connectors.graphify.searchedIn')}</span>
              <span className="cx-mono">{r}</span>
              <button type="button" className="cx-icon" onClick={() => onRootsChange(removeGraphifyRoot(r))} title={t('onboarding.notesSources.removeFolder')} aria-label={t('onboarding.notesSources.removeFolder')}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <button type="button" onClick={() => { void pick(); }} data-testid="graphify-pick">{t('graphify.pick')}</button>
      </div>

      {scan.status === 'done' && projects.length === 0 && (
        <>
          {roots.length > 0 && <div className="cx-lab" data-testid="graphify-none">{t('graphify.noneFound')}</div>}
          <GraphifyHowTo />
        </>
      )}
      {projects.length > 0 && <GraphifyCredit />}
    </div>
  );
}
