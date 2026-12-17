// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usageApps — which MnemoHub apps a usage ticked on « Ton usage » brings forward
 * (Tony, 29/10). Data, not components: a usage gains an app by a line here.
 *
 * Apps are named by their folder slug; the signed catalog's entries are matched
 * on their id or name with the punctuation dropped, so `mnemo-law`, `MnemoLaw`
 * and `@mnemosyne-plugins/mnemo-law` are the same app. An app the catalog does
 * not list is simply not offered (never a card for something not installable).
 *
 * @module components/onboarding/usageApps
 */

export const USAGE_APPS: Readonly<Record<string, readonly string[]>> = {
  developer: ['ariadne', 'loom', 'bmad-2', 'mnemo-vulns', 'mnemo-breach', 'mnemo-hermes'],
  business: ['mnemo-crm', 'mnemo-archipel', 'mnemo-resto', 'splitshift', 'translator', 'mnemo-law'],
  student: ['mnemo-atlas', 'mnemo-molecule', 'mnemo-reader', 'melete', 'mnemo-clio', 'mnemo-lingua', 'mnemo-science'],
  educator: ['mnemo-atlas', 'melete', 'mnemo-molecule', 'mnemo-clio', 'mnemo-lingua'],
  maker: ['vitrine-studio', 'mnemo-parts', 'mnemo-crm'],
  creative: ['vitrine-studio', 'muse', 'translator'],
  researcher: ['mnemo-reader', 'mnemo-molecule', 'mnemo-mineral', 'mnemo-science', 'mnemo-clio', 'mnemo-lingua'],
  personal: ['mnemo-ember', 'mnemo-mind', 'mnemo-health', 'mnemo-marks', 'mnemo-breach'],
};

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The app slugs the usages bring, in the order the usages were ticked, each once. */
export function appsForUsages(usages: readonly string[]): string[] {
  const out: string[] = [];
  for (const u of usages) for (const a of USAGE_APPS[u] ?? []) if (!out.includes(a)) out.push(a);
  return out;
}

/** True when a catalog entry is the app `slug`. */
export function isCatalogApp(entry: { id: string; name?: string }, slug: string): boolean {
  const want = flat(slug);
  const id = flat(entry.id);
  return id === want || id.endsWith(want) || (!!entry.name && flat(entry.name) === want);
}
