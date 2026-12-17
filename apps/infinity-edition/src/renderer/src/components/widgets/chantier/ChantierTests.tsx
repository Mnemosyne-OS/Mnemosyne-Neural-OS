// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierTests — the test runs in the IDE Timeline's right panel (doc 158 §22):
 * the sessions whose LAST run is red, from the stats chip, and one session's
 * runs under its robot.
 *
 * ⚖️ A red run is said as « saw a red test », with two measured facts beside
 * it and no verdict: the files the failure names, and who wrote them in the
 * window. A session that ran the tests is not the one that broke them.
 *
 * @module widgets/chantier/ChantierTests
 */
import { glassBtn } from '../../ui/planDialogStyles';
import { lastRun, writersOf, type TestRunInfo } from './devTimelineTestRuns';

type T = (key: string, vars?: Record<string, string | number>) => string;

const MARK: Record<TestRunInfo['outcome'], string> = { red: '✗', green: '✓', unknown: '?' };
const COLOR: Record<TestRunInfo['outcome'], string> = {
  red: 'var(--accent-danger-text)', green: 'var(--accent-success-text)', unknown: 'var(--text-muted)',
};

/** One run, on one line: its result, when, its counts, who ran it, the command. */
function RunLine({ run, ago, t }: { run: TestRunInfo; ago: (at: number | null) => string; t: T }) {
  const line = { fontSize: 11, color: 'var(--text-secondary)' } as const;
  const counts = run.failed !== null && run.passed !== null
    ? t('chantier.tests.counts', { failed: run.failed, passed: run.passed })
    : t('chantier.tests.unread');
  return (
    <span data-testid="chantier-test-run" data-outcome={run.outcome} style={line}>
      <span style={{ color: COLOR[run.outcome] }}>{MARK[run.outcome]} {counts}</span>
      {' · '}{ago(run.at)}
      {run.subagent !== undefined && ` · ${t('chantier.tests.bySubagent', { kind: run.subagent || '?' })}`}
      {run.command && (
        <code style={{ display: 'block', fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={run.command}>
          {run.command}
        </code>
      )}
    </span>
  );
}

/** A robot's runs, newest first. */
export function SessionTests({ runs, ago, t }: { runs: readonly TestRunInfo[]; ago: (at: number | null) => string; t: T }) {
  if (runs.length === 0) return null;
  return (
    <div data-testid="chantier-session-tests" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>{t('chantier.tests.sessionTitle')}</span>
      {runs.slice(0, 5).map((r, i) => <RunLine key={`${r.at}-${i}`} run={r} ago={ago} t={t} />)}
    </div>
  );
}

export interface RedSession {
  session: string;
  name: string;
  runs: readonly TestRunInfo[];
}

/** Every session whose LAST run is red, with the files its failure names and who wrote them. */
export function TestsPanel({ sessions, writers, onSelect, nameOf, ago, t }: {
  sessions: readonly RedSession[];
  /** Every session on the board with the repository files it wrote. */
  writers: ReadonlyArray<{ session: string; paths: readonly string[] }>;
  onSelect: (session: string) => void;
  nameOf: (session: string) => string;
  ago: (at: number | null) => string;
  t: T;
}) {
  const line = { fontSize: 11, color: 'var(--text-secondary)' } as const;
  return (
    <div data-testid="chantier-tests-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{t('chantier.tests.title')}</span>
      <span style={{ ...line, color: 'var(--text-muted)' }}>{t('chantier.tests.notACause')}</span>
      {sessions.map(s => {
        const run = lastRun(s.runs);
        if (!run) return null;
        const who = writersOf(run, writers);
        return (
          <div key={s.session} data-testid="chantier-red-session" style={{ display: 'flex', flexDirection: 'column', gap: 3, border: '1px solid var(--accent-danger-border)', borderRadius: 8, padding: '6px 8px' }}>
            <button type="button" onClick={() => onSelect(s.session)} style={{ ...glassBtn, fontSize: 11.5, padding: '2px 8px', alignSelf: 'flex-start' }}>{s.name}</button>
            <RunLine run={run} ago={ago} t={t} />
            {[...run.failing, ...run.cited].map(f => {
              const by = (who.get(f) ?? []).map(nameOf);
              return (
                <span key={f} data-testid="chantier-test-file" style={line}>
                  <code style={{ fontSize: 10.5 }}>{f}</code>
                  {' · '}{by.length > 0 ? t('chantier.tests.writtenBy', { names: by.join(', ') }) : t('chantier.tests.writtenByNone')}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
