// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineCustom.test.ts — the IDE Timeline as the user's agents shape it
 * (doc 158 §21): the settings file read through an allow-list, and what it
 * may and may not do to the frise.
 */
import { describe, it, expect } from 'vitest';
import { agentInstructions, colorOf, parseView, planProgress, safePointOf, TOP_FIELDS, viewFrom, ZONE_FIELD_NAMES, type CustomView } from './devTimelineCustom';
import { buildTimeline, type TimelineCommit, type TimelineSessionInput } from './devTimelineModel';

const NOW = Date.parse('2026-10-15T20:00:00Z');
const MIN = 60_000;
const ok = (raw: unknown): CustomView => {
  const r = parseView(raw, 'C:/repo', 'C:/repo/.claude/ide-timeline.json', NOW - 5 * MIN);
  if (r.k !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.view;
};

describe('parseView: data, never code', () => {
  it('reads the fields it knows and NAMES every one it ignores', () => {
    const v = ok({
      version: 1, by: 'Voice session', colour: 'red', window: '7d',
      zones: [{ id: 'voice', label: 'Voice', match: ['doc:31', 'area:voice', 'rm -rf /'], color: 'teal', pin: true, extra: 1 }],
      milestones: [{ at: '2026-10-30', label: 'Release 1.9' }, { at: 'next week', label: 'x' }],
      beads: { names: { feat: 'new', chore: 'x' }, hide: ['other', 'docs'] },
    });
    expect(v.by).toBe('Voice session');
    expect(v.window).toBe(168);
    expect(v.zones).toEqual([{ id: 'voice', label: 'Voice', match: ['doc:31', 'area:voice'], color: 'var(--accent-teal-text)', pin: true, hide: false, note: null, plan: [] }]);
    expect(v.milestones).toEqual([{ at: Date.parse('2026-10-30'), label: 'Release 1.9' }]);
    expect(v.beads).toEqual({ names: { feat: 'new' }, hide: ['other'] });
    expect(v.ignored.sort()).toEqual(['beads.hide.docs', 'beads.names.chore', 'colour', 'milestones[1]', 'zones[0].extra', 'zones[0].match[2]'].sort());
  });

  it('a colour is a palette name or #rrggbb, never a CSS string', () => {
    expect(colorOf('violet')).toBe('var(--accent-violet)');
    expect(colorOf('#12ab9F')).toBe('#12ab9f');
    expect(colorOf('url(https://evil/x.png)')).toBeNull();
    expect(colorOf('red; background: url(x)')).toBeNull();
  });

  it('a zone without an id or a label is dropped and named; a duplicate id too', () => {
    const v = ok({ zones: [{ label: 'No id' }, { id: 'a', label: 'A' }, { id: 'a', label: 'Again' }, { id: 'bad id!', label: 'B' }] });
    expect(v.zones.map(z => z.id)).toEqual(['a']);
    expect(v.ignored).toEqual(['zones[0]', 'zones[2]', 'zones[3]']);
  });

  it('refuses another version by name, and a file that is not an object', () => {
    expect(parseView({ version: 2 }, 't', 'f', 0)).toMatchObject({ k: 'error', error: expect.stringContaining('VERSION') });
    expect(parseView([1, 2], 't', 'f', 0)).toMatchObject({ k: 'error', error: expect.stringContaining('NOT_AN_OBJECT') });
  });
});

describe('viewFrom', () => {
  it('none without a file; the parser\'s words when it does not parse; the first readable one otherwise', () => {
    expect(viewFrom(undefined)).toEqual({ k: 'none' });
    expect(viewFrom([])).toEqual({ k: 'none' });
    expect(viewFrom([{ tree: 'a', file: 'fa', error: 'Unexpected token } in JSON at position 12' }]))
      .toEqual({ k: 'error', tree: 'a', file: 'fa', error: 'Unexpected token } in JSON at position 12' });
    const r = viewFrom([{ tree: 'a', file: 'fa', error: 'bad' }, { tree: 'b', file: 'fb', mtimeMs: 1, raw: { by: 'B' } }]);
    expect(r.k === 'ok' && r.view.tree).toBe('b');
  });
});

describe('agentInstructions', () => {
  it('lists the zone keys on the frise right now, which is what makes the format learnable', () => {
    const text = agentInstructions([{ key: 'doc:158', title: 'IDE Timeline' }, { key: 'area:chat', title: 'chat' }]);
    expect(text).toContain('- doc:158  IDE Timeline');
    expect(text).toContain('- area:chat  chat');
    expect(text).toContain('.claude/ide-timeline.json');
  });

  it('🚨 shows EVERY field of the format in its example: a field the agent never sees is a field nobody uses', () => {
    const text = agentInstructions([]);
    for (const k of [...TOP_FIELDS, ...ZONE_FIELD_NAMES]) expect(text, k).toContain(`"${k}":`);
  });

  it('tells the agent to give a planned zone its match, or its commits land elsewhere', () => {
    expect(agentInstructions([])).toMatch(/planned zone a "match"/);
  });
});

describe('for people who build by talking to their agent (§21.3)', () => {
  it('reads a note, a plan and safe points, and names what it drops', () => {
    const v = ok({
      simple: true,
      zones: [{ id: 'pay', label: 'Payment', note: 'Card works, refunds next.', plan: [
        { label: 'Card', state: 'done' }, { label: 'Refunds', state: 'doing' }, { label: 'x', state: 'maybe' },
      ] }],
      safePoints: [{ commit: 'DA1D91942', label: 'Mail works' }, { commit: 'nothex!', label: 'bad' }],
    });
    expect(v.simple).toBe(true);
    expect(v.zones[0]?.note).toBe('Card works, refunds next.');
    expect(v.zones[0]?.plan).toEqual([{ label: 'Card', state: 'done' }, { label: 'Refunds', state: 'doing' }]);
    expect(v.safePoints).toEqual([{ commit: 'da1d91942', label: 'Mail works' }]);
    expect(v.ignored.sort()).toEqual(['safePoints[1]', 'zones[0].plan[2]']);
  });

  it('🎭 no plan is no progress, never 0/0', () => {
    expect(planProgress([])).toBeNull();
    expect(planProgress([{ label: 'a', state: 'done' }, { label: 'b', state: 'todo' }])).toEqual({ done: 1, total: 2 });
  });

  it('a safe point is found by its sha prefix', () => {
    expect(safePointOf('da1d91942abc', [{ commit: 'da1d91942', label: 'x' }])?.label).toBe('x');
    expect(safePointOf('aabcc31a5', [{ commit: 'da1d91942', label: 'x' }])).toBeNull();
  });

  it('a zone with a plan has its lane before anything landed on it', () => {
    const view = buildTimeline({
      commits: [], sessions: [], docTitles: {}, now: NOW,
      custom: ok({ zones: [{ id: 'pay', label: 'Payment', plan: [{ label: 'Card', state: 'todo' }] }] }),
    });
    expect(view.lanes.map(l => l.zone.key)).toEqual(['custom:pay']);
  });
});

// ── What the file does to the frise ─────────────────────────────────────────
const R = 'apps/infinity-edition/src/renderer/src/components';
const commit = (doc: number, minutesAgo: number): TimelineCommit => ({
  sha: `${doc}-${minutesAgo}`.padEnd(40, 'a'), at: NOW - minutesAgo * MIN, type: 'feat', scope: '',
  subject: `feat: x (doc ${doc})`, files: [], onHead: true,
});
const session = (id: string, folder: string, extra: Partial<TimelineSessionInput> = {}): TimelineSessionInput => ({
  session: id, sourceId: '', title: id, state: null, seenAt: NOW - 3 * 60 * MIN,
  attention: false, pendingMail: null, tree: 'C:/repo', files: null, documents: [],
  read: { paths: [`${R}/widgets/${folder}/a.ts`], capped: false, subagents: [], receipt: false, shas: [] }, ...extra,
});
const frise = (custom: CustomView | null, extra: { sessions?: TimelineSessionInput[]; maxLanes?: number; commits?: TimelineCommit[] } = {}) => buildTimeline({
  commits: extra.commits ?? [commit(31, 10), commit(84, 20), commit(30, 30)],
  sessions: extra.sessions ?? [], docTitles: {}, now: NOW, custom, maxLanes: extra.maxLanes,
});

describe('the settings on the frise', () => {
  it('several keys merge into ONE lane under the agents\' name', () => {
    const view = frise(ok({ zones: [{ id: 'retrieval', label: 'Retrieval', match: ['doc:84', 'doc:30'] }] }));
    const lane = view.lanes.find(l => l.zone.key === 'custom:retrieval');
    expect(lane?.zone.name).toBe('Retrieval');
    expect(lane?.commits).toHaveLength(2);
    expect(lane?.keys).toEqual(['doc:84', 'doc:30']);
    expect(view.lanes.map(l => l.zone.key)).not.toContain('doc:84');
  });

  it('a pinned lane comes first among its rank, never above a robot that waits', () => {
    const pinned = ok({ zones: [{ id: 'old', label: 'Old', match: ['doc:30'], pin: true }] });
    expect(frise(pinned).lanes[0]?.zone.key).toBe('custom:old');
    const withWaiter = frise(pinned, { sessions: [session('w', 'chat', { state: 'waiting', sourceId: 'agent:w', seenAt: NOW - MIN })] });
    expect(withWaiter.lanes.map(l => l.zone.key).slice(0, 2)).toEqual(['area:chat', 'custom:old']);
  });

  it('a pinned zone nothing landed on still has its lane, and stays past the fold', () => {
    const view = frise(ok({ zones: [{ id: 'next', label: 'Next feature', pin: true }] }), { maxLanes: 1 });
    expect(view.lanes.map(l => l.zone.key)).toContain('custom:next');
  });

  it('🚨 hide removes a quiet zone, never one where an agent waits or works', () => {
    const hide = ok({ zones: [{ id: 'chat', label: 'Chat', match: ['area:chat'], hide: true }] });
    const quiet = frise(hide, { sessions: [session('q', 'chat')] });
    expect(quiet.lanes.map(l => l.zone.key)).not.toContain('custom:chat');
    expect(quiet.hiddenByView).toBe(1);
    const open = frise(hide, { sessions: [session('w', 'chat', { state: 'waiting', sourceId: 'agent:w' })] });
    const lane = open.lanes.find(l => l.zone.key === 'custom:chat');
    expect(lane?.hiddenButOpen).toBe(true);
    expect(open.hiddenByView).toBe(0);
  });

  it('without settings the frise is the default one (the raw view)', () => {
    const view = frise(null);
    expect(view.lanes.every(l => l.custom === null && l.keys.length === 1)).toBe(true);
    expect(view.hiddenByView).toBe(0);
  });
});
