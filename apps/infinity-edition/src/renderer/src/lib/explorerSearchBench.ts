// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * explorerSearchBench — the doc 174 §8.1 bench, run from DevTools in a dev build.
 *
 * Theia only runs inside the app, so the bench goes through the real channel
 * (`theia:explorerSearch`). In DevTools: `await mnemoBench.explorerSearch()`.
 * It prints one row per question and a summary; main also writes one
 * `[EXPLORER-SEARCH]` line per question to `logs/main-<day>.log`.
 *
 * Installed by `main.tsx` behind `import.meta.env.DEV` through a dynamic
 * import, so a packaged build never carries it.
 *
 * @module lib/explorerSearchBench
 */

export interface BenchCase {
  question: string;
  /** File name expected among the results; null for a control question. */
  expected: string | null;
}

/** Doc 174 §8.1: ten questions on `Pots - Tasses - Vases`, two controls. */
export const EXPLORER_BENCH_CASES: BenchCase[] = [
  { question: 'deux tasses en terre cuite à facettes', expected: '222662.jpg' },
  { question: 'tasse de voyage avec couvercle', expected: 'Sanbvnbgcxhs titre 1.jpg' },
  { question: 'pots suspendus bleus en forme de chauve-souris', expected: 'Sans gffgfg1.jpg' },
  { question: 'tasse champignon blanche à pois', expected: 'Sans gfhjfhgf2.jpg' },
  { question: 'deux bols sur pied', expected: 'Sans titbcbre 4.jpg' },
  { question: 'pile de gobelets gris', expected: 'Sans tithhhre 4.jpg' },
  { question: "vase rond avec de l'herbe de la pampa", expected: 'Sans titre 102.jpg' },
  { question: 'vase noir et orange', expected: 'Sans titre 103.jpg' },
  { question: 'trois pots avec des succulentes', expected: 'Sans titre 105.jpg' },
  { question: 'mug blanc moucheté', expected: 'aqxghth.bmp' },
  { question: "facture d'électricité", expected: null },
  { question: 'réunion de mardi', expected: null },
];

type SearchAnswer = Awaited<ReturnType<Window['mnemo']['theia']['explorerSearch']>>;

export interface BenchRow {
  question: string;
  expected: string | null;
  state: string;
  /** 1-based rank of the expected file in the pool; null when absent from it. */
  rank: number | null;
  /** Score of the expected file when it is among the shown results, else null. */
  expectedScore: number | null;
  top1: string | null;
  top1Score: number | null;
  ms: number | null;
}

const baseName = (p: string): string => (p.split(/[\\/]/).pop() ?? p).toLowerCase();

/** Pure: one bench row from one channel answer. */
export function scoreBenchCase(c: BenchCase, answer: SearchAnswer): BenchRow {
  const row: BenchRow = {
    question: c.question, expected: c.expected, state: answer.success ? (answer.data?.state ?? 'unknown') : `error: ${answer.error ?? '?'}`,
    rank: null, expectedScore: null, top1: null, top1Score: null, ms: answer.data?.ms ?? null,
  };
  const data = answer.data;
  if (!answer.success || !data || data.state !== 'searched') return row;
  row.top1 = data.results[0]?.fileName ?? null;
  row.top1Score = data.results[0]?.score ?? null;
  if (c.expected) {
    const want = c.expected.toLowerCase();
    const i = data.allPaths.findIndex(p => baseName(p) === want);
    row.rank = i >= 0 ? i + 1 : null;
    row.expectedScore = data.results.find(r => r.fileName.toLowerCase() === want)?.score ?? null;
  }
  return row;
}

export interface BenchSummary {
  questions: number;
  atRank1: number;
  inTop8: number;
  inPool: number;
  /** Best score returned for each control question, in order. */
  controlTopScores: Array<number | null>;
  medianMs: number | null;
}

/** Pure: the counts Tony reads first. */
export function summarizeBench(rows: BenchRow[]): BenchSummary {
  const real = rows.filter(r => r.expected);
  const ms = rows.map(r => r.ms).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  return {
    questions: real.length,
    atRank1: real.filter(r => r.rank === 1).length,
    inTop8: real.filter(r => r.rank !== null && r.rank <= 8).length,
    inPool: real.filter(r => r.rank !== null).length,
    controlTopScores: rows.filter(r => !r.expected).map(r => r.top1Score),
    medianMs: ms[Math.floor(ms.length / 2)] ?? null,
  };
}

export async function runExplorerSearchBench(cases: BenchCase[] = EXPLORER_BENCH_CASES): Promise<{ rows: BenchRow[]; summary: BenchSummary }> {
  const rows: BenchRow[] = [];
  for (const c of cases) {
    let answer: SearchAnswer;
    try {
      answer = await window.mnemo.theia.explorerSearch({ query: c.question });
    } catch (err) {
      answer = { success: false, error: err instanceof Error ? err.message : String(err) };
    }
    rows.push(scoreBenchCase(c, answer));
  }
  const summary = summarizeBench(rows);
  // A dev-only bench read in DevTools: one line per question, then the totals.
  for (const r of rows) console.info('[bench]', JSON.stringify(r));
  console.info('[bench] explorer search summary', JSON.stringify(summary));
  return { rows, summary };
}

export function installExplorerSearchBench(): void {
  const w = window as unknown as { mnemoBench?: Record<string, unknown> };
  w.mnemoBench = { ...(w.mnemoBench ?? {}), explorerSearch: runExplorerSearchBench };
}
