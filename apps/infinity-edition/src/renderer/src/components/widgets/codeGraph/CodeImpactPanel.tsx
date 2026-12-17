// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CodeImpactPanel — beside the Code graph, what `code.impact` says about the
 * node clicked (doc 208 §5.12; the answer is §5.10's, never recomputed here).
 *
 * - its callers in the graph, each with file:line and its level (1 = calls it
 *   directly);
 * - what graphify cannot see, from `git grep`: the tests and the other
 *   packages that name it, and the documents (often the WHY);
 * - « graph behind » when a commit is newer than graph.json; an unknown age
 *   says nothing (never « up to date » by default);
 * - no score anywhere, and « nothing found » written as such.
 *
 * A file, a dependency or a comment has no call chain: the panel says so in a
 * sentence, and the window does not even ask code.impact.
 *
 * @module widgets/codeGraph/CodeImpactPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { nodeKind } from './codeGraphView';

export type ImpactLoad =
  | { state: 'idle' }
  | { state: 'reading' }
  | { state: 'error'; error: string }
  | { state: 'ready'; data: CodeImpactAnswer };

interface Props {
  node: CodeGraphNode | null;
  /** Neighbours of the node not on screen; null when it was not opened. */
  hidden: number | null;
  impact: ImpactLoad;
}

/** Lines listed per section; the rest is counted. */
export const MAX_LINES = 30;

const where = (file: string | null, line: number | null): string => (file ? (line ? `${file}:${line}` : file) : '');

function HitList({ hits, testId }: { hits: CodeImpactGrepHit[]; testId: string }) {
  const { t } = useI18n();
  if (hits.length === 0) return <p className="cg-nothing" data-testid={`${testId}-nothing`}>{t('codeGraph.impact.nothing')}</p>;
  return (
    <ul className="cg-lines" data-testid={testId}>
      {hits.slice(0, MAX_LINES).map((h) => (
        <li key={`${h.file}:${h.line}`}>
          <code className="cg-where">{`${h.file}:${h.line}`}</code>
          <span className="cg-text">{h.text}</span>
        </li>
      ))}
      {hits.length > MAX_LINES && <li className="cg-more">{t('codeGraph.impact.more', { n: hits.length - MAX_LINES })}</li>}
    </ul>
  );
}

function ImpactBody({ node, data }: { node: CodeGraphNode; data: CodeImpactAnswer }) {
  const { t } = useI18n();
  const gaps = data.gaps;
  const noCaller = data.targets.every((x) => x.callers.length === 0);
  const nothingAtAll = noCaller && gaps !== null
    && gaps.tests.length === 0 && gaps.otherPackages.length === 0 && gaps.docs.length === 0;

  return (
    <div className="cg-impact" data-testid="code-impact">
      {data.graph.stale === true && <p className="cg-warn" data-testid="code-impact-stale">{t('codeGraph.impact.stale')}</p>}
      {nothingAtAll ? (
        <p className="cg-nothing" data-testid="code-impact-nothing">{t('codeGraph.impact.allNothing')}</p>
      ) : (
        <>
          {data.ambiguous && <p className="cg-note">{t('codeGraph.impact.ambiguous', { n: data.targets.length })}</p>}
          {data.targets.length === 0 && (
            <section>
              <h4>{t('codeGraph.impact.callers')}</h4>
              <p className="cg-nothing">{t('codeGraph.impact.nothing')}</p>
            </section>
          )}
          {data.targets.map((target) => {
            const isThis = target.file === node.file && target.line === node.line;
            return (
              <section key={`${target.label}@${where(target.file, target.line)}`} data-testid="code-impact-target">
                <h4>
                  {t('codeGraph.impact.callers')}
                  {data.ambiguous && <span className="cg-target"> · <code>{where(target.file, target.line)}</code>{isThis && ` (${t('codeGraph.impact.thisOne')})`}</span>}
                </h4>
                {target.callers.length === 0 ? (
                  <p className="cg-nothing">{t('codeGraph.impact.nothing')}</p>
                ) : (
                  <ul className="cg-lines" data-testid="code-impact-callers">
                    {target.callers.slice(0, MAX_LINES).map((c) => (
                      <li key={`${c.label}@${where(c.file, c.line)}`}>
                        <span className="cg-caller">{c.label}</span>
                        <code className="cg-where">{where(c.file, c.line)}</code>
                        <span className="cg-depth">{t('codeGraph.impact.depth', { n: c.depth })}</span>
                      </li>
                    ))}
                    {target.callers.length > MAX_LINES && <li className="cg-more">{t('codeGraph.impact.more', { n: target.callers.length - MAX_LINES })}</li>}
                  </ul>
                )}
                {target.truncated && <p className="cg-note">{t('codeGraph.impact.truncated')}</p>}
              </section>
            );
          })}
          {gaps === null ? (
            <p className="cg-note" data-testid="code-impact-gaps-error">{t('codeGraph.impact.gapsError', { error: data.gapsError ?? '' })}</p>
          ) : (
            <>
              <section>
                <h4>{t('codeGraph.impact.tests')}</h4>
                <HitList hits={gaps.tests} testId="code-impact-tests" />
              </section>
              <section>
                <h4>{t('codeGraph.impact.otherPackages')}</h4>
                <HitList hits={gaps.otherPackages} testId="code-impact-packages" />
              </section>
              <section>
                <h4>{t('codeGraph.impact.docs')}</h4>
                <HitList hits={gaps.docs} testId="code-impact-docs" />
              </section>
              {gaps.truncated && <p className="cg-note">{t('codeGraph.impact.grepTruncated')}</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default function CodeImpactPanel({ node, hidden, impact }: Props) {
  const { t } = useI18n();
  if (!node) return <aside className="cg-panel"><p className="cg-hint">{t('codeGraph.hint')}</p></aside>;
  const kind = nodeKind(node);
  return (
    <aside className="cg-panel" data-testid="code-graph-panel">
      <header className="cg-panel-head">
        <h3 title={node.label}>{node.label}</h3>
        {node.file && <code className="cg-where">{where(node.file, node.line)}</code>}
        {node.communityName && <p className="cg-sub">{t('codeGraph.panel.group', { name: node.communityName })}</p>}
        {hidden !== null && hidden > 0 && <p className="cg-sub" data-testid="code-graph-hidden">{t('codeGraph.panel.hidden', { n: hidden })}</p>}
      </header>
      {kind !== 'symbol' ? (
        <p className="cg-note" data-testid="code-impact-kind">{t(`codeGraph.kind.${kind}`)}</p>
      ) : impact.state === 'reading' || impact.state === 'idle' ? (
        <p className="cg-hint" role="status">{t('codeGraph.impact.reading')}</p>
      ) : impact.state === 'error' ? (
        <p className="cg-error" role="alert">{t('codeGraph.impact.error', { error: impact.error })}</p>
      ) : (
        <ImpactBody node={node} data={impact.data} />
      )}
    </aside>
  );
}
