// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineSummary.test.ts — the IDE Timeline as a structured summary (doc
 * 158 §23): sections by zone with their agents and last commit, and a spoken
 * form that stops at a whole sentence under the orb's cap.
 */
import { describe, it, expect } from 'vitest';
import { spokenSummary, summarizeTimeline, SPOKEN_BUDGET } from './devTimelineSummary';
import { buildTimeline, type Lane, type TimelineCommit, type TimelineSessionInput } from './devTimelineModel';
import type { MailItem } from './devTimelineMail';
import type { TestRunInfo } from './devTimelineTestRuns';

const R = 'apps/infinity-edition/src/renderer/src/components';
const NOW = Date.parse('2026-10-15T20:00:00Z');
const MIN = 60_000;
const run = (outcome: TestRunInfo['outcome'], minutesAgo: number): TestRunInfo => ({
  at: NOW - minutesAgo * MIN, command: 'npx vitest run', outcome, failed: outcome === 'red' ? 2 : 0, passed: 10, failing: [], cited: [],
});
const session = (id: string, folder: string, extra: Partial<TimelineSessionInput> = {}, tests: TestRunInfo[] = []): TimelineSessionInput => ({
  session: id, sourceId: '', title: id, state: null, seenAt: NOW - MIN,
  attention: false, pendingMail: null, tree: 'C:/repo', files: null, documents: [],
  read: { paths: [`${R}/widgets/${folder}/a.ts`], capped: false, subagents: [], receipt: false, shas: [], tests }, ...extra,
});
const commit = (doc: number, minutesAgo: number, subject: string): TimelineCommit => ({
  sha: `${doc}${minutesAgo}`.padEnd(40, 'a'), at: NOW - minutesAgo * MIN, type: 'feat', scope: '', subject, files: [], onHead: true,
});
const name = (l: Lane) => l.zone.name || l.zone.key;
const t = (key: string, vars: Record<string, string | number> = {}) => `${key}${Object.keys(vars).length ? ` ${JSON.stringify(vars)}` : ''}`;
const frise = (sessions: TimelineSessionInput[], commits: TimelineCommit[] = []) => buildTimeline({ commits, sessions, docTitles: {}, now: NOW });

describe('summarizeTimeline: sections', () => {
  it('per zone, WHICH agents work there (waiting first) and the zone\'s last commit', () => {
    const view = frise([
      session('voice fix', 'voice'),
      session('voice ask', 'voice', { state: 'waiting', sourceId: 'agent:w' }),
      session('chat', 'chat'),
    ]);
    const s = summarizeTimeline(view, [], name);
    expect(s.active.map(z => z.name)).toEqual(['voice', 'chat']);
    expect(s.active[0]?.agents.map(a => [a.title, a.status])).toEqual([['voice ask', 'waiting'], ['voice fix', 'live']]);
    expect(s.waiting.map(w => w.title)).toEqual(['voice ask']);
  });

  it('the last commit of a zone is its newest, and the busiest zones are counted', () => {
    const view = buildTimeline({
      commits: [commit(31, 30, 'feat: older (doc 31)'), commit(31, 5, 'fix: newest (doc 31)'), commit(84, 10, 'feat: x (doc 84)')],
      sessions: [session('s', 'x', { read: { paths: ['docs/architecture/31_voice.md'], capped: false, subagents: [], receipt: false, shas: [] } })],
      docTitles: {}, now: NOW,
    });
    const s = summarizeTimeline(view, null, name);
    expect(s.active[0]?.lastCommit).toEqual({ subject: 'fix: newest (doc 31)', at: NOW - 5 * MIN });
    expect(s.busiest).toEqual([{ name: 'doc:31', commits: 2 }, { name: 'doc:84', commits: 1 }]);
  });

  it('only a LAST red run counts, and 🎭 a mailbox not read is null, never « no message »', () => {
    const view = frise([session('r', 'chat', {}, [run('red', 5), run('green', 30)]), session('fixed', 'chat', {}, [run('green', 5), run('red', 30)])]);
    expect(summarizeTimeline(view, null, name).red.map(r => r.session)).toEqual(['r']);
    expect(summarizeTimeline(view, null, name).mailWaiting).toBeNull();
    const mail: MailItem[] = [{ id: 'a', tree: '', from: 'x', to: 'r', at: NOW, subject: 's', body: '', deliveredTo: [] }];
    expect(summarizeTimeline(view, mail, name).mailWaiting).toBe(1);
  });
});

describe('spokenSummary', () => {
  it('nothing moving is said as such, then the activity', () => {
    expect(spokenSummary(summarizeTimeline(frise([]), [], name), t)).toBe('chantier.summary.quiet chantier.summary.commits {"hours":24,"n":0}');
  });

  it('🚨 stops at the last WHOLE sentence under the budget, never mid-word', () => {
    const many = Array.from({ length: 30 }, (_, i) => session(`agent number ${i} with a long title`, `zone${i}`, { state: 'waiting', sourceId: `agent:${i}` }));
    const spoken = spokenSummary(summarizeTimeline(frise(many), [], name), (k, v = {}) => `${k}: ${Object.values(v).join(' / ')}.`, 200);
    expect(spoken.length).toBeLessThanOrEqual(200);
    expect(spoken.endsWith('.')).toBe(true);
    expect(spoken).toContain('chantier.summary.waiting');
    expect(SPOKEN_BUDGET).toBeLessThan(400); // the orb cuts at 400 (orbDrive SPOKEN_MAX)
  });

  it('most urgent first: who waits before where work moves', () => {
    const spoken = spokenSummary(summarizeTimeline(frise([session('a', 'voice', { state: 'waiting', sourceId: 'agent:a' })]), null, name), t);
    expect(spoken.indexOf('chantier.summary.waitingOne')).toBeLessThan(spoken.indexOf('chantier.summary.active'));
    expect(spoken).not.toContain('chantier.summary.mail');
  });
});
