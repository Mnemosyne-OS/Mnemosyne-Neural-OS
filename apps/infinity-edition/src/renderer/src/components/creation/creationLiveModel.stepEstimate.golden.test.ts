// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * stepEstimate, pinned before it is split (CONVENTIONS §4.3).
 *
 * One hand-built job: calls of several roles and models (ended, running,
 * failed), checks of a section and of the whole page, and a record whose
 * tries straddle the job's start. Each scenario points the step at one call
 * or check, with or without the record, with a label translator or without.
 * Recorded: the estimate, and the order `labelOf` was asked about models in
 * (it says which samples were read, and in which order).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { stepEstimate } from './creationLiveModel';
import { checkGolden, playTwice } from '../../testing/goldenKit';

type Snap = Parameters<typeof stepEstimate>[0];

const call = (n: number, role: string, model: string, startedAt: number, endedAt: number | null, error: string | null = null) =>
  ({ n, role, section: role === 'plan' ? null : 'liste', model, attempt: 1, startedAt, endedAt, chars: 0, pieces: 0, error });
const check = (n: number, section: string | null, ms: number | null) =>
  ({ n, section, startedAt: 0, ms, ok: ms === null ? null : true, reasons: [], page: null });

const CALLS = [
  call(1, 'plan', 'Qwen 7B', 1000, 4000),
  call(2, 'plan', 'Qwen 7B', 5000, 6000, 'TIMEOUT'),
  call(3, 'code', 'Qwen 7B', 7000, 9500),
  call(4, 'code', 'Qwen 7B', 10000, 11000),
  call(5, 'code', 'Big 32B', 12000, 20000),
  call(6, 'escalate', 'Big 32B', 21000, 25000),
  call(7, 'code', 'Qwen 7B', 26000, null),
  call(8, 'plan', 'Qwen 7B', 27000, null),
  call(9, 'escalate', 'Big 32B', 28000, null),
  call(10, 'code', 'Lonely', 29000, null),
];
const CHECKS = [
  check(1, 'liste', 300), check(2, 'liste', 500), check(3, null, 2000), check(4, 'fiche', null),
  check(5, null, 4000), check(6, 'fiche', 100), check(7, 'liste', null), check(8, null, null),
];
const RECORD = {
  planAttempts: [
    { kind: 'plan', at: 100, model: 'qwen-7b', ms: 3333 },
    { kind: 'phase', at: 200, model: 'qwen-7b', ms: 7777 },
    { kind: 'plan', at: 500000, model: 'qwen-7b', ms: 9999 },
    { kind: 'plan', at: 300, model: 'other', ms: 1 },
    { kind: 'phase', at: 400, model: 'qwen-7b', ms: 5555 },
  ],
  sections: {
    liste: { attempts: [
      { model: 'qwen-7b', role: 'code', at: 100, ms: 1200 },
      { model: 'page-check', role: 'code', at: 150, ms: 99999 },
      { model: 'qwen-7b', role: 'code', at: 900000, ms: 8888 },
      { model: 'big-32b', role: 'escalate', at: 200, ms: 6000 },
    ] },
    fiche: { attempts: [
      { model: 'qwen-7b', role: 'code', at: 250, ms: 1800 },
      { model: 'qwen-7b', role: 'escalate', at: 260, ms: 4400 },
    ] },
  },
};
const LABELS: Record<string, string> = { 'qwen-7b': 'Qwen 7B', 'big-32b': 'Big 32B', other: 'Other' };

interface Scenario {
  name: string;
  step: Snap['step'];
  record?: boolean;
  job?: { kind: string; startedAt: number } | null;
  labels?: boolean;
}

const JOB = { kind: 'new', startedAt: 100000 };
const SCENARIOS: Scenario[] = [
  { name: 'idle', step: { what: 'idle', since: 0 } },
  { name: 'loading', step: { what: 'loading', since: 0, model: 'x' } },
  { name: 'writing a call that is not in the snapshot', step: { what: 'writing', since: 0, call: 99 } },
  { name: 'a code call, no record', step: { what: 'writing', since: 0, call: 7 } },
  { name: 'a code call, record, labels', step: { what: 'writing', since: 0, call: 7 }, record: true, labels: true },
  { name: 'a code call, record, no labels', step: { what: 'writing', since: 0, call: 7 }, record: true },
  { name: 'a code call, record, no job', step: { what: 'writing', since: 0, call: 7 }, record: true, labels: true, job: null },
  { name: 'a plan call, record, a new job', step: { what: 'writing', since: 0, call: 8 }, record: true, labels: true },
  { name: 'a plan call, record, a change job', step: { what: 'writing', since: 0, call: 8 }, record: true, labels: true, job: { kind: 'change', startedAt: 100000 } },
  { name: 'a plan call, no record', step: { what: 'writing', since: 0, call: 8 } },
  { name: 'an escalation, record, labels', step: { what: 'writing', since: 0, call: 9 }, record: true, labels: true },
  { name: 'a call with nothing like it', step: { what: 'writing', since: 0, call: 10 }, record: true, labels: true },
  { name: 'checking a section', step: { what: 'checking', since: 0, check: 7 } },
  { name: 'checking the whole page', step: { what: 'checking', since: 0, check: 8 }, record: true },
  { name: 'checking a check that is not there', step: { what: 'checking', since: 0, check: 42 } },
  { name: 'checking with only itself to go by', step: { what: 'checking', since: 0, check: 6 } },
  { name: 'finished', step: { what: 'finished', since: 0, outcome: 'done' } as unknown as Snap['step'], record: true },
];

function play(s: Scenario): unknown {
  const asked: string[] = [];
  const snap = {
    step: s.step,
    calls: CALLS,
    checks: CHECKS,
    record: s.record ? RECORD : null,
    job: s.job === undefined ? JOB : s.job,
  } as unknown as Snap;
  const labelOf = (id: string) => { asked.push(id); return LABELS[id] ?? id; };
  const estimate = s.labels ? stepEstimate(snap, labelOf) : stepEstimate(snap);
  return { estimate, asked };
}

const GOLDEN = join(__dirname, 'creationLiveModel.stepEstimate.golden.json');

describe('stepEstimate, pinned (golden)', () => {
  it('every scripted step is estimated exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
