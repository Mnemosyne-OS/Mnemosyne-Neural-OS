// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * takenName — whether a name already belongs to another sub-spine or topic.
 *
 * 2026-11-14 (review of SPINE-1, F3): a rename changes the label only, and the
 * id keeps the first name, folded. So renaming « Jardin » to « Potager » while
 * a POTAGER existed gave two « Potager » in every picker, and the notes split
 * between the two ids. And `spine:topics:create` folds a typed name the same
 * way: it hands back the topic that owns the folded id, renamed or not.
 *
 * Names are compared folded as `spine:topics:create` folds them (`topicIdOf`,
 * the mirror of the core's `normalizeProposedId`). A name that folds to no
 * usable id (« X », a name in Chinese) is compared without accents nor case.
 *
 * @module settings/pages/spine/takenName
 */
import { topicIdOf } from './topicStudioModel';

/** A sub-spine or topic as these checks read it: its id, the name shown, and every name it answers to. */
export interface NamedTaxon {
  id: string;
  /** The name a sentence shows for it. */
  label: string;
  /** Every name it goes by: its stored label, and the name the locales give a built-in. */
  names: readonly string[];
}

function fold(name: string): string {
  return topicIdOf(name) || name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleUpperCase().replace(/\s+/g, ' ').trim();
}

/** Whether two names fold to the same one (« jardin » and « Jardin », « Été » and « ete »). */
export function sameName(a: string, b: string): boolean {
  const fa = fold(a);
  return fa !== '' && fa === fold(b);
}

/**
 * The other taxon that already holds `name`, by its id or by one of its names;
 * null when none does. The taxon `selfId` is never a match: a rename that only
 * changes the case, or goes back to the first name, is its own.
 */
export function takenBy<T extends NamedTaxon>(name: string, selfId: string, others: readonly T[]): T | null {
  const key = fold(name);
  if (!key) return null;
  const self = selfId.toUpperCase();
  for (const other of others) {
    const id = other.id.toUpperCase();
    if (id === self) continue;
    if (id === key || other.names.some(n => fold(n) === key)) return other;
  }
  return null;
}
