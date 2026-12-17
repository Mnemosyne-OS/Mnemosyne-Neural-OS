// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import {
  EXPLORER_BENCH_CASES, installExplorerSearchBench, runExplorerSearchBench, scoreBenchCase, summarizeBench,
  type BenchRow,
} from './explorerSearchBench';

const searched = (names: string[], scores: number[]) => ({
  success: true,
  data: {
    state: 'searched' as const,
    results: names.slice(0, scores.length).map((n, i) => ({
      workspaceId: 'w', vault: 'Pots', chronicleId: i, fileName: n, filePath: `C:\\Pots\\${n}`,
      score: scores[i]!, width: 1, height: 1, thumbDataUrl: null, spine: null,
    })),
    allPaths: names.map(n => `C:\\Pots\\${n}`),
    pendingVaults: null, vaults: 1, ms: 90,
  },
});

describe('scoreBenchCase', () => {
  it('ranks the expected file in the pool, by file name and without case', () => {
    const row = scoreBenchCase({ question: 'vase noir', expected: 'Sans titre 103.jpg' },
      searched(['a.jpg', 'SANS TITRE 103.JPG', 'b.jpg'], [0.16, 0.15]));
    expect(row).toMatchObject({ rank: 2, expectedScore: 0.15, top1: 'a.jpg', top1Score: 0.16, ms: 90, state: 'searched' });
  });

  it('says the file is absent from the pool with null, never with a rank', () => {
    const row = scoreBenchCase({ question: 'q', expected: 'missing.jpg' }, searched(['a.jpg'], [0.1]));
    expect(row.rank).toBeNull();
    expect(row.expectedScore).toBeNull();
  });

  it('gives a rank beyond the shown results, from the pool', () => {
    const pool = Array.from({ length: 20 }, (_, i) => `f${i}.jpg`);
    const row = scoreBenchCase({ question: 'q', expected: 'f12.jpg' }, searched(pool, [0.2, 0.19]));
    expect(row.rank).toBe(13);
    expect(row.expectedScore).toBeNull();
  });

  it('keeps a search that did not run apart from a miss', () => {
    const row = scoreBenchCase({ question: 'q', expected: 'a.jpg' },
      { success: true, data: { state: 'absent', reason: 'not-installed', vaults: 3, ms: 2 } });
    expect(row).toMatchObject({ state: 'absent', rank: null, top1: null });
    expect(scoreBenchCase({ question: 'q', expected: 'a.jpg' }, { success: false, error: 'EMPTY_QUERY' }).state)
      .toBe('error: EMPTY_QUERY');
  });
});

describe('summarizeBench', () => {
  it('counts the real questions and lists the controls apart', () => {
    const rows: BenchRow[] = [
      { question: 'a', expected: 'a.jpg', state: 'searched', rank: 1, expectedScore: 0.2, top1: 'a.jpg', top1Score: 0.2, ms: 50 },
      { question: 'b', expected: 'b.jpg', state: 'searched', rank: 9, expectedScore: null, top1: 'x.jpg', top1Score: 0.18, ms: 70 },
      { question: 'c', expected: 'c.jpg', state: 'searched', rank: null, expectedScore: null, top1: 'y.jpg', top1Score: 0.1, ms: 90 },
      { question: 'ctl', expected: null, state: 'searched', rank: null, expectedScore: null, top1: 'z.jpg', top1Score: 0.13, ms: 60 },
    ];
    expect(summarizeBench(rows)).toEqual({
      questions: 3, atRank1: 1, inTop8: 1, inPool: 2, controlTopScores: [0.13], medianMs: 70,
    });
  });
});

describe('runExplorerSearchBench', () => {
  it('asks the channel once per question, in order', async () => {
    const spy = vi.mocked(window.mnemo.theia.explorerSearch);
    spy.mockClear();
    vi.spyOn(console, 'table').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { rows } = await runExplorerSearchBench();
    expect(spy.mock.calls.map(c => c[0].query)).toEqual(EXPLORER_BENCH_CASES.map(c => c.question));
    expect(rows).toHaveLength(EXPLORER_BENCH_CASES.length);
  });

  it('installs itself next to other bench helpers', () => {
    (window as unknown as { mnemoBench?: Record<string, unknown> }).mnemoBench = { other: 1 };
    installExplorerSearchBench();
    const b = (window as unknown as { mnemoBench: Record<string, unknown> }).mnemoBench;
    expect(b.other).toBe(1);
    expect(typeof b.explorerSearch).toBe('function');
  });
});
