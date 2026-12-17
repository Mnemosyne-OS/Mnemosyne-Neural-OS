// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * catalogueModel.test.ts — the catalogue of the Avatar Studio (doc 181 §11.1):
 * own avatars first, then the people, then the animals; a search that ignores
 * case and accents; counts that follow the search; no tile for an empty category.
 */
import { describe, it, expect } from 'vitest';
import { catalogueEntries, categoryCounts, deskChoices, deskWear, filterCatalogue, foldForSearch, giveDesktop, shownCategories, type CatalogueEntry } from './catalogueModel';
import type { Avatar, AvatarBook } from '../../../theme/useAvatars';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';

const avatar = (id: string, name: string, face: string): Avatar => ({ id, name, face: { ...DEFAULT_AI_FACE, face: face as Avatar['face']['face'] }, voice: null, lang: null });
const book = (...avatars: Avatar[]): AvatarBook => ({ avatars, defaultId: avatars[0]!.id, byDesktop: {} });
const NAMES: Record<string, string> = { woman: 'Femme', man: 'Homme', claire: 'Claire', amara: 'Amara', kofi: 'Kofi', mei: 'Mei', kenji: 'Kenji', kitten: 'Chaton', shepherd: 'Berger allemand', labrador: 'Labrador', bear: 'Ours', leo: 'Lion', 'robot-rouage': 'Rouage', 'robot-boulon': 'Boulon', 'robot-pixel': 'Pixel', 'robot-vapeur': 'Vapeur' };
const nameOf = (b: AvatarBook) => (e: CatalogueEntry) => (e.kind === 'avatar' ? b.avatars.find(a => a.id === e.id)!.name : NAMES[e.face]!);

describe('catalogueEntries', () => {
  it('lists the avatars first, then the people, the animals, the robots', () => {
    const b = book(avatar('a1', 'Irina', 'mei'), avatar('a2', 'Éloïse', 'kitten'));
    const entries = catalogueEntries(b);
    expect(entries.slice(0, 2).map(e => e.key)).toEqual(['avatar:a1', 'avatar:a2']);
    const cats = entries.map(e => e.category);
    // Every person before every animal, and every own avatar before both.
    expect(cats.lastIndexOf('mine')).toBeLessThan(cats.indexOf('people'));
    expect(cats.lastIndexOf('people')).toBeLessThan(cats.indexOf('animals'));
    // The robots, a category of their own (doc 181 §12), come last.
    expect(cats.lastIndexOf('animals')).toBeLessThan(cats.indexOf('robots'));
    expect(entries.filter(e => e.category === 'robots').map(e => e.face)).toEqual(['robot-rouage', 'robot-boulon', 'robot-pixel', 'robot-vapeur']);
    // An avatar that wears an animal's face is still one's own, never filed as an animal.
    expect(entries[1]).toMatchObject({ kind: 'avatar', category: 'mine', face: 'kitten' });
    expect(entries.filter(e => e.category === 'animals').map(e => e.face)).toEqual(['kitten', 'shepherd', 'labrador', 'bear', 'leo']);
  });
});

describe('filterCatalogue', () => {
  const b = book(avatar('a1', 'Irina', 'mei'), avatar('a2', 'Éloïse', 'kitten'));
  const entries = catalogueEntries(b);

  it('a category shows its own entries, « all » shows everything', () => {
    expect(filterCatalogue(entries, 'all', '', nameOf(b))).toHaveLength(entries.length);
    expect(filterCatalogue(entries, 'animals', '', nameOf(b)).every(e => e.category === 'animals')).toBe(true);
    expect(filterCatalogue(entries, 'mine', '', nameOf(b)).map(e => e.key)).toEqual(['avatar:a1', 'avatar:a2']);
  });

  it('the search ignores case and accents, and reads the name on the card', () => {
    expect(filterCatalogue(entries, 'all', 'ELOISE', nameOf(b)).map(e => e.key)).toEqual(['avatar:a2']);
    expect(filterCatalogue(entries, 'all', ' berger ', nameOf(b)).map(e => e.key)).toEqual(['model:shepherd']);
    expect(filterCatalogue(entries, 'people', 'chaton', nameOf(b))).toEqual([]);
  });
});

describe('categoryCounts and shownCategories', () => {
  it('the counts follow the search', () => {
    const b = book(avatar('a1', 'Irina', 'mei'));
    const entries = catalogueEntries(b);
    expect(categoryCounts(entries, '', nameOf(b))).toEqual({ all: 17, mine: 1, people: 7, animals: 5, robots: 4 });
    expect(categoryCounts(entries, 'li', nameOf(b))).toEqual({ all: 1, mine: 0, people: 0, animals: 1, robots: 0 });
  });

  it('a category with nothing in it gets no tile, whatever is typed', () => {
    const b = book(avatar('a1', 'Irina', 'mei'));
    const entries = catalogueEntries(b);
    expect(shownCategories(entries)).toEqual(['all', 'mine', 'people', 'animals', 'robots']);
    expect(shownCategories(entries.filter(e => e.category !== 'animals'))).toEqual(['all', 'mine', 'people', 'robots']);
  });

  it('foldForSearch drops accents and case', () => {
    expect(foldForSearch('  Éloïse ')).toBe('eloise');
  });
});

describe('deskWear', () => {
  // Irina is the default; Bea was given the « work » desktop.
  const b: AvatarBook = { ...book(avatar('irina', 'Irina', 'woman'), avatar('bea', 'Bea', 'mei')), byDesktop: { work: 'bea' } };

  it('a desktop given to the avatar is its own: a click takes it back', () => {
    expect(deskWear(b, 'work', 'bea')).toBe('own');
  });

  it('a desktop with no avatar of its own wears the default: ticked for it, nothing to take back', () => {
    expect(deskWear(b, 'main', 'irina')).toBe('default');
    expect(deskWear(b, 'main', 'bea')).toBe('other');
  });

  it('a desktop another avatar wears is another’s, the default included', () => {
    expect(deskWear(b, 'work', 'irina')).toBe('other');
  });

  it('a desktop given to an avatar since removed wears the default', () => {
    const gone: AvatarBook = { ...b, byDesktop: { work: 'ghost' } };
    expect(deskWear(gone, 'work', 'irina')).toBe('default');
  });
});

describe('deskChoices and giveDesktop (doc 181 §13.8)', () => {
  // Irina is the default; Bea and Cleo are starred; Dan and Eve are not; Eve was given « work ».
  const b: AvatarBook = {
    ...book(avatar('irina', 'Irina', 'woman'), avatar('dan', 'Dan', 'man'), { ...avatar('bea', 'Bea', 'mei'), favorite: true }, avatar('eve', 'Eve', 'kofi'), { ...avatar('cleo', 'Cleo', 'claire'), favorite: true }),
    byDesktop: { work: 'eve' },
  };
  const ids = (r: { choices: Avatar[] }) => r.choices.map(a => a.id);

  it('the principal first, then the favorites; the others wait behind « all », counted', () => {
    expect(deskChoices(b, 'main', false)).toMatchObject({ hidden: 2 });
    expect(ids(deskChoices(b, 'main', false))).toEqual(['irina', 'bea', 'cleo']);
  });

  it('the avatar a desktop wears is always offered, even when it is no favorite', () => {
    expect(ids(deskChoices(b, 'work', false))).toEqual(['irina', 'bea', 'cleo', 'eve']);
    expect(deskChoices(b, 'work', false).hidden).toBe(1);
  });

  it('« all » shows the others after the favorites, nothing hidden', () => {
    expect(deskChoices(b, 'main', true)).toMatchObject({ hidden: 0 });
    expect(ids(deskChoices(b, 'main', true))).toEqual(['irina', 'bea', 'cleo', 'dan', 'eve']);
  });

  it('with no favorite in the book, every avatar at once', () => {
    const plain = book(avatar('irina', 'Irina', 'woman'), avatar('dan', 'Dan', 'man'));
    expect(deskChoices(plain, 'main', false)).toMatchObject({ hidden: 0 });
    expect(ids(deskChoices(plain, 'main', false))).toEqual(['irina', 'dan']);
  });

  it('giving the principal means following the default; another avatar is the desktop’s own', () => {
    expect(giveDesktop(b, 'work', 'irina').byDesktop).toEqual({});
    expect(giveDesktop(b, 'main', 'dan').byDesktop).toEqual({ work: 'eve', main: 'dan' });
  });
});
