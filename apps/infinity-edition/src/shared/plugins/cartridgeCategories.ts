// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeCategories.ts — the store categories, declared ONCE.
 *
 * ⚠️ NO IMPORTS. The renderer bundles this file (MnemoHub reads it through
 * `mnemohub/appCatalog`), so it must stay a leaf, like `versionOrder.ts`.
 *
 * Before this file the category names were spelled in seven places, and each copy
 * was a place a fifth category could be forgotten. The gate's submission form
 * (`apps/license-gate/lib/submissions.ts`) cannot import the app, so it keeps
 * a MIRROR — held equal to this list by `cartridgeCategories.test.ts`.
 *
 * `Memory` is the category of a cartridge that turns public data into memory
 * (doc 135): it is listed in the Hub's Memory Packs tab, and in Apps only
 * under the subject its `categories` names (doc 39 §10).
 *
 * @module shared/plugins/cartridgeCategories
 */

/**
 * Every category the store knows, in the order the filters show them.
 *
 * Grown from four to thirteen on 2026-12-03, fourteen with Legal the next day (thirteen on the Apps tab, Memory has its own): with ~50 cartridges, « Productivity »
 * held a CRM, a restaurant, a budget and a 3D lab, and the filter told nobody
 * anything. Ids stay ONE word: the label key is `hub.cat.<id lower-cased>`.
 */
export const STORE_CATEGORIES = [
  'Productivity', 'Business', 'Legal', 'Research', 'Science', 'Learning', 'Creative',
  'Design', 'Media', 'Development', 'Security', 'Health', 'System', 'Memory',
] as const;

/**
 * The five categories every client knows, 2.4.0 included. A catalog entry's
 * `category` stays one of these: an older client reads any other value as
 * System. The finer classification travels in `categories` (see
 * `toStoreCategories`), which an older client ignores.
 */
export const LEGACY_CATEGORIES = ['Research', 'Productivity', 'System', 'Creative', 'Memory'] as const;

export type StoreCategory = typeof STORE_CATEGORIES[number];

/** The category of a Memory Pack cartridge (doc 135). */
export const MEMORY_CATEGORY: StoreCategory = 'Memory';

/** What a missing or unknown category is read as. A category this client does
 *  not know RECLASSIFIES the app, it never hides it: an older client meeting a
 *  newer category must still list the app somewhere. */
export const FALLBACK_CATEGORY: StoreCategory = 'System';

/** The categories the Apps tab filters on (Memory has its own tab). */
export const APP_TAB_CATEGORIES: readonly StoreCategory[] = STORE_CATEGORIES.filter(c => c !== MEMORY_CATEGORY);

/**
 * Spellings manifests already use for a store category. `Creation` and
 * `Creativity` were written by hand in four manifests and silently landed in
 * System; read them as Creative instead.
 */
const CATEGORY_ALIASES: Readonly<Record<string, StoreCategory>> = {
  Creation: 'Creative',
  Creativity: 'Creative',
  // Shown as « Éducation »: the id stayed Learning once the gate accepted it.
  Education: 'Learning',
  Law: 'Legal',
};

/** A known category or alias, else null (never the fallback). */
function knownCategory(raw: unknown): StoreCategory | null {
  if (isStoreCategory(raw)) return raw;
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, raw)) {
    return CATEGORY_ALIASES[raw] ?? null;
  }
  return null;
}

/** True when `raw` is one of the store categories, spelled exactly. */
export function isStoreCategory(raw: unknown): raw is StoreCategory {
  return typeof raw === 'string' && (STORE_CATEGORIES as readonly string[]).includes(raw);
}

/** `raw` when it is a known category (or an alias of one), else the fallback — never nothing. */
export function toStoreCategory(raw: unknown): StoreCategory {
  return knownCategory(raw) ?? FALLBACK_CATEGORY;
}

/**
 * Every category an app belongs to, the one it is SHOWN under first.
 *
 * `extra` is the manifest's or catalog entry's `categories`: when it names at
 * least one known category, it leads (an app filed `Productivity` for older
 * clients and `['Business', 'Productivity']` here is shown as Business). The
 * primary always stays a member, so nothing a 2.4.0 client finds under a
 * filter disappears from it here. Unknown names are dropped, never turned
 * into System. Memory stays the primary's alone: a pack is a pack because of
 * its `category`, never because a list mentions it.
 */
export function toStoreCategories(primary: unknown, extra?: unknown): StoreCategory[] {
  const out: StoreCategory[] = [];
  const add = (c: StoreCategory | null) => { if (c && !out.includes(c)) out.push(c); };
  if (Array.isArray(extra)) {
    for (const raw of extra) {
      const c = knownCategory(raw);
      if (c !== MEMORY_CATEGORY) add(c);
    }
  }
  const main = toStoreCategory(primary);
  // A pack keeps Memory first: that is what files it in the Memory Packs tab.
  if (main === MEMORY_CATEGORY) out.unshift(main);
  else add(main);
  return out;
}

/** The released category each newer one is filed under for a client that
 *  knows only the five legacy names. */
const LEGACY_OF: Readonly<Record<StoreCategory, typeof LEGACY_CATEGORIES[number]>> = {
  Productivity: 'Productivity', Business: 'Productivity', Legal: 'Productivity', Health: 'Productivity',
  Research: 'Research', Science: 'Research', Learning: 'Research',
  Creative: 'Creative', Design: 'Creative', Media: 'Creative',
  Development: 'System', Security: 'System', System: 'System',
  Memory: 'Memory',
};

/**
 * What a signed catalog entry carries: `category` always one of the five
 * legacy names (a 2.4.0 client reads any other as System), the finer filing
 * in `categories`. A developer who picks « Legal » gets `category:
 * 'Productivity'` and `categories: ['Legal', ...]`, never a bare `Legal`.
 */
export function toCatalogEntryCategories(primary: unknown, extra?: unknown): { category: typeof LEGACY_CATEGORIES[number]; categories?: StoreCategory[] } {
  const all = toStoreCategories(primary, extra);
  const first = all[0] ?? FALLBACK_CATEGORY;
  const category = LEGACY_OF[first];
  const fine = all.filter(c => c !== MEMORY_CATEGORY);
  // Worth carrying only when it says more than `category` does.
  const saysMore = fine.length > 1 || (fine.length === 1 && fine[0] !== category);
  return saysMore ? { category, categories: fine } : { category };
}

/** True for a Memory Pack cartridge. */
export function isMemoryCategory(category: unknown): boolean {
  return category === MEMORY_CATEGORY;
}
