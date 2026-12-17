// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineModel.verif.test.ts — the placement rules the verification pass
 * 080a9895 found missing or wrong (doc 158 §14), each measured on the real
 * day of 2026-10-15 before it was written.
 */
import { describe, it, expect } from 'vitest';
import {
  areaOfPath, buildTimeline, learnAreaToDoc, placeSession, primaryDoc,
  type TimelineCommit, type TimelineSessionInput,
} from './devTimelineModel';

const A = 'apps/infinity-edition/src';
const R = `${A}/renderer/src/components`;
const NOW = Date.parse('2026-10-15T08:00:00Z');
const MIN = 60_000;

function commit(subject: string, files: string[], sha: string, minutesAgo = 30): TimelineCommit {
  return { sha: sha.padEnd(40, '0'), at: NOW - minutesAgo * MIN, type: 'feat', scope: '', subject, files, onHead: true };
}

function session(id: string, paths: string[], shas: string[] = []): TimelineSessionInput {
  return {
    session: id, sourceId: `agent:${id}`, title: id, state: 'working', seenAt: NOW - MIN,
    attention: false, pendingMail: null, tree: 'C:/repo', files: paths.length, documents: [],
    read: { paths, capped: false, subagents: [], receipt: false, shas },
  };
}

describe('a write into a worktree of the repository is a repository write', () => {
  it('places a session that writes into .claude/worktrees/<name>/ on its feature, not on « no zone »', () => {
    const p = `.claude/worktrees/orb-needs-detail/${R}/shell/voice/orbDriveRoute.ts`;
    expect(areaOfPath(p)).toBe('voice');
    expect(placeSession(session('s', [p, p]), new Map()).zone.key).toBe('area:voice');
  });

  it('keeps the rest of .claude/ as plumbing', () => {
    expect(areaOfPath('.claude/skills/redaction/SKILL.md')).toBeNull();
    expect(areaOfPath('.claude/verifications/abc.md')).toBeNull();
  });
});

describe('folders that had no rule', () => {
  it('names renderer hooks, libs and utils by their file, a hook without its « use »', () => {
    expect(areaOfPath(`${A}/renderer/src/hooks/useChantier.ts`)).toBe('chantier');
    expect(areaOfPath(`${A}/renderer/src/lib/hubDeepLink.ts`)).toBe('hubdeeplink');
    expect(areaOfPath(`${A}/renderer/src/utils/snapUtils.ts`)).toBe('snaputils');
    expect(areaOfPath('tools/bench-harness/arch-retrieval-bench.ts')).toBe('bench-harness');
  });
});

describe('primaryDoc: the doc a commit is ABOUT when it names several', () => {
  it('prefers the doc written with a section over a brick cited in passing', () => {
    const c = commit('feat(studio-door): the folder the studio mirrored (doc 73), the export (doc 145 §10.19)', [], 'a');
    expect(primaryDoc(c)).toBe(145);
  });
  it('prefers the doc whose file the commit touches', () => {
    const c = commit('docs: x (doc 73) and doc 145 §2', ['docs/architecture/73_cartridge-durable-state.md'], 'a');
    expect(primaryDoc(c)).toBe(73);
  });
  it('keeps the first doc of a numeric scope, and a single doc as it is', () => {
    expect(primaryDoc(commit('docs(84,76,101): x', [], 'a'))).toBe(84);
    expect(primaryDoc(commit('fix(orb): x (doc 156 §6)', [], 'a'))).toBe(156);
    expect(primaryDoc(commit('fix(voice): x', [], 'a'))).toBeUndefined();
  });
});

describe('learning a folder needs two commits that agree', () => {
  it('one commit does not teach a folder its doc; two do', () => {
    const one = [commit('feat: x (doc 145)', [`${A}/main/theia/a.ts`], 'a')];
    expect(learnAreaToDoc(one).has('theia')).toBe(false);
    const two = [...one, commit('fix: y (doc 145)', [`${A}/main/theia/b.ts`], 'b')];
    expect(learnAreaToDoc(two).get('theia')).toBe(145);
  });
});

describe('a robot whose files say nothing takes the zone of the commits it made', () => {
  const made = commit('feat(guard): x (doc 152)', [`${A}/main/guard/a.ts`], 'abc1234', 10);
  const older = commit('feat(mail): y (doc 157)', [`${A}/main/mail/a.ts`], 'def5678', 40);

  it('lands on the zone of its newest recorded commit, and says so', () => {
    const view = buildTimeline({ commits: [made, older], sessions: [session('s', [], ['abc1234', 'def5678'])], docTitles: {}, now: NOW });
    const lane = view.lanes.find(l => l.sessions.some(x => x.input.session === 's'));
    expect(lane?.zone.key).toBe('doc:152');
    expect(lane?.sessions[0]?.from).toBe('commits');
  });

  it('a session whose files give a zone keeps it, whatever it committed', () => {
    const view = buildTimeline({ commits: [made], sessions: [session('s', [`${R}/widgets/chat/a.ts`], ['abc1234'])], docTitles: {}, now: NOW });
    expect(view.lanes.find(l => l.sessions.length > 0)?.zone.key).toBe('area:chat');
  });

  it('a commit two sessions claim moves no robot', () => {
    const view = buildTimeline({
      commits: [made],
      sessions: [session('s1', [], ['abc1234']), session('s2', [], ['abc1234'])],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.find(l => l.sessions.length > 0)?.zone.key).toBe('none');
  });
});

describe('two votes are not enough when they split', () => {
  it('a folder split two against two stays unmapped, even past the vote floor', () => {
    const split = [
      commit('feat: a (doc 30)', [`${A}/main/core/a.ts`], 'a'), commit('feat: b (doc 30)', [`${A}/main/core/b.ts`], 'b'),
      commit('feat: c (doc 84)', [`${A}/main/core/c.ts`], 'c'), commit('feat: d (doc 84)', [`${A}/main/core/d.ts`], 'd'),
    ];
    expect(learnAreaToDoc(split).has('core')).toBe(false);
  });
});
