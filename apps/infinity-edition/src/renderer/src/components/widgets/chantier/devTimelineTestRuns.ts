// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineTestRuns — the test runs on the IDE Timeline (doc 158 §22).
 *
 * Main reads, in each session's transcript, the tests it ran and what they
 * said (`main/lib/devTimelineTests.ts`). This side decides what a robot wears
 * and what the « red tests » panel says:
 *
 * - A robot wears its LAST run, never its worst: red at 14:00 then green at
 *   14:10 is no mark. Only red marks a robot (twenty green ticks are the
 *   noise the window exists to remove); an unknown result marks nothing.
 * - ⚖️ « Saw a red test » is not « broke it ». Beside a red run the panel puts
 *   two MEASURED facts and no verdict: the files the failure names, and the
 *   sessions that wrote them in the window. Who caused it stays the person's
 *   call.
 *
 * Pure, no imports: the widget and its tests read it.
 *
 * @module widgets/chantier/devTimelineTestRuns
 */

export type TestOutcome = 'red' | 'green' | 'unknown';

export interface TestRunInfo {
  at: number | null;
  command: string | null;
  outcome: TestOutcome;
  failed: number | null;
  passed: number | null;
  failing: string[];
  cited: string[];
  /** Set when a subagent of the session ran it: its declared kind ('' unreadable). */
  subagent?: string;
}

const OUTCOMES: readonly TestOutcome[] = ['red', 'green', 'unknown'];
const strings = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The runs main sent, checked field by field. Null = main did not say (older than §22), never « no test ». */
export function testRunsFrom(raw: unknown): TestRunInfo[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TestRunInfo[] = [];
  for (const item of raw) {
    const r = item as Partial<TestRunInfo> | null;
    if (!r || !OUTCOMES.includes(r.outcome as TestOutcome)) continue;
    out.push({
      at: num(r.at), command: typeof r.command === 'string' ? r.command : null, outcome: r.outcome as TestOutcome,
      failed: num(r.failed), passed: num(r.passed), failing: strings(r.failing, 10), cited: strings(r.cited, 10),
      ...(typeof r.subagent === 'string' ? { subagent: r.subagent } : {}),
    });
  }
  return out;
}

/** The newest run, or null: the one a robot wears. */
export function lastRun(runs: readonly TestRunInfo[] | null | undefined): TestRunInfo | null {
  if (!runs || runs.length === 0) return null;
  return [...runs].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0] ?? null;
}

/** Does `written` (repo-relative) name the file a test output names (relative to wherever the runner stood)? */
export function sameFile(written: string, named: string): boolean {
  const w = written.replace(/\\/g, '/').toLowerCase();
  const n = named.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  return n.length > 0 && (w === n || w.endsWith(`/${n}`));
}

/**
 * The sessions that WROTE each file a red run names, in the part of their
 * transcript main read: a measured fact, never a cause.
 */
export function writersOf(run: TestRunInfo, sessions: ReadonlyArray<{ session: string; paths: readonly string[] }>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of [...run.failing, ...run.cited]) {
    out.set(f, sessions.filter(s => s.paths.some(p => sameFile(p, f))).map(s => s.session));
  }
  return out;
}
