// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineModel.lanes.test.ts — which lanes the frise keeps when quiet
 * cardless sessions arrive (doc 158 §12.3). Measured on this machine's week:
 * 28 of them took all ten places and folded 54 lanes of commits away.
 */
import { describe, it, expect } from 'vitest';
import { buildTimeline, type TimelineCommit, type TimelineSessionInput } from './devTimelineModel';

const R = 'apps/infinity-edition/src/renderer/src/components';
const NOW = Date.parse('2026-10-15T08:00:00Z');
const MIN = 60_000;

function commit(doc: number, minutesAgo: number): TimelineCommit {
  return {
    sha: `${doc}`.padEnd(40, 'a'), at: NOW - minutesAgo * MIN, type: 'feat', scope: '',
    subject: `feat: x (doc ${doc})`, files: [], onHead: true,
  };
}

function session(id: string, folder: string, extra: Partial<TimelineSessionInput>): TimelineSessionInput {
  return {
    session: id, sourceId: '', title: id, state: null, seenAt: NOW - 3 * 60 * MIN,
    attention: false, pendingMail: null, tree: 'C:/repo', files: null, documents: [],
    read: { paths: [`${R}/widgets/${folder}/a.ts`], capped: false, subagents: [], receipt: false, shas: [] }, ...extra,
  };
}

describe('lanes when quiet cardless sessions arrive', () => {
  it('a quiet session that declared nothing does not push fresher commits off the frise', () => {
    const view = buildTimeline({
      commits: [commit(1, 5), commit(2, 10)],
      sessions: [session('q1', 'chat', {}), session('q2', 'mail', {}), session('q3', 'notes', {})],
      docTitles: {}, now: NOW, maxLanes: 2,
    });
    expect(view.lanes.map(l => l.zone.key)).toEqual(['doc:1', 'doc:2']);
    expect(view.hiddenLanes).toBe(3);
  });

  it('a quiet session that DECLARED a state keeps its lane past the limit', () => {
    const view = buildTimeline({
      commits: [commit(1, 5), commit(2, 10)],
      sessions: [session('q1', 'chat', { state: 'working', sourceId: 'agent:q1' })],
      docTitles: {}, now: NOW, maxLanes: 2,
    });
    expect(view.lanes.map(l => l.zone.key)).toContain('area:chat');
  });

  it('a live cardless session keeps its lane and comes before the commits', () => {
    const view = buildTimeline({
      commits: [commit(1, 5), commit(2, 10)],
      sessions: [session('l1', 'chat', { seenAt: NOW - MIN })],
      docTitles: {}, now: NOW, maxLanes: 1,
    });
    // Kept first: were it ranked after the commits, doc:1 would take the one place.
    expect(view.lanes.map(l => l.zone.key)).toEqual(['area:chat']);
    expect(view.hiddenLanes).toBe(2);
  });

  it('a quiet robot no longer lifts its lane above more recent commits', () => {
    const view = buildTimeline({
      commits: [commit(1, 5)],
      sessions: [session('q1', 'chat', { state: 'working', sourceId: 'agent:q1' })],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.map(l => l.zone.key)).toEqual(['doc:1', 'area:chat']);
  });
});
