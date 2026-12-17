// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * buildTimeline, pinned before it is split (CONVENTIONS §4.3).
 *
 * One window of commits and sessions built by hand, then played under several
 * settings: the default window and lane cap, a wider window, a tight cap, a
 * lineage, and a custom view that names, pins, plans and hides zones. What is
 * recorded is the whole view (lanes in order, their commits, robots, crowds,
 * counters), so moving a step changes it.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { buildTimeline, type TimelineCommit, type TimelineInput, type TimelineSessionInput, type SessionRead } from './devTimelineModel';
import type { CustomView, CustomZone } from './devTimelineCustom';
import type { SessionLineage } from './devTimelineFamily';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const N = Date.UTC(2026, 11, 11, 12, 0, 0);
const M = 60_000;
const ORB = 'apps/infinity-edition/src/renderer/src/components/shell/floatingOrb/';
const CHAT = 'apps/infinity-edition/src/renderer/src/components/widgets/chat/';

function commit(sha: string, at: number, subject: string, files: string[], extra: Partial<TimelineCommit> = {}): TimelineCommit {
  const m = /^([a-z]+)(?:\(([^)]*)\))?:/.exec(subject);
  return { sha, at, type: m?.[1] ?? null, scope: m?.[2] ?? null, subject, files, onHead: true, ...extra };
}

function read(extra: Partial<SessionRead> = {}): SessionRead {
  return { paths: [], capped: false, subagents: [], receipt: false, shas: [], ...extra };
}

function session(id: string, extra: Partial<TimelineSessionInput> = {}): TimelineSessionInput {
  return {
    session: id, sourceId: `agent:${id}`, title: `Session ${id}`, state: null, seenAt: N - 30 * M,
    attention: false, pendingMail: null, tree: null, files: null, documents: [], read: read(), ...extra,
  };
}

const COMMITS: TimelineCommit[] = [
  commit('aaaaaaa1111', N - 60 * M, 'feat(orb): pinned orb (doc 156 §6)', [`${ORB}Orb.tsx`]),
  commit('bbbbbbb2222', N - 50 * M, 'fix(orb): orb drag (doc 156)', [`${ORB}drag.ts`]),
  commit('ccccccc3333', N - 40 * M, 'refactor: tidy the orb', [`${ORB}tidy.ts`]),
  commit('ddddddd4444', N - 30 * M, 'feat(chat): a chat thing', [`${CHAT}a.ts`]),
  commit('eeeeeee5555', N - 20 * M, 'chore(build): bump', ['README.md']),
  commit('fffffff6666', N - 10 * M, 'wip', []),
  commit('1111111aaaa', N - 2 * 24 * 60 * M, 'feat(old): two days ago (doc 12)', []),
  commit('2222222bbbb', N + 2 * M, 'feat(future): too far ahead (doc 13)', []),
  commit('3333333cccc', N + 30_000, 'docs(77): a doc with no title', ['docs/architecture/77_x.md']),
  commit('4444444dddd', N - 5 * M, 'fix(chat): rebased later', [`${CHAT}b.ts`], { authoredAt: N - 70 * M }),
];

const SESSIONS: TimelineSessionInput[] = [
  // Waiting, on chat by its files, laid one commit, shares one with sess-g, has a validator with a receipt.
  session('sess-a', {
    state: 'waiting', seenAt: N - 1 * M,
    read: read({ paths: [`${CHAT}a.ts`, `${CHAT}c.ts`], shas: ['DDDDDDD', 'ccccccc', 'zz-not-a-sha', 'aaaaaaa1'], subagents: ['verificateur-logique', 'Explore', ''], receipt: true }),
  }),
  // Live, no files: its only laid commit has no zone, so it stays on « none ».
  session('sess-b', { seenAt: N - 2 * M, read: read({ shas: null, commands: [{ subject: 'wip', at: N - 11 * M }, { subject: 'nope', at: N }] }) }),
  // Quiet, no files, laid a commit on doc 156 alone: moved there by its commits.
  session('sess-c', { seenAt: N - 3 * 60 * M, read: read({ shas: ['bbbbbbb'] }) }),
  // Finished days ago: dropped.
  session('sess-d', { state: 'done', seenAt: N - 3 * 24 * 60 * M }),
  // Finished in the window: kept, read with no record at all.
  session('sess-e', { state: 'closed', seenAt: N - 60 * M, read: read({ shas: null, paths: [`${ORB}Orb.tsx`] }) }),
  // Never seen, nothing read: unread transcript.
  session('sess-f', { state: 'working', seenAt: null, read: null }),
  // Blocked, claims the same commit as sess-a, and a rebased commit by its command.
  session('sess-g', {
    state: 'blocked', seenAt: N - 4 * M,
    read: read({ shas: ['ccccccc'], commands: [{ subject: 'fix(chat): rebased later', at: N - 71 * M }], paths: [`${CHAT}c.ts`], subagents: ['code-review'] }),
  }),
  // Asks for attention, writes an architecture doc through its tree.
  session('sess-h', {
    attention: true, seenAt: N - 6 * M, tree: 'C:\\repo', documents: ['C:/repo/docs/architecture/200_new-thing.md', 'D:/elsewhere/x.md'],
  }),
  // Quiet for hours, declared a state: holds open work whatever the cap.
  session('sess-i', { state: 'testing', seenAt: N - 10 * 60 * M, read: read({ paths: ['tools/land/land.mjs'] }) }),
  // Quiet, cardless, a lane of its own.
  session('sess-j', { seenAt: N - 9 * 60 * M, read: read({ paths: ['packages/core-engine/src/a.ts'] }) }),
  // Started by sess-a (in the lineage scenarios), on chat too, seen recently.
  session('sess-k', { seenAt: N - 3 * M, read: read({ paths: [`${CHAT}c.ts`] }) }),
];

const DOC_TITLES = { '156': 'Pinned orb', '200': 'A new thing' };

const LINEAGE = new Map<string, SessionLineage>([
  ['sess-k', { parent: 'sess-a', parentUnread: false, title: null }],
  ['sess-g', { parent: 'sess-unknown', parentUnread: true, title: 'g' }],
]);

function zone(id: string, match: string[], extra: Partial<CustomZone> = {}): CustomZone {
  return { id, label: `Zone ${id}`, match, color: null, pin: false, hide: false, note: null, plan: [], ...extra };
}

function view(zones: CustomZone[]): CustomView {
  return {
    tree: 'C:/repo', file: 'C:/repo/.claude/chantier.json', mtimeMs: N, by: 'agent', window: null, zones,
    milestones: [], beads: { names: {}, hide: [] }, safePoints: [], simple: false, ignored: [],
  };
}

const ZONES: CustomZone[] = [
  zone('orb', ['doc:156', 'area:chat'], { pin: true, label: 'Orb and chat' }),
  zone('planned', ['doc:999'], { plan: [{ label: 'later', state: 'todo' }] }),
  zone('pinned-empty', ['doc:998'], { pin: true }),
  zone('hidden-quiet', ['scope:build', 'doc:77'], { hide: true }),
  zone('hidden-open', ['none'], { hide: true }),
  zone('hidden-pinned', ['doc:1'], { pin: true, hide: true }),
  zone('shadowed', ['doc:156']),
];

interface Scenario { name: string; input: Partial<TimelineInput> }

const SCENARIOS: Scenario[] = [
  { name: 'nothing at all', input: { commits: [], sessions: [] } },
  { name: 'the day, default window and cap', input: {} },
  { name: 'a week: the old commit comes back', input: { windowMs: 7 * 24 * 60 * M } },
  { name: 'cap of two lanes: open work stays, quiet lanes fold', input: { maxLanes: 2 } },
  { name: 'cap of zero', input: { maxLanes: 0 } },
  { name: 'a lineage', input: { lineage: LINEAGE } },
  { name: 'a lineage of null', input: { lineage: null } },
  { name: 'a custom view: named, pinned, planned and hidden zones', input: { custom: view(ZONES), lineage: LINEAGE } },
  { name: 'a custom view under a cap of one', input: { custom: view(ZONES), maxLanes: 1 } },
  { name: 'a custom view of null', input: { custom: null, maxLanes: 3 } },
  {
    name: 'two families on one zone: a crowd',
    input: {
      sessions: [
        session('x1', { seenAt: N - 2 * M, read: read({ paths: [`${CHAT}a.ts`, `${CHAT}shared.ts`] }) }),
        session('x2', { seenAt: N - 4 * M, read: read({ paths: [`${CHAT}shared.ts`, 'apps/infinity-edition/src/preload/index.ts'] }) }),
        session('x3', { seenAt: N - 4 * M, state: 'done', read: read({ paths: [`${CHAT}a.ts`] }) }),
      ],
    },
  },
  {
    name: 'ties in the lane order',
    input: {
      commits: [
        commit('9999999aaaa', N - 10 * M, 'feat: one', [], { scope: 'alpha' }),
        commit('9999999bbbb', N - 10 * M, 'feat: two', [], { scope: 'beta' }),
        commit('9999999cccc', N - 20 * M, 'feat: three', [], { scope: 'gamma' }),
      ],
      sessions: [],
      custom: view([zone('g', ['scope:gamma'], { pin: true })]),
    },
  },
];

function play(s: Scenario): unknown {
  const input: TimelineInput = { commits: COMMITS, sessions: SESSIONS, docTitles: DOC_TITLES, now: N, ...s.input };
  return buildTimeline(input);
}

const GOLDEN = join(__dirname, 'devTimelineModel.buildTimeline.golden.json');

describe('buildTimeline, pinned (golden)', () => {
  it('every scripted window builds exactly the view it built before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
