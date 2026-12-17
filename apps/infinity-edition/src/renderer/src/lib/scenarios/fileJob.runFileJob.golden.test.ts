// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * runFileJob, pinned before it is split (CONVENTIONS §4.3).
 *
 * The bridge calls are injected, so each scenario scripts them: the parent
 * vault (made, or refused), each subject (made, existing, or refused), each
 * move chunk (all moved, a refusal that moved some, a refusal with nothing, a
 * deadline passed), and when « stop » is heard. The record is the result and
 * the journal of every call in order: dep calls with their arguments, each
 * stop check with its answer, each progress report.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { runFileJob, type FileJobDeps } from './fileJob';
import type { PlanRow } from './scenarioRun';
import { checkGolden, playTwice } from '../../testing/goldenKit';

type MoveAnswer =
  | 'all'
  | 'all-unchecked'
  | { throws: unknown }
  | { success: true; moved: number; left?: Array<{ at: number; reason: string; error?: string }> }
  | { success: false; error: string; moved?: number; left?: Array<{ at: number; reason: string; error?: string }>; noData?: boolean };

interface Scenario {
  name: string;
  rows: PlanRow[];
  parent?: 'ok' | { throws: unknown };
  /** subject → made (true), existing (false), or refused. */
  subjects?: Record<string, boolean | { throws: unknown }>;
  moves?: MoveAnswer[];
  /** The answers of successive stop checks; absent = no shouldStop at all. */
  stops?: boolean[];
  noProgress?: boolean;
}

const row = (path: string, topic: string | null): PlanRow => ({ path, name: path.split('/').pop() ?? path, topic, by: topic ? 'name' as never : null });
const many = (n: number, topic: string, prefix = topic) => Array.from({ length: n }, (_, i) => row(`D:/in/${prefix}-${i}.pdf`, topic));

function deps(s: Scenario, rec: (...e: unknown[]) => void): FileJobDeps {
  let moveIndex = 0;
  return {
    newReceiptId: () => { rec('newReceiptId'); return 'rcpt-1'; },
    ensureParent: async () => {
      rec('ensureParent');
      const p = s.parent ?? 'ok';
      if (p !== 'ok') throw p.throws;
      return { id: 'COURS', absolutePath: 'D:/Vault/COURS' };
    },
    ensureSubject: async (subject, parent) => {
      rec('ensureSubject', subject, parent);
      const a = s.subjects?.[subject] ?? true;
      if (typeof a === 'object') throw a.throws;
      return { folder: `${parent.absolutePath}/${subject}`, created: a };
    },
    move: async (files, destDir, receiptId) => {
      rec('move', files, destDir, receiptId);
      const a = s.moves?.[moveIndex++] ?? 'all';
      const moved = (n: number) => files.slice(0, n).map(f => ({ from: f, to: `${destDir}/${f.split('/').pop()}` }));
      const left = (l?: Array<{ at: number; reason: string; error?: string }>) =>
        (l ?? []).map(x => ({ path: files[x.at] ?? `?${x.at}`, reason: x.reason, ...(x.error ? { error: x.error } : {}) }));
      if (a === 'all' || a === 'all-unchecked') {
        return { success: true, data: { receiptId, moved: moved(files.length), left: [], cloud: a === 'all' ? 'checked' : 'unchecked' } } as never;
      }
      if ('throws' in a) throw a.throws;
      if (a.success) return { success: true, data: { receiptId, moved: moved(a.moved), left: left(a.left), cloud: 'checked' } } as never;
      if (a.noData) return { success: false, error: a.error } as never;
      return { success: false, error: a.error, data: { moved: moved(a.moved ?? 0), left: left(a.left) } } as never;
    },
  };
}

const SCENARIOS: Scenario[] = [
  { name: 'no rows', rows: [] },
  { name: 'only unplaced rows', rows: [row('D:/in/a.pdf', null), row('D:/in/b.pdf', '')] },
  {
    name: 'the parent vault is refused (an Error)',
    rows: [...many(2, 'Maths'), row('D:/in/x.pdf', null), ...many(1, 'Physics')],
    parent: { throws: new Error('COURS is read by another vault') },
  },
  { name: 'the parent vault is refused (a string)', rows: many(1, 'Maths'), parent: { throws: 'EPERM' } },
  {
    name: 'two subjects, three chunks, one existing, one chunk unchecked',
    rows: [...many(19, 'Maths'), row('D:/in/loose.pdf', null), ...many(3, 'Physics')],
    subjects: { Physics: false },
    moves: ['all', 'all-unchecked', 'all', 'all'],
    stops: [false, false, false, false, false, false],
  },
  {
    name: 'one subject refused, the others go on',
    rows: [...many(2, 'Maths'), ...many(2, 'Bad'), ...many(1, 'Art')],
    subjects: { Bad: { throws: new Error('name refused by Windows') } },
  },
  {
    name: 'a subject refused with a string, no progress listener',
    rows: many(2, 'Bad'),
    subjects: { Bad: { throws: 42 } },
    noProgress: true,
  },
  {
    name: 'stop heard before the second subject',
    rows: [...many(3, 'Maths'), ...many(2, 'Physics'), ...many(1, 'Art')],
    stops: [false, false, true, true],
  },
  {
    name: 'stop heard between two chunks',
    rows: many(20, 'Maths'),
    stops: [false, false, true],
  },
  {
    name: 'stop heard at once',
    rows: many(2, 'Maths'),
    stops: [true],
  },
  {
    name: 'a refusal that moved some and named some',
    rows: many(8, 'Maths'),
    moves: [{ success: false, error: 'disk full', moved: 3, left: [{ at: 3, reason: 'cloud' }, { at: 4, reason: 'missing', error: 'ENOENT' }] }],
  },
  {
    name: 'a refusal with no data at all',
    rows: many(3, 'Maths'),
    moves: [{ success: false, error: 'bridge refused', noData: true }],
  },
  {
    name: 'a success that left some',
    rows: many(4, 'Maths'),
    moves: [{ success: true, moved: 2, left: [{ at: 2, reason: 'not-a-file' }, { at: 3, reason: 'failed', error: 'EBUSY' }] }],
  },
  {
    name: 'a chunk past its deadline, then one that moves',
    rows: many(10, 'Maths'),
    moves: [{ throws: new Error('timeout after 120000 ms') }, 'all'],
  },
  {
    name: 'a chunk that throws a string',
    rows: many(1, 'Maths'),
    moves: [{ throws: 'gone' }],
  },
];

async function play(s: Scenario): Promise<unknown> {
  const journal: unknown[][] = [];
  const rec = (...e: unknown[]) => { journal.push(e); };
  let stopIndex = 0;
  const result = await runFileJob(s.rows, {
    date: new Date(2026, 11, 11, 20, 15),
    deps: deps(s, rec),
    ...(s.noProgress ? {} : { onProgress: (p) => rec('progress', p) }),
    ...(s.stops ? { shouldStop: () => { const v = s.stops?.[stopIndex++] ?? false; rec('shouldStop', v); return v; } } : {}),
  });
  return { result, journal };
}

const GOLDEN = join(__dirname, 'fileJob.runFileJob.golden.json');

describe('runFileJob, pinned (golden)', () => {
  it('every scripted evening files exactly what it filed before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
