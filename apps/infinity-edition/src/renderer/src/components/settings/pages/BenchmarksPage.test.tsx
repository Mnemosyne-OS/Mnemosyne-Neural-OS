// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BenchmarksPage.test.tsx — Settings › Benchmarks, its own page of the rail
 * (doc 291, 2026-12-04): the header says « Benchmarks », the engine bench card
 * sits under it, and the search finds the page by its words.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import BenchmarksPage from './BenchmarksPage';
import { SEARCH_PAGES, SEARCH_KEYWORDS, SEARCH_TABS } from '../settingsSearch';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));
vi.mock('./EngineBenchSection', () => ({ default: () => <div data-testid="engine-bench-card" /> }));

afterEach(() => cleanup());

describe('Settings › Benchmarks', () => {
  it('is titled Benchmarks and holds the engine bench card', async () => {
    render(<BenchmarksPage />);
    expect(screen.getByText('nav.benchmarks')).toBeTruthy();
    expect(await screen.findByTestId('engine-bench-card')).toBeTruthy();
  });

  it('is a page of the search, no longer a tab of Vaults', () => {
    expect(SEARCH_PAGES.benchmarks).toBe('nav.benchmarks');
    expect(SEARCH_KEYWORDS.some((k) => k.page === 'benchmarks' && k.key === 'settingsSearch.kwBenchmarks')).toBe(true);
    expect(SEARCH_TABS.vaults?.tabs).not.toContain('bench');
  });
});
