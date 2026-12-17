// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  areaOfPath, buildTimeline, docOfPath, docsInSubject, learnAreaToDoc, placeCommit, relativeTo,
  recordedLinks, robotStatus, sessionAccent, LIVE_MS, DAY_MS, SESSION_ACCENTS,
  type TimelineCommit, type TimelineSessionInput,
} from './devTimelineModel';

const R = 'apps/infinity-edition/src/renderer/src/components';
const M = 'apps/infinity-edition/src/main';
const NOW = Date.parse('2026-10-15T00:00:00Z');
const MIN = 60_000;

function commit(subject: string, files: string[], minutesAgo = 30, extra: Partial<TimelineCommit> = {}): TimelineCommit {
  const m = /^([a-z]+)(?:\(([^)]*)\))?:/.exec(subject);
  return {
    sha: Math.random().toString(16).slice(2).padEnd(40, '0'),
    at: NOW - minutesAgo * MIN,
    type: m?.[1] ?? null,
    scope: m ? (m[2] ?? '') : null,
    subject, files, onHead: true, ...extra,
  };
}

function session(id: string, paths: string[], extra: Partial<TimelineSessionInput> = {}): TimelineSessionInput {
  return {
    session: id, sourceId: `agent:${id}`, title: id, state: 'working', seenAt: NOW - MIN,
    attention: false, pendingMail: null, tree: 'C:/repo', files: paths.length, documents: [],
    read: { paths, capped: false, subagents: [], receipt: false, shas: [] }, ...extra,
  };
}

describe('docsInSubject', () => {
  it('reads a numeric scope first, then every « doc N » in the text', () => {
    expect(docsInSubject('docs(84,76,101): the served passage')).toEqual([84, 76, 101]);
    expect(docsInSubject('feat(orb): « orb only » is the default (doc 156 §6)')).toEqual([156]);
    expect(docsInSubject('bench(30): split the MMR by step')).toEqual([30]);
    expect(docsInSubject('fix(guard): the verification pass (doc 152 §20)')).toEqual([152]);
  });
  it('names no doc when the subject names none', () => {
    expect(docsInSubject('fix(voice): « Sous-titrage » alone is silence')).toEqual([]);
    expect(docsInSubject('feat(chat): the history splits in three')).toEqual([]);
  });
});

describe('areaOfPath', () => {
  it('names a renderer folder, and a widget file directly in its group', () => {
    expect(areaOfPath(`${R}/widgets/chat/sttCorrections.ts`)).toBe('chat');
    expect(areaOfPath(`${R}/widgets/ChatWidget.voiceSplit.test.tsx`)).toBe('chat');
    expect(areaOfPath(`${R}/shell/voice/VoiceAssistant.tsx`)).toBe('voice');
  });
  it('puts main\'s window and the renderer\'s folder of one feature on the same area', () => {
    expect(areaOfPath(`${M}/windows/floatingOrbWindow.ts`)).toBe('floatingorb');
    expect(areaOfPath(`${R}/shell/floatingOrb/PinnedOrbView.tsx`)).toBe('floatingorb');
    expect(areaOfPath(`${M}/ipc/conversationHandlers.ts`)).toBe('conversation');
  });
  it('names a cartridge and a package by their folder', () => {
    expect(areaOfPath('apps/vitrine-studio/src/App.tsx')).toBe('vitrine-studio');
    expect(areaOfPath('packages/core-engine/src/vault/dev-vault.ts')).toBe('core-engine');
  });
  it('says nothing for the plumbing every feature touches, and for loose files', () => {
    expect(areaOfPath('apps/infinity-edition/src/renderer/src/i18n/locales/fr.json')).toBeNull();
    expect(areaOfPath('apps/infinity-edition/src/preload/index.ts')).toBeNull();
    expect(areaOfPath('apps/vitrine-studio/src/locales/es.json')).toBeNull();
    expect(areaOfPath('scripts/check-agent-collisions.ts')).toBeNull();
    expect(areaOfPath('CLAUDE.md')).toBeNull();
  });
  it('accepts Windows separators', () => {
    expect(areaOfPath('apps\\infinity-edition\\src\\renderer\\src\\components\\widgets\\chat\\x.ts')).toBe('chat');
  });
});

describe('docOfPath', () => {
  it('reads an architecture doc and its mutation file, never the generated inventories', () => {
    expect(docOfPath('docs/architecture/156_pinned-orb.md')).toBe(156);
    expect(docOfPath('docs/verifications/156_pinned-orb.mutations.json')).toBe(156);
    expect(docOfPath('docs/architecture/28_infinity-ipc-reference.md')).toBeNull();
    expect(docOfPath('docs/releases/CHECKLIST.md')).toBeNull();
  });
});

describe('learnAreaToDoc', () => {
  it('maps a folder onto the doc that the commits touching it name', () => {
    const learned = learnAreaToDoc([
      commit('feat(orb): Alt+F4 closes the orb (doc 156)', [`${R}/shell/floatingOrb/a.tsx`, `${M}/windows/floatingOrbWindow.ts`]),
      commit('fix(orb): the ring shows on the band (doc 156 §6)', [`${R}/shell/floatingOrb/b.tsx`]),
    ]);
    expect(learned.get('floatingorb')).toBe(156);
  });
  it('leaves a folder unmapped when its votes split under the agreement bar', () => {
    const learned = learnAreaToDoc([
      commit('perf(core): one IN per vault (doc 30 §11.13)', ['packages/core-engine/src/a.ts']),
      commit('feat(core): re-embed in place (doc 84)', ['packages/core-engine/src/b.ts']),
    ]);
    expect(learned.has('core-engine')).toBe(false);
  });
});

describe('placeCommit', () => {
  const learned = new Map([['floatingorb', 156]]);
  it('a doc in the subject wins over the files', () => {
    const p = placeCommit(commit('fix(x): y (doc 30)', [`${R}/shell/floatingOrb/a.tsx`]), learned);
    expect(p.zone.key).toBe('doc:30');
    expect(p.from).toBe('subject');
  });
  it('a doc file wins over folders', () => {
    const p = placeCommit(commit('docs: say it', ['docs/architecture/157_mail-widget.md', `${R}/widgets/chat/a.ts`]), learned);
    expect(p.zone.key).toBe('doc:157');
    expect(p.from).toBe('files');
  });
  it('a learned folder lands on its doc and says it was learned', () => {
    const p = placeCommit(commit('feat(orb): the bare ring', [`${R}/shell/floatingOrb/a.tsx`]), learned);
    expect(p.zone.key).toBe('doc:156');
    expect(p.from).toBe('learned');
  });
  it('an unknown folder is its own zone; no folder falls back to the scope, then to none', () => {
    expect(placeCommit(commit('feat(chat): x', [`${R}/widgets/chat/a.ts`]), learned).zone.key).toBe('area:chat');
    expect(placeCommit(commit('fix(types): x', ['apps/infinity-edition/src/renderer/src/types/global.d.ts']), learned).zone.key).toBe('scope:types');
    expect(placeCommit(commit('Merge branch main', []), learned).zone.key).toBe('none');
  });
});

describe('relativeTo', () => {
  it('folds slashes, drive case and the Git Bash spelling', () => {
    expect(relativeTo('C:\\Users\\me\\repo', 'c:/users/me/repo/docs/x.md')).toBe('docs/x.md');
    expect(relativeTo('C:/Users/me/repo', '/c/Users/me/repo/apps/a.ts')).toBe('apps/a.ts');
  });
  it('refuses a path outside the tree, a sibling with the same prefix, and the tree itself', () => {
    expect(relativeTo('C:/repo', 'C:/Users/me/AppData/Local/Temp/x.txt')).toBeNull();
    expect(relativeTo('C:/repo', 'C:/repo-old/a.ts')).toBeNull();
    expect(relativeTo('C:/repo', 'C:/repo')).toBeNull();
  });
});

describe('robotStatus', () => {
  it('a question is waiting, whatever its age', () => {
    expect(robotStatus(session('a', [], { state: 'waiting', seenAt: NOW - 5 * 60 * MIN }), NOW)).toBe('waiting');
    expect(robotStatus(session('a', [], { state: 'working', attention: true }), NOW)).toBe('waiting');
  });
  it('declared finished is done; seen recently is live; otherwise quiet — never "working"', () => {
    expect(robotStatus(session('a', [], { state: 'done' }), NOW)).toBe('done');
    expect(robotStatus(session('a', [], { seenAt: NOW - LIVE_MS }), NOW)).toBe('live');
    expect(robotStatus(session('a', [], { seenAt: NOW - LIVE_MS - 1 }), NOW)).toBe('quiet');
    expect(robotStatus(session('a', [], { seenAt: null }), NOW)).toBe('quiet');
  });
});

describe('buildTimeline', () => {
  it('puts commits and sessions of one feature on one lane, named by the doc title', () => {
    const view = buildTimeline({
      // Two commits agree: one commit is not enough to learn a folder (MIN_LEARN_VOTES).
      commits: [commit('feat(orb): x (doc 156 §6)', [`${R}/shell/floatingOrb/a.tsx`]), commit('fix(orb): y (doc 156)', [`${R}/shell/floatingOrb/b.tsx`], 20)],
      sessions: [session('s1', [`${M}/windows/floatingOrbWindow.ts`])],
      docTitles: { 156: 'Épingler l’orbe' },
      now: NOW,
    });
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]?.zone).toMatchObject({ key: 'doc:156', name: 'Épingler l’orbe' });
    expect(view.lanes[0]?.sessions[0]?.from).toBe('learned');
  });

  it('🚨 never folds away a lane holding a session that is not finished', () => {
    const commits = Array.from({ length: 4 }, (_, i) => commit(`feat: x (doc ${100 + i})`, [], i));
    const quiet = { seenAt: NOW - 20 * 60 * MIN };
    const view = buildTimeline({
      commits,
      sessions: [
        session('a', [`${R}/widgets/chat/a.ts`], quiet),
        session('b', [`${R}/widgets/mail/a.ts`], quiet),
        session('c', [`${R}/shell/voice/a.ts`], quiet),
      ],
      docTitles: {}, now: NOW, maxLanes: 1,
    });
    // The freshest commit lane takes the one place (a quiet robot no longer
    // outranks commits, §12.3); the three declared sessions are kept past it.
    expect(view.lanes.map(l => l.zone.key).sort()).toEqual(['area:chat', 'area:mail', 'area:voice', 'doc:100']);
    expect(view.hiddenLanes).toBe(3);
  });

  it('gives a session with no zone the « none » lane rather than dropping it', () => {
    const view = buildTimeline({ commits: [], sessions: [session('lost', [])], docTitles: {}, now: NOW });
    expect(view.lanes.map(l => l.zone.key)).toEqual(['none']);
  });

  it('keeps a question older than the window, drops a finished session older than it', () => {
    const old = NOW - DAY_MS - 60 * MIN;
    const view = buildTimeline({
      commits: [],
      sessions: [
        session('asking', [`${R}/widgets/chat/a.ts`], { state: 'waiting', seenAt: old }),
        session('finished', [`${R}/widgets/mail/a.ts`], { state: 'done', seenAt: old }),
      ],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.flatMap(l => l.sessions.map(s => s.input.session))).toEqual(['asking']);
  });

  it('marks a crowd and names the files two sessions both wrote, plumbing excluded', () => {
    const shared = `${R}/widgets/chat/sttCorrections.ts`;
    const locale = 'apps/infinity-edition/src/renderer/src/i18n/locales/fr.json';
    const view = buildTimeline({
      commits: [],
      sessions: [
        session('a', [shared, locale, `${R}/widgets/chat/a.ts`]),
        session('b', [shared, locale]),
        session('c', [`${R}/widgets/chat/c.ts`], { state: 'done' }),
      ],
      docTitles: {}, now: NOW,
    });
    const lane = view.lanes[0];
    expect(lane?.crowd?.sessions.sort()).toEqual(['a', 'b']);
    expect(lane?.crowd?.sharedFiles).toEqual([shared]);
  });

  it('is no crowd for one session, or for two seen far apart in time', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [
        session('a', [`${R}/widgets/chat/a.ts`]),
        session('b', [`${R}/widgets/chat/b.ts`], { state: 'working', seenAt: NOW - 40 * MIN }),
      ],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes[0]?.crowd).toBeNull();
  });

  it('a validator is green only when a receipt exists on disk', () => {
    const kinds = ['verificateur-logique', 'verificateur-conventions', 'Explore'];
    const build = (receipt: boolean) => buildTimeline({
      commits: [],
      sessions: [session('a', [`${R}/widgets/chat/a.ts`], { read: { paths: [`${R}/widgets/chat/a.ts`], capped: false, subagents: kinds, receipt, shas: [] } })],
      docTitles: {}, now: NOW,
    }).lanes[0]?.sessions[0];
    expect(build(true)?.validators).toEqual([{ kind: 'verificateur-logique', ok: true }, { kind: 'verificateur-conventions', ok: true }]);
    expect(build(false)?.validators.every(v => !v.ok)).toBe(true);
    expect(build(false)?.helpers).toBe(1);
  });

  it('reads the zone from the card\'s own documents when main could not read the transcript', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [session('a', [], { read: null, documents: ['C:\\repo\\docs\\architecture\\152_guard-mode.md'] })],
      docTitles: { 152: 'Sentinel' }, now: NOW,
    });
    expect(view.lanes[0]?.zone.key).toBe('doc:152');
  });

  it('puts the lane with a question first, then the live ones', () => {
    const view = buildTimeline({
      commits: [commit('feat(x): y (doc 1)', [], 1)],
      sessions: [
        session('live', [`${R}/widgets/chat/a.ts`]),
        session('ask', [`${R}/widgets/mail/a.ts`], { state: 'waiting', seenAt: NOW - 60 * MIN }),
      ],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.map(l => l.zone.key)).toEqual(['area:mail', 'area:chat', 'doc:1']);
  });

  it('drops commits outside the window and counts the rest', () => {
    const view = buildTimeline({
      commits: [commit('feat: a (doc 1)', [], 10), commit('feat: b (doc 1)', [], 25 * 60)],
      sessions: [], docTitles: {}, now: NOW,
    });
    expect(view.commitCount).toBe(1);
  });
});

// Made-up shas only: a REAL sha in a fixture would credit every session that
// reads this file with that commit (doc 140 §22).
const SHA_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const SHA_B = 'f00dfeed0000000000000000000000000000beef';
const SHA_TWIN1 = 'deadbeef11000000000000000000000000000001';
const SHA_TWIN2 = 'deadbeef22000000000000000000000000000002';

function withShas(id: string, paths: string[], shas: string[] | null, extra: Partial<TimelineSessionInput> = {}): TimelineSessionInput {
  return session(id, paths, { read: { paths, capped: false, subagents: [], receipt: false, shas }, ...extra });
}

describe('recordedLinks — who laid a bead (doc 158 §10)', () => {
  it('ties a commit to the session that printed its short sha, at the length git printed', () => {
    const a = commit('feat(orb): x (doc 156)', [], 20, { sha: SHA_A });
    const b = commit('fix(chat): y', [], 10, { sha: SHA_B });
    const links = recordedLinks([a, b], [withShas('s1', [], ['a1b2c3d4e']), withShas('s2', [], ['f00dfee'])]);
    expect(links.get(SHA_A)).toEqual(['s1']);
    expect(links.get(SHA_B)).toEqual(['s2']);
  });

  it('🚨 links NOTHING when the printed sha is the prefix of two commits', () => {
    const t1 = commit('feat: one (doc 1)', [], 20, { sha: SHA_TWIN1 });
    const t2 = commit('feat: two (doc 1)', [], 10, { sha: SHA_TWIN2 });
    const view = buildTimeline({ commits: [t1, t2], sessions: [withShas('s1', [], ['deadbee'])], docTitles: {}, now: NOW });
    const beads = view.lanes.flatMap(l => l.commits);
    expect(beads.map(c => c.recordedBy)).toEqual([[], []]);
    expect(view.linked).toBe(0);
    // A longer print that names one of them is still a record.
    expect(recordedLinks([t1, t2], [withShas('s1', [], ['deadbeef22'])]).get(SHA_TWIN2)).toEqual(['s1']);
  });

  it('refuses a print shorter than git ever prints: six digits are not a sha', () => {
    const a = commit('feat: x (doc 1)', [], 20, { sha: SHA_A });
    expect(recordedLinks([a], [withShas('s1', [], ['a1b2c3'])]).size).toBe(0);
    expect(recordedLinks([a], [withShas('s1', [], ['a1b2c3d'])]).get(SHA_A)).toEqual(['s1']);
  });

  it('links a commit made on a worktree branch nobody merged (not reached from HEAD)', () => {
    const a = commit('feat(chantier): lot 1 (doc 158)', [], 20, { sha: SHA_A, onHead: false });
    const view = buildTimeline({ commits: [a], sessions: [withShas('wt', [], ['a1b2c3d4e'])], docTitles: {}, now: NOW });
    const bead = view.lanes.flatMap(l => l.commits)[0];
    expect(bead?.onHead).toBe(false);
    expect(bead?.recordedBy).toEqual(['wt']);
  });

  it('is global: a robot on one line laid a bead on another, and neither moves', () => {
    const a = commit('docs(149): the planner (doc 149)', [], 20, { sha: SHA_A });
    const view = buildTimeline({
      commits: [a], sessions: [withShas('s1', [`${R}/widgets/chat/x.ts`], ['a1b2c3d4e'])], docTitles: {}, now: NOW,
    });
    const bead = view.lanes.find(l => l.zone.key === 'doc:149')?.commits[0];
    const robot = view.lanes.find(l => l.zone.key === 'area:chat')?.sessions[0];
    expect(bead?.recordedBy).toEqual(['s1']);
    expect(robot?.laid).toBe(1);
  });

  it('🎭 shows two recorders and decides for neither (a forked conversation copies the line)', () => {
    const a = commit('feat: x (doc 1)', [], 20, { sha: SHA_A });
    const view = buildTimeline({
      commits: [a], sessions: [withShas('fork', [], ['a1b2c3d4e']), withShas('orig', [], ['a1b2c3d4e'])], docTitles: {}, now: NOW,
    });
    expect(view.lanes.flatMap(l => l.commits)[0]?.recordedBy).toEqual(['fork', 'orig']);
    expect(view.linked).toBe(0);
    expect(view.ambiguous).toBe(1);
    expect(view.lanes.flatMap(l => l.sessions).map(s => s.laid)).toEqual([0, 0]);
  });

  it('🎭 never ties a commit to the nearest session: no record, no link', () => {
    // Same files, same minute: the coincidence Loom calls « inferred ». Not this lot's link.
    const a = commit('fix(chat): y', [`${R}/widgets/chat/x.ts`], 1, { sha: SHA_A });
    const view = buildTimeline({ commits: [a], sessions: [withShas('s1', [`${R}/widgets/chat/x.ts`], [])], docTitles: {}, now: NOW });
    expect(view.lanes.flatMap(l => l.commits)[0]?.recordedBy).toEqual([]);
    expect(view.lanes.flatMap(l => l.sessions)[0]?.laid).toBe(0);
  });

  it('🎭 says « not measured » when the transcript or its shas were not read, never zero', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [session('gone', [], { read: null }), withShas('old-main', [], null)],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.flatMap(l => l.sessions).map(s => s.laid)).toEqual([null, null]);
  });

  it('counts only the commits of the window', () => {
    const old = commit('feat: old (doc 1)', [], 25 * 60, { sha: SHA_A });
    const view = buildTimeline({ commits: [old], sessions: [withShas('s1', [], ['a1b2c3d4e'])], docTitles: {}, now: NOW });
    expect(view.linked).toBe(0);
    expect(view.lanes.flatMap(l => l.sessions)[0]?.laid).toBe(0);
  });
});

function withCommands(id: string, commands: Array<{ subject: string; minutesAgo: number }> | null, shas: string[] | null = []): TimelineSessionInput {
  return session(id, [], {
    read: {
      paths: [], capped: false, subagents: [], receipt: false, shas,
      commands: commands === null ? null : commands.map(c => ({ subject: c.subject, at: NOW - c.minutesAgo * MIN })),
    },
  });
}

describe('recordedLinks — the command a session ran (doc 158 §13)', () => {
  it('ties a quiet commit to the session that ran `git commit` with its subject, at that time', () => {
    const a = commit('fix(chat): a title keeps its name', [], 20, { sha: SHA_A });
    const view = buildTimeline({ commits: [a], sessions: [withCommands('s1', [{ subject: 'fix(chat): a title keeps its name', minutesAgo: 21 }])], docTitles: {}, now: NOW });
    expect(view.lanes.flatMap(l => l.commits)[0]?.recordedBy).toEqual(['s1']);
    expect(view.linked).toBe(1);
    expect(view.lanes.flatMap(l => l.sessions)[0]?.laid).toBe(1);
  });

  it('🚨 holds the commit to the COMMAND\'s window, never the session\'s', () => {
    const a = commit('fix: same words', [], 20, { sha: SHA_A });
    // A command that ran an hour before the commit, or after it, did not make it.
    expect(recordedLinks([a], [withCommands('early', [{ subject: 'fix: same words', minutesAgo: 80 }])]).size).toBe(0);
    expect(recordedLinks([a], [withCommands('late', [{ subject: 'fix: same words', minutesAgo: 10 }])]).size).toBe(0);
    // The edges: a minute of skew before, ten minutes after.
    expect(recordedLinks([a], [withCommands('skew', [{ subject: 'fix: same words', minutesAgo: 19 }])]).get(SHA_A)).toEqual(['skew']);
    expect(recordedLinks([a], [withCommands('slow', [{ subject: 'fix: same words', minutesAgo: 30 }])]).get(SHA_A)).toEqual(['slow']);
    expect(recordedLinks([a], [withCommands('too-slow', [{ subject: 'fix: same words', minutesAgo: 31 }])]).size).toBe(0);
  });

  it('a rebased commit keeps its author date: that one is held to the command too', () => {
    const rebased = commit('feat(orb): the planner asks', [], 20, { sha: SHA_A, authoredAt: NOW - 260 * MIN });
    expect(recordedLinks([rebased], [withCommands('s1', [{ subject: 'feat(orb): the planner asks', minutesAgo: 261 }])]).get(SHA_A)).toEqual(['s1']);
    // A main older than §13 sends no author date: the committer date alone decides.
    const old = commit('feat(orb): the planner asks', [], 20, { sha: SHA_A });
    expect(recordedLinks([old], [withCommands('s1', [{ subject: 'feat(orb): the planner asks', minutesAgo: 261 }])]).size).toBe(0);
  });

  it('EXACTLY the subject: a prefix, a different case or a longer subject is no record', () => {
    const a = commit('fix(chat): a title keeps its name', [], 20, { sha: SHA_A });
    for (const subject of ['fix(chat): a title', 'Fix(chat): a title keeps its name', 'fix(chat): a title keeps its name too']) {
      expect(recordedLinks([a], [withCommands('s1', [{ subject, minutesAgo: 21 }])]).size).toBe(0);
    }
    expect(recordedLinks([a], [withCommands('s1', [{ subject: '  fix(chat): a title keeps its name ', minutesAgo: 21 }])]).get(SHA_A)).toEqual(['s1']);
    // A subject with capitals is matched as written, never folded.
    const revert = commit('Revert "fix(chat): a title keeps its name"', [], 20, { sha: SHA_B });
    expect(recordedLinks([revert], [withCommands('s1', [{ subject: 'Revert "fix(chat): a title keeps its name"', minutesAgo: 21 }])]).get(SHA_B)).toEqual(['s1']);
  });

  it('🎭 two sessions that ran the same subject at the same minute: shown, never decided', () => {
    const a = commit('chore: regenerate the inventory', [], 20, { sha: SHA_A });
    const view = buildTimeline({
      commits: [a],
      sessions: [withCommands('one', [{ subject: 'chore: regenerate the inventory', minutesAgo: 21 }]), withCommands('two', [{ subject: 'chore: regenerate the inventory', minutesAgo: 20 }])],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes.flatMap(l => l.commits)[0]?.recordedBy).toEqual(['one', 'two']);
    expect(view.linked).toBe(0);
    expect(view.ambiguous).toBe(1);
  });

  it('the two records agree into one link, never two', () => {
    const a = commit('fix: both', [], 20, { sha: SHA_A });
    const both = withCommands('s1', [{ subject: 'fix: both', minutesAgo: 21 }], ['a1b2c3d4e']);
    expect(recordedLinks([a], [both]).get(SHA_A)).toEqual(['s1']);
  });

  it('one command, one commit and its cherry-picked copy: both are the session\'s', () => {
    const a = commit('fix: picked', [], 20, { sha: SHA_A, onHead: false });
    const b = commit('fix: picked', [], 15, { sha: SHA_B, authoredAt: NOW - 20 * MIN });
    const links = recordedLinks([a, b], [withCommands('s1', [{ subject: 'fix: picked', minutesAgo: 21 }])]);
    expect([links.get(SHA_A), links.get(SHA_B)]).toEqual([['s1'], ['s1']]);
  });

  it('🎭 « not measured » only when NEITHER record was sent; a sent list, even empty, is a measure', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [withCommands('none-sent', null, null), withCommands('commands-only', [], null), withCommands('shas-only', null, [])],
      docTitles: {}, now: NOW,
    });
    const laid = Object.fromEntries(view.lanes.flatMap(l => l.sessions).map(s => [s.input.session, s.laid]));
    expect(laid).toEqual({ 'none-sent': null, 'commands-only': 0, 'shas-only': 0 });
  });

  it('skips a record main could not have sent (no subject, no time)', () => {
    const a = commit('fix: x', [], 20, { sha: SHA_A });
    const broken = session('s1', [], {
      read: { paths: [], capped: false, subagents: [], receipt: false, shas: [], commands: [{ subject: 'fix: x', at: Number.NaN }, { subject: 5 as unknown as string, at: NOW - 21 * MIN }] },
    });
    expect(recordedLinks([a], [broken]).size).toBe(0);
  });
});

describe('sessionAccent', () => {
  it('🚨 derives a STABLE colour — the same session, every call', () => {
    // A Math.random() version passes a twice-called check one time in five: many ids, so it cannot.
    for (let i = 0; i < 40; i++) {
      const id = `session-${i}-${'x'.repeat(i % 7)}`;
      expect(sessionAccent(id)).toBe(sessionAccent(id));
    }
  });
  it('pins the mapping — changing the hash or the palette recolours every robot', () => {
    expect([sessionAccent('a'), sessionAccent('b'), sessionAccent('c')]).toEqual(['var(--accent-violet)', 'var(--accent-fuchsia-text)', 'var(--accent-info-text)']);
  });
  it('spreads across the palette rather than answering one colour for everything', () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => sessionAccent(`s${i}`)));
    expect(seen.size).toBe(SESSION_ACCENTS.length);
  });
});
