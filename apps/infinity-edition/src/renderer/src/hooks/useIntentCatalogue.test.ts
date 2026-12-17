// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useIntentCatalogue — built-ins at once, cartridges when read, one read per
 * language per session, and a refused read never cached.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useIntentCatalogue, resetIntentCatalogueCache, asLangCode } from './useIntentCatalogue';

type Mnemo = { plugins: { getInstalled: () => Promise<unknown> } };
const g = window as unknown as { mnemo?: Mnemo };

const ROW = { id: '@x/founders-console', manifest: { displayName: 'Founders Console', description: 'sales' } };

describe('useIntentCatalogue', () => {
  let saved: Mnemo | undefined;
  beforeEach(() => { saved = g.mnemo; resetIntentCatalogueCache(); });
  afterEach(() => { g.mnemo = saved; });

  it('returns the built-in shelf synchronously, then appends the installed cartridges', async () => {
    const getInstalled = vi.fn().mockResolvedValue({ success: true, plugins: [ROW] });
    g.mnemo = { plugins: { getInstalled } };
    const { result } = renderHook(() => useIntentCatalogue('fr'));
    expect(result.current.length).toBeGreaterThan(10);
    expect(result.current.some(e => e.kind === 'installed')).toBe(false);
    await waitFor(() => expect(result.current.some(e => e.appId === '@x/founders-console')).toBe(true));
    expect(result.current.find(e => e.appId === '@x/founders-console')?.label).toBe('Founders Console');
  });

  it('reads the installed list ONCE per language per session', async () => {
    const getInstalled = vi.fn().mockResolvedValue({ success: true, plugins: [ROW] });
    g.mnemo = { plugins: { getInstalled } };
    const first = renderHook(() => useIntentCatalogue('fr'));
    await waitFor(() => expect(first.result.current.some(e => e.kind === 'installed')).toBe(true));
    first.unmount();
    const second = renderHook(() => useIntentCatalogue('fr'));
    expect(second.result.current.some(e => e.kind === 'installed')).toBe(true);
    expect(getInstalled).toHaveBeenCalledTimes(1);
  });

  it('a refused read keeps the built-ins and is NOT cached: the next mount asks again', async () => {
    const getInstalled = vi.fn().mockResolvedValue({ success: false, error: 'nope' });
    g.mnemo = { plugins: { getInstalled } };
    const first = renderHook(() => useIntentCatalogue('fr'));
    await waitFor(() => expect(getInstalled).toHaveBeenCalledTimes(1));
    expect(first.result.current.some(e => e.kind === 'installed')).toBe(false);
    first.unmount();
    renderHook(() => useIntentCatalogue('fr'));
    await waitFor(() => expect(getInstalled).toHaveBeenCalledTimes(2));
  });

  it('an unknown locale reads as English, never as a crash', () => {
    expect(asLangCode('xx')).toBe('en');
    expect(asLangCode(undefined)).toBe('en');
    expect(asLangCode('fr')).toBe('fr');
  });
});

describe('useIntentCatalogue, learned words (doc 207 §14.4)', () => {
  type Learned = { id: string; word: string; term: string; lang: string; target: string; targetLabel: string; entryId: string; sentence: string; at: number };
  type MnemoL = { plugins: { getInstalled: () => Promise<unknown> }; orbNotebook: { learned: () => Promise<unknown>; onChanged: (cb: () => void) => () => void } };
  const gl = window as unknown as { mnemo?: MnemoL };
  let saved: MnemoL | undefined;
  beforeEach(() => { saved = gl.mnemo; resetIntentCatalogueCache(); });
  afterEach(() => { gl.mnemo = saved; });

  const word = (term: string, lang = 'fr'): Learned => ({ id: term, word: term, term, lang, target: 'neural', targetLabel: 'Neural Map', entryId: 'e', sentence: '', at: 1 });
  const neuralHas = (entries: readonly { id: string; keywordTerms: ReadonlySet<string> }[], term: string) =>
    entries.find(e => e.id === 'neural')?.keywordTerms.has(term) ?? false;

  it('adds the learned words of its language to their window, and follows a change of the notebook', async () => {
    let words: Learned[] = [word('noralmap'), word('noralkarte', 'de')];
    let changed: (() => void) | null = null;
    const learned = vi.fn(async () => ({ success: true, data: { words } }));
    gl.mnemo = {
      plugins: { getInstalled: vi.fn().mockResolvedValue({ success: true, plugins: [] }) },
      orbNotebook: { learned, onChanged: (cb) => { changed = cb; return () => { changed = null; }; } },
    };
    const { result } = renderHook(() => useIntentCatalogue('fr'));
    await waitFor(() => expect(neuralHas(result.current, 'noralmap')).toBe(true));
    expect(neuralHas(result.current, 'noralkarte')).toBe(false);
    words = [];
    changed!();
    await waitFor(() => expect(neuralHas(result.current, 'noralmap')).toBe(false));
    expect(learned).toHaveBeenCalledTimes(2);
  });
});
