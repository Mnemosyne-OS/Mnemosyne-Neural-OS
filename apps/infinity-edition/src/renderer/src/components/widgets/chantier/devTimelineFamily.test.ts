// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineFamily.test.ts — the sessions that started one another (doc 158
 * §16): who heads a family, how a lane orders it, and why a family on one
 * zone is not a crowd. The tree is this machine's, measured 2026-10-15: a
 * session started « lot 1 », which started two more.
 */
import { describe, it, expect } from 'vitest';
import { childrenOf, familyOf, familyOrder, lineageFrom, type SessionLineage } from './devTimelineFamily';
import { buildTimeline, type TimelineSessionInput } from './devTimelineModel';

const R = 'apps/infinity-edition/src/renderer/src/components';
const NOW = Date.parse('2026-10-15T08:00:00Z');
const MIN = 60_000;

const line = (parent: string | null, extra: Partial<SessionLineage> = {}): SessionLineage => ({ parent, parentUnread: false, title: null, ...extra });
/** Timeline → lot1 → {link, recipe}, as the desktop app recorded them. */
const TREE = new Map<string, SessionLineage>([
  ['timeline', line(null)], ['lot1', line('timeline')], ['link', line('lot1')], ['recipe', line('lot1')],
]);

function session(id: string, file: string, extra: Partial<TimelineSessionInput> = {}): TimelineSessionInput {
  return {
    session: id, sourceId: '', title: id, state: null, seenAt: NOW - 2 * MIN,
    attention: false, pendingMail: null, tree: 'C:/repo', files: null, documents: [],
    read: { paths: [`${R}/widgets/chantier/${file}`], capped: false, subagents: [], receipt: false, shas: [] }, ...extra,
  };
}

describe('lineageFrom', () => {
  it('keeps what it can check and drops the rest; no list is « not read », never an empty lineage', () => {
    expect(lineageFrom(undefined)).toBeNull();
    expect(lineageFrom(null)).toBeNull();
    const m = lineageFrom([
      { session: 'a', parent: 'b', parentUnread: false, title: 'A' },
      { session: '../x', parent: null },
      { session: 'c', parent: 42, parentUnread: 'yes', title: '  ' },
    ]);
    expect([...(m?.keys() ?? [])]).toEqual(['a', 'c']);
    expect(m?.get('c')).toEqual({ parent: null, parentUnread: false, title: null });
  });
});

describe('familyOf', () => {
  it('names the session at the top of the chain', () => {
    expect(familyOf('recipe', TREE)).toBe('timeline');
    expect(familyOf('timeline', TREE)).toBe('timeline');
  });

  it('🎭 an unknown lineage is its own family, never folded into another', () => {
    expect(familyOf('stranger', TREE)).toBe('stranger');
    expect(familyOf('recipe', null)).toBe('recipe');
  });

  it('a loop in the records stops instead of spinning', () => {
    const loop = new Map([['a', line('b')], ['b', line('a')]]);
    expect(['a', 'b']).toContain(familyOf('a', loop));
  });
});

describe('childrenOf', () => {
  it('lists the sessions the lineage says it started', () => {
    expect(childrenOf('lot1', TREE).sort()).toEqual(['link', 'recipe']);
    expect(childrenOf('lot1', null)).toEqual([]);
  });
});

describe('familyOrder', () => {
  const m = (id: string, family: string, parent: string | null) => ({ input: { session: id }, family, parent });

  it('puts each child right after its parent, depth first, as a sidebar lists them', () => {
    const sorted = [m('link', 'T', 'lot1'), m('x', 'X', null), m('timeline', 'T', null), m('recipe', 'T', 'lot1'), m('lot1', 'T', 'timeline')];
    expect(familyOrder(sorted).map(s => s.input.session)).toEqual(['timeline', 'lot1', 'link', 'recipe', 'x']);
  });

  it('a child whose parent stands on another lane heads its own branch; nothing is dropped', () => {
    const sorted = [m('b', 'T', 'elsewhere'), m('a', 'T', 'elsewhere'), m('a1', 'T', 'a')];
    expect(familyOrder(sorted).map(s => s.input.session)).toEqual(['b', 'a', 'a1']);
  });

  it('a loop keeps every member', () => {
    expect(familyOrder([m('a', 'F', 'b'), m('b', 'F', 'a')])).toHaveLength(2);
  });
});

describe('a family on one zone is not a crowd (the first look in the app, §16)', () => {
  it('one session and the two it started, on the same files, draw no red', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [session('timeline', 'a.ts'), session('link', 'a.ts'), session('recipe', 'a.ts')],
      docTitles: {}, now: NOW, lineage: TREE,
    });
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]?.crowd).toBeNull();
  });

  it('without the lineage the same three are a crowd, as before', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [session('timeline', 'a.ts'), session('link', 'a.ts'), session('recipe', 'a.ts')],
      docTitles: {}, now: NOW,
    });
    expect(view.lanes[0]?.crowd?.sessions).toHaveLength(3);
  });

  it('a stranger on the zone makes it a crowd, and a file is shared only between two families', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [
        session('timeline', 'a.ts', { read: { paths: [`${R}/widgets/chantier/a.ts`, `${R}/widgets/chantier/b.ts`], capped: false, subagents: [], receipt: false, shas: [] } }),
        session('link', 'b.ts'),
        session('stranger', 'a.ts'),
      ],
      docTitles: {}, now: NOW, lineage: TREE,
    });
    const crowd = view.lanes[0]?.crowd;
    expect(crowd?.sessions).toHaveLength(3);
    // b.ts is written twice, but inside one family: only a.ts is shared.
    expect(crowd?.sharedFiles).toEqual([`${R}/widgets/chantier/a.ts`]);
  });

  it('on the lane, the family stands together and the stranger after it', () => {
    const view = buildTimeline({
      commits: [],
      sessions: [
        session('recipe', 'a.ts', { seenAt: NOW - MIN }),
        session('stranger', 'a.ts', { seenAt: NOW - 2 * MIN }),
        session('timeline', 'a.ts', { seenAt: NOW - 3 * MIN }),
        session('lot1', 'a.ts', { seenAt: NOW - 4 * MIN }),
      ],
      docTitles: {}, now: NOW, lineage: TREE,
    });
    const lane = view.lanes[0];
    expect(lane?.sessions.map(s => s.input.session)).toEqual(['timeline', 'lot1', 'recipe', 'stranger']);
    expect(lane?.sessions.map(s => s.family)).toEqual(['timeline', 'timeline', 'timeline', 'stranger']);
    expect(lane?.sessions[2]?.parent).toBe('lot1');
  });
});
