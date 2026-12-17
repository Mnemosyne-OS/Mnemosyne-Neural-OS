// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbRecipes — the orb remembers the gestures that worked (doc 149 §19).
 *
 * A sentence the planner turned into steps that all ran is kept, so the same
 * sentence is replayed WITHOUT a model call: the planner costs 4-6 s on the
 * cloud (measured 2026-10-13, gemini-3.5-flash, 857 tokens in), the steps a
 * few hundred ms. Tony's own words repeat (« ouvre Atlas et fais tourner le
 * cœur »): the second time is instant and free. It is the « skill that grows
 * by use », kept on this machine only.
 *
 * 🚨 A recipe is a cache, never a truth: its steps are checked again against
 *    the apps' declarations at every replay (an action an update removed, or
 *    one that became a spend, drops the recipe), and a replay refused by the
 *    app drops it too.
 * ⚖️ The key is the sentence's words, folded (case, accents, punctuation), and
 *    the apps it named: « Ouvre Atlas, et fais tourner le cœur ! » is the same
 *    gesture; another word is another sentence.
 *
 * @module shared/orb/orbRecipes
 */
import type { DriveStep } from './orbDrive';
import { words } from './orbText';

export interface OrbRecipe {
  steps: DriveStep[];
  say: string;
  uses: number;
  lastAt: string;
}

export type RecipeBook = Record<string, OrbRecipe>;

/** At most this many recipes; past it the least recently used goes. */
export const RECIPE_CAP = 200;

/**
 * The key of a gesture: its words, folded, the apps it was matched to, and
 * the signature of what the planner read about them (appsSignature).
 *
 * A currency sign is a word of the key (doc 177 §11): folding drops signs, so
 * « 80 € » and « 80 $ » shared one recipe and the second replayed the first
 * plan's currency without a planner call.
 */
const CURRENCY_SIGNS: ReadonlyArray<[RegExp, string]> = [[/€/g, ' euro '], [/\$/g, ' dollar '], [/£/g, ' pound ']];
export function recipeKey(text: string, apps: readonly string[], signature?: string): string {
  const said = CURRENCY_SIGNS.reduce((s, [sign, word]) => s.replace(sign, word), text);
  const key = `${words(said).join(' ')}|${[...apps].sort().join(',')}`;
  return signature ? `${key}|${signature}` : key;
}

/**
 * A short hash of the apps' guides and action declarations. A recipe is the
 * plan the planner wrote from THESE words; when an app changes how it says it
 * is driven, the same sentence is planned again instead of replaying the old
 * plan (field 2026-10-13: Atlas's guide began to ask for a rotation every
 * time, and « ouvre Atlas et affiche le cœur » would have kept replaying the
 * focus alone). FNV-1a, no import: the renderer bundles this module's caller.
 */
export function appsSignature(apps: ReadonlyArray<{ cartridgeId: string; guide?: string; actions?: unknown }>): string {
  const text = JSON.stringify([...apps]
    .sort((a, b) => (a.cartridgeId < b.cartridgeId ? -1 : a.cartridgeId > b.cartridgeId ? 1 : 0))
    .map((a) => [a.cartridgeId, a.guide ?? '', a.actions ?? []]));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Reads a book from its JSON; anything unreadable is an empty book (a cache rebuilds). */
export function parseRecipeBook(raw: string | null): RecipeBook {
  if (!raw) return {};
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    console.warn('[ORB-RECIPES] unreadable book, starting empty:', err instanceof Error ? err.message : String(err));
    return {};
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const book: RecipeBook = {};
  for (const [key, v] of Object.entries(obj as Record<string, unknown>)) {
    const r = (v && typeof v === 'object' ? v : {}) as Partial<OrbRecipe>;
    if (!Array.isArray(r.steps) || !r.steps.length) continue;
    const steps = r.steps.filter((s): s is DriveStep => !!s && typeof s.cartridgeId === 'string' && typeof s.action === 'string')
      .map((s) => ({ cartridgeId: s.cartridgeId, action: s.action, args: s.args && typeof s.args === 'object' && !Array.isArray(s.args) ? s.args : {} }));
    if (steps.length !== r.steps.length) continue;
    book[key] = { steps, say: typeof r.say === 'string' ? r.say : '', uses: typeof r.uses === 'number' && r.uses > 0 ? r.uses : 1, lastAt: typeof r.lastAt === 'string' ? r.lastAt : new Date(0).toISOString() };
  }
  return book;
}

/** The book with this gesture added (or its use counted), trimmed to the cap. */
export function rememberRecipe(book: RecipeBook, key: string, steps: DriveStep[], say: string, at: string): RecipeBook {
  const prev = book[key];
  const next: RecipeBook = { ...book, [key]: { steps, say, uses: (prev?.uses ?? 0) + 1, lastAt: at } };
  const keys = Object.keys(next);
  if (keys.length <= RECIPE_CAP) return next;
  keys.sort((a, b) => next[a]!.lastAt.localeCompare(next[b]!.lastAt));
  for (const k of keys.slice(0, keys.length - RECIPE_CAP)) delete next[k];
  return next;
}

/** The book without this gesture. */
export function forgetRecipe(book: RecipeBook, key: string): RecipeBook {
  if (!(key in book)) return book;
  const next = { ...book };
  delete next[key];
  return next;
}
