// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * builtinMatch — a task, a list, an appointment or a note taken by the WORDS
 * a person says (doc 149 §19), the convention of the cartridges by voice:
 * one match is taken, several are refused `AMBIGUOUS: … say which`, none
 * `NO_<THING>: …` with the names (at most twelve), so the planner's repair
 * call can pick from them.
 *
 * Pure.
 *
 * @module components/canvas/builtinApps/builtinMatch
 */
import { words } from '../../../../../shared/orb/orbText';

/** At most this many names in a refusal. */
export const NAMES_MAX = 12;

/** Words that carry nothing about which one is meant (fr/en/es). */
const FILLER = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'de', 'du', 'd', 'a', 'au', 'aux', 'ma', 'mon', 'mes', 'ta', 'ton', 'tes', 'sa', 'son', 'ses',
  'sur', 'pour', 'avec', 'chez', 'et', 'en', 'ce', 'cette', 'ces', 'notre', 'nos', 'votre', 'vos',
  'the', 'an', 'my', 'of', 'to', 'on', 'about', 'for', 'with', 'and', 'your', 'our', 'at',
  'el', 'los', 'las', 'unos', 'unas', 'mi', 'mis', 'del', 'al', 'sobre', 'con', 'y', 'tu', 'tus', 'su', 'sus',
]);

/** A word without its plural mark, so « courses » finds « Course » and « notes » « note ». */
function stem(w: string): string {
  return w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w;
}

/** The words of a name or a reference that say which one: folded, no filler, no plural. */
export function keyWords(s: string): string[] {
  return words(s).filter((w) => !FILLER.has(w)).map(stem);
}

export type Picked<T> = { ok: true; item: T } | { ok: false; error: string };

/**
 * The one item `ref` names. Its name said whole wins; else the items whose
 * name holds every word said; else the items whose whole name is inside what
 * was said (« le rendez-vous chez le dentiste » for « Dentiste »).
 *
 * @param thing - singular and plural, for the refusals (« task » / « tasks »)
 * @param code - the refusal when nothing matches (« NO_TASK »)
 */
export function pickByWords<T>(
  ref: string,
  items: readonly T[],
  nameOf: (item: T) => string,
  thing: { one: string; many: string; code: string },
): Picked<T> {
  const said = keyWords(ref);
  const names = (list: readonly T[]) => {
    const all = [...new Set(list.map(nameOf))];
    return all.length > NAMES_MAX ? `${all.slice(0, NAMES_MAX).join(', ')} (and ${all.length - NAMES_MAX} more)` : all.join(', ');
  };
  if (!said.length) return { ok: false, error: `BAD_ARG: say which ${thing.one}` };
  const wanted = said.join(' ');
  const exact = items.filter((i) => keyWords(nameOf(i)).join(' ') === wanted);
  const exactOne = exact.length === 1 ? exact[0] : undefined;
  if (exactOne !== undefined) return { ok: true, item: exactOne };
  const holds = (outer: string[], inner: string[]) => inner.length > 0 && inner.every((w) => outer.includes(w));
  let hits = exact.length > 1 ? exact : items.filter((i) => holds(keyWords(nameOf(i)), said));
  if (!hits.length) hits = items.filter((i) => holds(said, keyWords(nameOf(i))));
  const one = hits.length === 1 ? hits[0] : undefined;
  if (one !== undefined) return { ok: true, item: one };
  if (hits.length > 1) return { ok: false, error: `AMBIGUOUS: "${ref}" names several ${thing.many}: ${names(hits)}; say which` };
  return { ok: false, error: `${thing.code}: no ${thing.one} matches "${ref}"; ${thing.many}: ${items.length ? names(items) : '(none)'}` };
}

/** « a, b, c et 2 autres »: a spoken list, cut at `max` (the rest counted by `more`). */
export function spokenList(items: readonly string[], max: number, more: (n: number) => string): string {
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')}, ${more(items.length - max)}`;
}
