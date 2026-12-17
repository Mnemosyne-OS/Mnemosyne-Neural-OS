// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * externalContext.test.ts — the two outside doors, shown as one panel.
 *
 * A pasted page and a web search are separate mechanisms with separate rules, but the
 * reader asks a single question: what did this answer look at besides my memory? The
 * merge is where that promise is kept — or quietly broken, by dropping one side's
 * sources or its reason.
 */
import { describe, it, expect } from 'vitest';
import { mergePanels, URL_RE } from './externalContext';

const src = (title: string) => ({ title, url: `https://${title}.example`, snippet: '' });

describe('URL_RE', () => {
  it('finds a pasted link inside a sentence', () => {
    expect('regarde https://example.com/page ça'.match(URL_RE)?.[0]).toBe('https://example.com/page');
  });

  it('stops at the punctuation that closes a sentence, not inside the path', () => {
    expect('vois https://example.com/a/b?x=1'.match(URL_RE)?.[0]).toBe('https://example.com/a/b?x=1');
    expect('(https://example.com)'.match(URL_RE)?.[0]).toBe('https://example.com');
  });

  it('ignores a bare domain — that is not an explicit "read this page"', () => {
    expect('example.com est un site'.match(URL_RE)).toBeNull();
  });
});

describe('mergePanels', () => {
  it('is absent when nothing external happened', () => {
    expect(mergePanels(undefined, undefined)).toBeUndefined();
  });

  it('keeps sources from BOTH doors, consulted page first', () => {
    const merged = mergePanels(
      { query: 'https://a.example', results: [src('page')] },
      { query: 'topic', results: [src('web1'), src('web2')] },
    );
    expect(merged?.results.map(r => r.title)).toEqual(['page', 'web1', 'web2']);
  });

  it('joins both reasons — either alone would misrepresent the turn', () => {
    const merged = mergePanels(
      { query: 'u', results: [], decision: 'page consulted' },
      { query: 'q', results: [], decision: 'Auto: time-sensitive' },
    );
    expect(merged?.decision).toBe('page consulted · Auto: time-sensitive');
  });

  it('shows the search query when there was one, the URL otherwise', () => {
    expect(mergePanels({ query: 'https://a.example', results: [] }, { query: 'topic', results: [] })?.query).toBe('topic');
    expect(mergePanels({ query: 'https://a.example', results: [] }, undefined)?.query).toBe('https://a.example');
  });

  it('surfaces the web error first — it is the one the user acted on', () => {
    const merged = mergePanels(
      { query: 'u', results: [], error: 'fetch_url failed' },
      { query: 'q', results: [], error: 'Web search failed' },
    );
    expect(merged?.error).toBe('Web search failed');
  });

  it('leaves the decision undefined rather than empty, so the UI can hide the row', () => {
    expect(mergePanels({ query: 'u', results: [] }, { query: 'q', results: [] })?.decision).toBeUndefined();
  });

  it('carries the reformulated-from wording for the transparency line', () => {
    const merged = mergePanels(undefined, { query: 'dollar rate', originalQuery: 'cotação do dólar', results: [] });
    expect(merged?.originalQuery).toBe('cotação do dólar');
  });
});
