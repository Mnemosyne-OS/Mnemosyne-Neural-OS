// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * appPageModel — matching a site page to an app, picking the language, and
 * rendering the site's prose without ever treating it as HTML.
 */
import { describe, it, expect } from 'vitest';
import { findSitePage, pickCopy, richSegments, type SitePage } from './appPageModel';

const page = (over: Partial<SitePage> = {}): SitePage => ({
  slug: 'reader', ids: ['@mnemosyne-plugins/mnemo-reader'], shots: [],
  copy: { en: { tag: 'EN tag', body: ['EN'] }, fr: { tag: 'FR tag', body: ['FR'] } },
  ...over,
});

describe('findSitePage', () => {
  it('matches the id the site declares', () => {
    expect(findSitePage([page()], '@mnemosyne-plugins/mnemo-reader')?.slug).toBe('reader');
  });
  it('falls back to the slug against the id\'s short name', () => {
    expect(findSitePage([page({ ids: [] })], '@mnemosyne-plugins/mnemo-reader')?.slug).toBe('reader');
  });
  it('no page is null, never another app\'s page', () => {
    expect(findSitePage([page()], '@mnemosyne-plugins/mnemo-law')).toBeNull();
  });
});

describe('pickCopy', () => {
  it('the reader\'s language when the site has it', () => {
    expect(pickCopy(page().copy, 'fr')).toMatchObject({ locale: 'fr', fallback: false });
  });
  it('English, said as a fallback, for a language the site lacks', () => {
    expect(pickCopy(page().copy, 'de')).toMatchObject({ locale: 'en', fallback: true });
  });
  it('null when the page has no prose at all', () => {
    expect(pickCopy({}, 'en')).toBeNull();
  });
});

describe('richSegments', () => {
  it('turns <strong> into a bold run', () => {
    expect(richSegments('A <strong>B</strong> C')).toEqual([
      { text: 'A ', strong: false }, { text: 'B', strong: true }, { text: ' C', strong: false },
    ]);
  });
  it('drops every other tag and keeps its text, so nothing can run', () => {
    const out = richSegments('<img src=x onerror=alert(1)>hi <script>bad()</script><a href="x">link</a>');
    expect(out.map(s => s.text).join('')).toBe('hi bad()link');
    expect(out.every(s => !s.text.includes('<'))).toBe(true);
  });
  it('decodes the common entities, leaves an unknown one as written', () => {
    expect(richSegments('L&#39;Archipel &amp; co &foo;')[0]!.text).toBe("L'Archipel & co &foo;");
  });
});
