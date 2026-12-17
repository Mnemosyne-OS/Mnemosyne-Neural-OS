// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ingest, pinned before it is split (CONVENTIONS §4.3).
 *
 * The attribution is faked (`[tag] body` → source `tag:<tag>`, a
 * `[renderer] ` prefix → the renderer side) so the reference does not move
 * when the attribution rules do. Each scenario feeds a series of batches into
 * one state and records, after each, the whole state: entries (repeats
 * folded), sources with their per-side counts, problems in map order, and the
 * counters. Big scenarios (the caps) record a digest: lengths, the ends, and
 * the problem keys in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { checkGolden, playTwice } from '../../testing/goldenKit';

vi.mock('./logSource', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./logSource')>()),
  attributeLogText: (text: string) => {
    const renderer = text.startsWith('[renderer] ');
    const body = renderer ? text.slice('[renderer] '.length) : text;
    const tag = /^\[([^\]]+)\]/.exec(body)?.[1];
    return {
      source: tag ? { id: `tag:${tag.toLowerCase()}`, kind: 'window', ref: tag } : { id: 'unknown', kind: 'unknown', ref: '' },
      side: renderer ? 'renderer' : 'main',
      body,
    };
  },
}));

const { ingest, emptyTower } = await import('./towerState');
type State = ReturnType<typeof emptyTower>;
type Raw = Parameters<typeof ingest>[1][number];

const T0 = Date.UTC(2026, 11, 11, 8, 0, 0);
const line = (ts: number, level: Raw['level'], text: string): Raw => ({ ts: T0 + ts, level, text });

function ends<T>(list: readonly T[]): unknown {
  return list.length <= 24 ? list : { length: list.length, first: list.slice(0, 4), last: list.slice(-4) };
}

function digest(s: State, same: boolean): unknown {
  const problems = [...s.problems.values()];
  return {
    same,
    entries: ends(s.entries),
    sources: s.sources.size <= 24 ? [...s.sources.entries()] : { size: s.sources.size, keys: [...s.sources.keys()].slice(-4), unknown: s.sources.get('unknown') ?? null },
    problems: problems.length <= 24
      ? problems.map(p => ({ ...p, stamps: ends(p.stamps) }))
      : { size: problems.length, keys: problems.map(p => `${p.key}:${p.count}`) },
    lines: s.lines, errors: s.errors, warnings: s.warnings,
    lastError: s.lastError, lastWarning: s.lastWarning, lastLine: s.lastLine,
    since: s.since, seq: s.seq, tailProblem: s.tailProblem,
  };
}

const STACK = Array.from({ length: 160 }, (_, i) => `[Watch]    at frame${i} (C:/very/long/path/to/some/module/file${i}.ts:${i}:${i})`);

interface Scenario { name: string; batches: Raw[][] }

const SCENARIOS: Scenario[] = [
  { name: 'an empty batch returns the state itself', batches: [[]] },
  {
    name: 'plain lines, repeats folded, both sides, out of order',
    batches: [[
      line(10, 'log', '[Vault] opened'),
      line(5, 'log', '[Vault] opened'),
      line(20, 'info', '[Vault] opened'),
      line(30, 'log', '[renderer] [Vault] opened'),
      line(31, 'debug', 'no tag at all'),
      line(32, 'debug', 'no tag at all'),
    ], [
      line(1, 'log', '[Vault] opened'),
      line(40, 'log', '[renderer] [Chat] typed'),
    ]],
  },
  {
    name: 'errors and warnings: one row per problem, re-inserted on repeat',
    batches: [[
      line(1, 'error', '[Mail] fetch failed for "inbox-1" after 120 ms'),
      line(2, 'warn', '[Mail] slow: 3000 ms'),
      line(3, 'error', '[Mail] fetch failed for "inbox-2" after 99 ms'),
      line(4, 'error', '[renderer] [Mail] fetch failed for "inbox-3" after 5 ms'),
      line(5, 'warn', '[Mail] slow: 12 ms\n{"detail": "payload"}'),
      line(6, 'error', '[Disk] C:/a/b/c.txt unreadable'),
      line(7, 'error', '\n\n'),
      line(8, 'log', '[Mail] ok'),
    ]],
  },
  {
    name: 'a stack printed line by line folds into its warning',
    batches: [[
      line(1, 'warn', '[Watch] freeze 900 ms'),
      line(2, 'warn', '[Watch]    at a (x.ts:1:1)'),
      line(3, 'error', '[Watch]    at b (x.ts:2:2)'),
      line(4, 'warn', '[Other]    at c (y.ts:3:3)'),
      line(5, 'log', '[Watch]    at d (x.ts:4:4)'),
    ], [
      line(6, 'warn', '[Watch]    at e (x.ts:5:5)'),
      line(7, 'error', '[Mail] boom'),
      line(8, 'warn', '[Watch]    at f (x.ts:6:6)'),
    ]],
  },
  {
    name: 'a frame with no problem above it',
    batches: [[line(1, 'warn', '[Watch]    at lonely (x.ts:1:1)'), line(2, 'error', '[Watch]    at lonely (x.ts:1:1)')]],
  },
  {
    name: 'a stack past the body cap stops growing',
    batches: [[line(0, 'warn', '[Watch] freeze 1200 ms'), ...STACK.map((t, i) => line(i + 1, 'warn', t))]],
  },
  {
    name: 'stamps past their cap keep the latest',
    batches: [Array.from({ length: 250 }, (_, i) => line(i, 'error', '[Loop] tick failed'))],
  },
  {
    name: 'problems past their cap: a warning goes first, then the oldest',
    batches: [
      Array.from({ length: 300 }, (_, i) => line(i, i % 3 === 0 ? 'warn' : 'error', `[P] failure ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]}`)),
      [line(1000, 'error', '[P] the newest'), line(1001, 'warn', '[P] newest warning'), line(1002, 'error', '[Q] another')],
    ],
  },
  {
    name: 'sources past their cap file under unknown',
    batches: [
      Array.from({ length: 203 }, (_, i) => line(i, i === 202 ? 'error' : 'log', `[S${i}] hello`)),
      [line(500, 'warn', '[S5] known still counts'), line(501, 'warn', '[Fresh] past the cap')],
    ],
  },
  {
    name: 'entries past their cap keep the newest',
    batches: [Array.from({ length: 2004 }, (_, i) => line(i, 'log', `[E] line ${i}`))],
  },
  {
    name: 'not lines: skipped',
    batches: [[null as unknown as Raw, { ts: T0, level: 'log', text: 5 } as unknown as Raw, line(3, 'log', '[Ok] fine')]],
  },
];

function play(s: Scenario): unknown {
  let state = emptyTower();
  return s.batches.map((batch) => {
    const next = ingest(state, batch, {});
    const out = digest(next, next === state);
    state = next;
    return out;
  });
}

const GOLDEN = join(__dirname, 'towerState.ingest.golden.json');

describe('ingest, pinned (golden)', () => {
  it('every scripted batch leaves exactly the state it left before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
