// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitDesktopRequest.test.ts — a session NAMES the board its cards go to.
 *
 * Doc 110 §14 routes a card by the project its working tree belongs to, and a
 * board learns that project from the first card a human drops on it. This is
 * the other half, asked for on 2026-09-21: « c'est au départ de la
 * conversation qu'il faut indiquer sur quel dashboard envoyer les cartes ».
 *
 * The two must not become one fact. A request places THIS session's cards; a
 * binding decides where every future session of a repository goes.
 */
import { describe, it, expect } from 'vitest';
import { desktopByName, type RoutableDesktop } from '../desktops/desktopProject';
import { homeDesktopIdOf, anchoredHere, unrouted } from './cockpitStack';
import type { PinnedCard } from './cockpitStore';

const desktops: RoutableDesktop[] = [
  { id: 'os', name: 'dev OS', project: 'c:/dev/os' },
  { id: 'seo', name: 'SEO' },
  { id: 'blank', name: '   ' },
  { id: 'spare', name: '' },
];

const twins: RoutableDesktop[] = [
  { id: 'a', name: 'Perso' },
  { id: 'b', name: 'perso' },
];

const entry = (key: string, tree: string | null, desktopId?: string): PinnedCard =>
  ({
    key,
    sourceId: `agent:${key}`,
    card: { id: key, tree },
    pin: desktopId ? { desktopId } : {},
    publishedAt: 0,
  } as unknown as PinnedCard);

describe('desktopByName', () => {
  it('finds the board a human named, whatever case they typed it in', () => {
    const hit = desktopByName(desktops, '  dEv Os ');
    expect(hit.ok && hit.desktop.id).toBe('os');
  });

  it('refuses a name no board carries, and says which names exist', () => {
    const miss = desktopByName(desktops, 'Dev');
    expect(miss.ok).toBe(false);
    // 🚨 Never a prefix match: « Dev » must not pick « dev OS ». A wrong match
    // is what nobody can explain afterwards.
    expect(!miss.ok && miss.reason).toBe('UNKNOWN');
    expect(!miss.ok && miss.names).toEqual(['dev OS', 'SEO']);
  });

  it('refuses two boards of one name instead of tossing a coin', () => {
    const both = desktopByName(twins, 'PERSO');
    expect(!both.ok && both.reason).toBe('AMBIGUOUS');
  });

  it('never picks an unnamed board, and an empty request matches nothing', () => {
    // Four of the nine boards measured on 2026-09-21 had no name at all.
    expect(desktopByName(desktops, '   ').ok).toBe(false);
    expect(desktopByName(desktops, undefined).ok).toBe(false);
    // An empty name must not match the boards whose name is also empty.
    expect(desktopByName(desktops, '').ok).toBe(false);
  });
});

describe('homeDesktopIdOf', () => {
  it('sends the card where the session asked, over what its project is bound to', () => {
    expect(homeDesktopIdOf(entry('a', 'C:/dev/os', 'seo'), desktops)).toBe('seo');
  });

  it('falls back to the project binding when nobody asked', () => {
    expect(homeDesktopIdOf(entry('a', 'C:/dev/os'), desktops)).toBe('os');
  });

  it('falls back to the binding when the board asked for is gone', () => {
    // A board can be deleted while a session runs. A card that vanishes for
    // that reason is a card nobody can explain.
    expect(homeDesktopIdOf(entry('a', 'C:/dev/os', 'deleted'), desktops)).toBe('os');
  });

  it('places a card that has no project at all when a board was named', () => {
    // Doc 93 counted 91 sessions of 288 carrying neither project nor branch.
    expect(homeDesktopIdOf(entry('a', null, 'seo'), desktops)).toBe('seo');
    expect(homeDesktopIdOf(entry('b', null), desktops)).toBe(null);
  });
});

describe('the column and the homeless pile agree', () => {
  it('draws a requested card on its board and nowhere else', () => {
    const all = [entry('asked', 'C:/dev/os', 'seo'), entry('bound', 'C:/dev/os')];
    expect(anchoredHere(all, desktops, 'seo').map(e => e.key)).toEqual(['asked']);
    expect(anchoredHere(all, desktops, 'os').map(e => e.key)).toEqual(['bound']);
  });

  it('keeps a requested card out of the pile of cards nobody claims', () => {
    // 🚨 The two lists must stay disjoint. A card drawn in its column AND in
    // another board's homeless pile is one session showing up twice.
    const all = [entry('asked', null, 'seo')];
    expect(unrouted(all, desktops, 'blank')).toEqual([]);
    expect(anchoredHere(all, desktops, 'seo').map(e => e.key)).toEqual(['asked']);
  });
});
