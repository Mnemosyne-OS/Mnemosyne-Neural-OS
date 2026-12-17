// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitStack.test.ts — membership and order of an anchored column.
 *
 * The three things that would look like a working feature and are not: a card
 * landing on the desktop the human happens to be looking at, a column that
 * reorders itself between publishes, and a card that belongs nowhere quietly
 * disappearing.
 */
import { describe, it, expect } from 'vitest';
import { anchoredHere, unrouted, stackFor, bindableProject, belongingOf } from './cockpitStack';
import type { PinnedCard } from './cockpitStore';
import type { RoutableDesktop } from '../desktops/desktopProject';

const desktops: RoutableDesktop[] = [
  { id: 'os', name: 'dev OS', project: 'c:/dev/os' },
  { id: 'cafe', name: 'Bakery shop', project: 'c:/dev/bakery' },
  { id: 'free', name: 'scratch' },
  // A board kept for a trade: no git root, so nothing can ever bind it, and the
  // human said homeless cards do not belong here.
  { id: 'compta', name: 'compta', showsUnrouted: false },
];

const entry = (key: string, tree: string | null, startedAt?: string): PinnedCard =>
  ({
    key,
    sourceId: `agent:${key}`,
    card: { id: key, tree, stats: startedAt ? { startedAt } : undefined },
    pin: {},
    publishedAt: 0,
  } as unknown as PinnedCard);

describe('anchoredHere', () => {
  it('keeps only the cards whose project this desktop answers for', () => {
    const all = [
      entry('a', 'C:/dev/os', '2026-09-11T10:00:00.000Z'),
      entry('b', 'C:/dev/bakery', '2026-09-11T10:01:00.000Z'),
      entry('c', 'C:\\dev\\OS', '2026-09-11T10:02:00.000Z'),
    ];
    expect(anchoredHere(all, desktops, 'os').map(e => e.key)).toEqual(['a', 'c']);
    expect(anchoredHere(all, desktops, 'cafe').map(e => e.key)).toEqual(['b']);
  });

  it('puts two worktrees of one project in the same column', () => {
    // The worktree does not matter: the project itself does.
    const all = [
      entry('a', 'C:/dev/os', '2026-09-11T10:00:00.000Z'),
      entry('b', 'C:/dev/os/.claude/worktrees/agent-xyz', '2026-09-11T10:01:00.000Z'),
    ];
    expect(anchoredHere(all, desktops, 'os').map(e => e.key)).toEqual(['a', 'b']);
  });

  it('orders by arrival, oldest first', () => {
    const all = [
      entry('late', 'C:/dev/os', '2026-09-11T12:00:00.000Z'),
      entry('early', 'C:/dev/os', '2026-09-11T08:00:00.000Z'),
    ];
    expect(anchoredHere(all, desktops, 'os').map(e => e.key)).toEqual(['early', 'late']);
  });

  /**
   * 🎭 A card with no readable start sorts LAST, and it must never poison the
   * comparator: `Date.parse` of nothing is NaN, and NaN in a sort scrambles the
   * whole list — the column would reorder between publishes with nothing to
   * blame for it.
   */
  it('sends an unreadable start to the end without scrambling the rest', () => {
    // 🪤 The keys are chosen so the date order and the key order DISAGREE. With
    // names that happen to sort the same way, this test passes even when the
    // sort is broken: `NaN` is falsy, so a NaN comparison falls through to the
    // key tie-break and quietly produces the right answer for the wrong reason.
    // Caught by mutation, never by reading.
    const all = [
      entry('aaa-nodate', 'C:/dev/os'),
      entry('bbb-bad', 'C:/dev/os', 'yesterday'),
      entry('yyy', 'C:/dev/os', '2026-09-11T09:00:00.000Z'),
      entry('zzz', 'C:/dev/os', '2026-09-11T08:00:00.000Z'),
    ];
    expect(anchoredHere(all, desktops, 'os').map(e => e.key))
      .toEqual(['zzz', 'yyy', 'aaa-nodate', 'bbb-bad']);
  });

  it('is steady when two sessions share a millisecond', () => {
    const same = '2026-09-11T08:00:00.000Z';
    const all = [entry('z', 'C:/dev/os', same), entry('a', 'C:/dev/os', same)];
    // A column that shuffles on every publish is worse than one in an
    // arbitrary but steady order.
    expect(anchoredHere(all, desktops, 'os').map(e => e.key)).toEqual(['a', 'z']);
    expect(anchoredHere([...all].reverse(), desktops, 'os').map(e => e.key)).toEqual(['a', 'z']);
  });

  it('anchors nothing when there is no desktop to anchor to', () => {
    const all = [entry('a', 'C:/dev/os', '2026-09-11T10:00:00.000Z')];
    expect(anchoredHere(all, desktops, null)).toEqual([]);
    // 🚨 And never onto a desktop that never claimed a project — that would be
    // the card landing wherever the human happens to be looking.
    expect(anchoredHere(all, desktops, 'free')).toEqual([]);
  });
});

describe('unrouted', () => {
  const homeless = [
    entry('known', 'C:/dev/os', '2026-09-11T10:00:00.000Z'),
    entry('elsewhere', 'C:/dev/unclaimed', '2026-09-11T10:01:00.000Z'),
    entry('nowhere', null, '2026-09-11T10:02:00.000Z'),
  ];

  it('collects the cards no desktop answers for, instead of losing them', () => {
    // A session with no working tree at all is a real case, not a defensive
    // one — doc 93 counted 91 of 288 carrying neither project nor branch.
    expect(unrouted(homeless, desktops, 'free').map(e => e.key)).toEqual(['elsewhere', 'nowhere']);
  });

  /**
   * 🚨 The defect this argument exists for. Homeless cards used to be drawn on
   * EVERY board; a plane kept by trade or by client can never be bound to a
   * project, so all of them landed on all of those at once — « si 50 agents y a
   * plus de place sur l'écran ».
   */
  it('draws none of them on a desktop the human took them off', () => {
    expect(unrouted(homeless, desktops, 'compta')).toEqual([]);
  });

  /**
   * ⛔ And still draws them on a desktop that answers for a project, because
   * nobody said otherwise about that one: hiding by derivation is what took a
   * third of the cards off the board Tony works on (doc 110 §14.6).
   */
  it('still draws them on a bound desktop', () => {
    expect(unrouted(homeless, desktops, 'os').map(e => e.key)).toEqual(['elsewhere', 'nowhere']);
  });

  /**
   * 🎭 An unknown desktop has expressed nothing. Hiding on an unknown is the
   * failure the old "draw everywhere" rule was written to avoid, and the one
   * thing this change must not bring back.
   */
  it('still draws them when the desktop is unknown', () => {
    expect(unrouted(homeless, desktops, null).map(e => e.key)).toEqual(['elsewhere', 'nowhere']);
    expect(unrouted(homeless, desktops, 'ghost').map(e => e.key)).toEqual(['elsewhere', 'nowhere']);
  });

  it('orders them oldest first, like the anchored column', () => {
    const all = [
      entry('late', null, '2026-09-11T12:00:00.000Z'),
      entry('early', null, '2026-09-11T08:00:00.000Z'),
    ];
    expect(unrouted(all, desktops, 'free').map(e => e.key)).toEqual(['early', 'late']);
  });
});

describe('stackFor', () => {
  const all = [
    entry('a', 'C:/dev/os', '2026-09-11T10:00:00.000Z'),
    entry('b', 'C:/dev/bakery', '2026-09-11T10:01:00.000Z'),
    entry('c', null, '2026-09-11T10:02:00.000Z'),
  ];

  it('never puts one card in both lists', () => {
    // 'free' shows homeless cards, so both lists have something in them here.
    const { anchored, unrouted: loose } = stackFor(all, desktops, 'free');
    expect(anchored).toEqual([]);
    expect(loose.map(e => e.key)).toEqual(['c']);
    // 'a' and 'b' are anchored, just not HERE — and neither may fall into
    // "unrouted" and be drawn a second time.
    const keys = [...anchored, ...loose].map(e => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain('a');
    expect(keys).not.toContain('b');
  });

  it('keeps the anchored column on its own board, and the homeless with it', () => {
    const { anchored, unrouted: loose } = stackFor(all, desktops, 'os');
    expect(anchored.map(e => e.key)).toEqual(['a']);
    expect(loose.map(e => e.key)).toEqual(['c']);
  });

  it('leaves a card in NEITHER list on a board that opted out', () => {
    // ⚠️ The two lists are disjoint but no longer exhaustive: 'c' is homeless
    // and « compta » does not show homeless cards, so nothing downstream may
    // read the two lengths as a count of pinned cards.
    const { anchored, unrouted: loose } = stackFor(all, desktops, 'compta');
    expect(anchored).toEqual([]);
    expect(loose).toEqual([]);
  });

  it('asks the same question as unrouted does, for the same desktop', () => {
    // One answer per board: a second surface computing this itself is how the
    // plane and a badge end up disagreeing about the same desktop.
    for (const id of ['os', 'cafe', 'free', 'compta', 'ghost', null]) {
      expect(stackFor(all, desktops, id).unrouted).toEqual(unrouted(all, desktops, id));
    }
  });
});

describe('bindableProject', () => {
  const card = entry('a', 'C:/dev/os', '2026-09-11T10:00:00.000Z');

  it('offers the NORMALISED key, not the raw path the card carried', () => {
    // What gets stored has to be what routing compares against later, or the
    // very next card of the same project misses its own desktop.
    expect(bindableProject(card, [{ id: 'free', name: 'scratch' }], 'free')).toBe('c:/dev/os');
  });

  it('refuses a board that already answers for a project', () => {
    // « un dashboard un projet » — changing allegiance would make every card
    // already routed here wrong at once.
    expect(bindableProject(card, [{ id: 'os', name: 'dev OS', project: 'c:/dev/other' }], 'os')).toBeNull();
  });

  it('refuses a project another board already answers for', () => {
    const two = [{ id: 'free', name: 'scratch' }, { id: 'os', name: 'dev OS', project: 'c:/dev/os' }];
    expect(bindableProject(card, two, 'free')).toBeNull();
  });

  it('refuses a card with no project at all', () => {
    expect(bindableProject(entry('c', null), [{ id: 'free', name: 'scratch' }], 'free')).toBeNull();
  });

  it('refuses when there is no board to speak of', () => {
    expect(bindableProject(card, undefined, 'free')).toBeNull();
    expect(bindableProject(card, [{ id: 'free', name: 'scratch' }], null)).toBeNull();
    expect(bindableProject(card, [{ id: 'free', name: 'scratch' }], 'ghost')).toBeNull();
  });
});

/**
 * What a FLOATING card says about where it came from. The two failures worth
 * pinning are the fabricated ones: a card with no project inventing a home,
 * and an unclaimed project being reported as if some desktop owned it.
 */
describe('belongingOf', () => {
  it('names the desktop that answers for the project', () => {
    expect(belongingOf(entry('a', 'C:/dev/os'), desktops))
      .toEqual({ desktop: 'dev OS', project: 'os' });
  });

  it('reports the PROJECT, with no desktop, when nobody answers for it', () => {
    // 🎭 Not null and not a desktop: this is the state that can still be
    // anchored, and it is the one worth seeing.
    expect(belongingOf(entry('b', 'C:/dev/unclaimed'), desktops))
      .toEqual({ desktop: null, project: 'unclaimed' });
  });

  it('says nothing at all about a card that carries no project', () => {
    expect(belongingOf(entry('c', null), desktops)).toBeNull();
    expect(belongingOf(entry('d', '   '), desktops)).toBeNull();
  });

  it('answers for the project, not the worktree it happened to run in', () => {
    expect(belongingOf(entry('e', 'C:/dev/os/.claude/worktrees/wt-thing'), desktops))
      .toEqual({ desktop: 'dev OS', project: 'os' });
  });

  it('treats a desktop with a blank name as no name rather than an empty chip', () => {
    const unnamed: RoutableDesktop[] = [{ id: 'os', name: '   ', project: 'c:/dev/os' }];
    expect(belongingOf(entry('f', 'C:/dev/os'), unnamed))
      .toEqual({ desktop: null, project: 'os' });
  });

  it('does not need a desktop list to answer', () => {
    expect(belongingOf(entry('g', 'C:/dev/os'), undefined))
      .toEqual({ desktop: null, project: 'os' });
  });
});
