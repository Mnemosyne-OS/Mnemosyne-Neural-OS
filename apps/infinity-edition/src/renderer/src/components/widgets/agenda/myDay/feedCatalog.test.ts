// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The known feeds of « + Module » (doc 282 §18): written so main keeps them as
 * they are, and picked against what the store already holds and the room left.
 * Their round trip through main's OPML import is in main/feeds/feedStore.test.ts.
 */
import { describe, it, expect } from 'vitest';
import en from '../../../../i18n/locales/en.json';
import { CATALOG_CATEGORIES, FEED_CATALOG, catalogOpml, presentUrls, toAdd } from './feedCatalog';
import { moveModule } from './myDayModel';

describe('the known feeds', () => {
  it('https only, each written as URL() writes it, no address or name twice', () => {
    for (const f of FEED_CATALOG) {
      expect(f.url.startsWith('https://'), f.url).toBe(true);
      expect(new URL(f.url).toString(), f.label).toBe(f.url);
      // Main's OPML reader decodes `&amp;` only.
      expect(/["<]/.test(f.url + f.label), f.label).toBe(false);
    }
    expect(new Set(FEED_CATALOG.map((f) => f.url)).size).toBe(FEED_CATALOG.length);
    expect(new Set(FEED_CATALOG.map((f) => f.label)).size).toBe(FEED_CATALOG.length);
  });

  it('every category has feeds and a name', () => {
    const cats = (en.myDay as unknown as { catalog: { cat: Record<string, string> } }).catalog.cat;
    for (const c of CATALOG_CATEGORIES) {
      expect(FEED_CATALOG.some((f) => f.category === c), c).toBe(true);
      expect(cats[c], c).toBeTruthy();
    }
  });

  it('adds the ticked ones not already there, and no more than the room left', () => {
    const [a, b, c] = FEED_CATALOG;
    const ticked = new Set([a!.url, b!.url, c!.url]);
    const present = presentUrls([{ url: a!.url }]);
    expect(toAdd(ticked, present, 10)).toEqual({ add: [b, c], over: [] });
    expect(toAdd(ticked, present, 1)).toEqual({ add: [b], over: [c] });
    expect(toAdd(ticked, present, 0)).toEqual({ add: [], over: [b, c] });
  });

  it('the OPML text escapes an ampersand in an address', () => {
    const lib = FEED_CATALOG.find((f) => f.url.includes('?'))!;
    expect(catalogOpml([{ ...lib, url: 'https://e.org/rss?a=1&b=2' }])).toContain('xmlUrl="https://e.org/rss?a=1&amp;b=2"');
  });
});

describe('moving a module', () => {
  const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (l: { id: string }[] | null) => l?.map((x) => x.id) ?? null;

  it('dropped on another, it takes that one\'s place, down or up', () => {
    expect(ids(moveModule(list, 'a', 'c'))).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(moveModule(list, 'd', 'b'))).toEqual(['a', 'd', 'b', 'c']);
  });

  it('nothing moves on itself or on an id the list does not hold', () => {
    expect(moveModule(list, 'b', 'b')).toBeNull();
    expect(moveModule(list, 'x', 'b')).toBeNull();
    expect(moveModule(list, 'b', 'x')).toBeNull();
  });
});
