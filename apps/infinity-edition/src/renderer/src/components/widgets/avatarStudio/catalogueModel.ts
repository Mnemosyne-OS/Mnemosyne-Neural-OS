// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * catalogueModel — what the Avatar Studio's catalogue lists (doc 181 §11.1):
 * the person's avatars first, then the models a new avatar starts from (the
 * faces shipped free: the people, then the animals). Pure, so the order, the
 * counts and the search are tested without a screen.
 *
 * A model is not an avatar: picking one makes an avatar that wears its face.
 * A category that holds nothing gets no tile.
 *
 * @module widgets/avatarStudio/catalogueModel
 */
import { ANIMAL_SHAPES, PORTRAIT_SHAPES, type PortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { ROBOT_IDS, type RobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { assignDesktop, avatarForDesktop, type Avatar, type AvatarBook } from '../../../theme/useAvatars';

export type CatalogueCategory = 'all' | 'mine' | 'people' | 'animals' | 'robots';
/** The filter tiles, in the order they are shown. */
export const CATALOGUE_CATEGORIES: readonly CatalogueCategory[] = ['all', 'mine', 'people', 'animals', 'robots'];

export type CatalogueEntry =
  | { kind: 'avatar'; key: string; id: string; face: string; photoColors: boolean; category: 'mine' }
  | { kind: 'model'; key: string; face: PortraitShape | RobotId; category: 'people' | 'animals' | 'robots' };

/** The book's avatars, then the people, the animals, the robots: a person finds their own first. */
export function catalogueEntries(book: AvatarBook): CatalogueEntry[] {
  const avatars: CatalogueEntry[] = book.avatars.map(a => ({
    kind: 'avatar', key: `avatar:${a.id}`, id: a.id, face: a.face.face, photoColors: a.face.colors === 'photo', category: 'mine',
  }));
  const people: CatalogueEntry[] = [];
  const animals: CatalogueEntry[] = [];
  for (const face of PORTRAIT_SHAPES) {
    const animal = ANIMAL_SHAPES.includes(face);
    (animal ? animals : people).push({ kind: 'model', key: `model:${face}`, face, category: animal ? 'animals' : 'people' });
  }
  const robots: CatalogueEntry[] = ROBOT_IDS.map(face => ({ kind: 'model', key: `model:${face}`, face, category: 'robots' }));
  return [...avatars, ...people, ...animals, ...robots];
}

/** Lower case, accents off: « eloise » finds « Éloïse ». */
export function foldForSearch(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

const inCategory = (e: CatalogueEntry, c: CatalogueCategory) => c === 'all' || e.category === c;

/** The entries a category and a search show, in catalogue order. The search reads the name on the card. */
export function filterCatalogue(
  entries: readonly CatalogueEntry[], category: CatalogueCategory, query: string, nameOf: (e: CatalogueEntry) => string,
): CatalogueEntry[] {
  const q = foldForSearch(query);
  return entries.filter(e => inCategory(e, category) && (!q || foldForSearch(nameOf(e)).includes(q)));
}

/** How many entries each category holds with the search applied: the number on each filter tile. */
export function categoryCounts(
  entries: readonly CatalogueEntry[], query: string, nameOf: (e: CatalogueEntry) => string,
): Record<CatalogueCategory, number> {
  const found = filterCatalogue(entries, 'all', query, nameOf);
  const counts = { all: found.length, mine: 0, people: 0, animals: 0, robots: 0 };
  for (const e of found) counts[e.category] += 1;
  return counts;
}

/**
 * The categories that get a tile: « all » always, another when it holds something before any
 * search. A tile that vanished while the person types would move the others under the pointer.
 */
export function shownCategories(entries: readonly CatalogueEntry[]): CatalogueCategory[] {
  return CATALOGUE_CATEGORIES.filter(c => c === 'all' || entries.some(e => e.category === c));
}

/**
 * Whether a desktop wears this avatar (doc 181 §13.2): `own` when it was given
 * to it (a click takes it back), `default` when it wears it as the default
 * avatar with no avatar of its own (nothing to take back), `other` otherwise (a
 * click gives it). Read from who actually wears it, so the default avatar shows
 * on every desktop that has none.
 */
export function deskWear(book: AvatarBook, desktopId: string, avatarId: string): 'own' | 'default' | 'other' {
  if (avatarForDesktop(book, desktopId).id !== avatarId) return 'other';
  return book.byDesktop[desktopId] === avatarId ? 'own' : 'default';
}

/**
 * The avatars a desktop can be given from Settings › Profile (doc 181 §13.8):
 * the principal one first, then the favorites, then the others. Once the book
 * has a favorite, the others wait behind « all » (`hidden` counts them),
 * except the one the desktop wears now, so the chosen one is always on screen.
 */
export function deskChoices(book: AvatarBook, desktopId: string, showAll: boolean): { choices: Avatar[]; hidden: number } {
  const wornId = avatarForDesktop(book, desktopId).id;
  const principal = book.avatars.filter(a => a.id === book.defaultId);
  const others = book.avatars.filter(a => a.id !== book.defaultId);
  const favorites = others.filter(a => a.favorite);
  const rest = others.filter(a => !a.favorite);
  const shownRest = showAll || favorites.length === 0 ? rest : rest.filter(a => a.id === wornId);
  return { choices: [...principal, ...favorites, ...shownRest], hidden: rest.length - shownRest.length };
}

/** A desktop given this avatar; the principal one means following the default, so a new default reaches it too. */
export function giveDesktop(book: AvatarBook, desktopId: string, avatarId: string): AvatarBook {
  return assignDesktop(book, desktopId, avatarId === book.defaultId ? null : avatarId);
}
