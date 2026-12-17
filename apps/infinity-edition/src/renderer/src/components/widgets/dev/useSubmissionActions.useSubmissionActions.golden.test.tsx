// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSubmissionActions, pinned before it is split (CONVENTIONS §4.3).
 *
 * The store and the two overlay components are stand-ins that journal what
 * they are asked and answer from the scenario; the catalog answers ok, empty,
 * refused, thrown, late or never. Each scenario presses the window's actions
 * in order (refresh, resubmit, retry, resume, send, save, remove), and after
 * every step records the exposed state, the overlays as mounted (form props,
 * removal group, notice line) and the ordered journal.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { join } from 'node:path';
import type { Submission } from '../mnemohub/submissionShared';
import type { SubmissionInput } from '../mnemohub/SubmitAppForm';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

const h = vi.hoisted(() => ({
  journal: [] as unknown[],
  /** The answer each store call gives next, by name; shifted per call. */
  answers: {} as Record<string, unknown[]>,
  held: [] as Array<() => void>,
  form: null as null | Record<string, unknown>,
  remove: null as null | Record<string, unknown>,
  /** The pending answers of a catalog answered by hand, one per read, in order. */
  catalogCalls: [] as Array<(v: unknown) => void>,
}));

function storeCall(name: string, args: unknown[]): Promise<unknown> {
  h.journal.push(['store', name, ...args.map(a => (a instanceof Set ? [...a] : a))]);
  const next = h.answers[name]?.shift();
  if (next === 'hold') return new Promise((resolve) => { h.held.push(() => { h.journal.push(['release', name]); resolve({ ok: true }); }); });
  return Promise.resolve(next ?? { ok: true });
}

vi.mock('../mnemohub/submissionsStore', () => ({
  saveDraft: (...a: unknown[]) => { h.journal.push(['store', 'saveDraft', ...a]); },
  sendSubmission: (...a: unknown[]) => storeCall('sendSubmission', a),
  refreshSubmissions: (...a: unknown[]) => storeCall('refreshSubmissions', a),
  resubmitSubmission: (...a: unknown[]) => storeCall('resubmitSubmission', a),
  retrySubmission: (...a: unknown[]) => storeCall('retrySubmission', a),
  removeSubmissionGroup: (...a: unknown[]) => { h.journal.push(['store', 'removeSubmissionGroup', ...a]); },
}));

vi.mock('../mnemohub/SubmitAppForm', () => ({
  SubmitAppForm: (p: Record<string, unknown>) => { h.form = p; return <div data-form="" />; },
}));
vi.mock('../mnemohub/RemoveConfirmModal', () => ({
  RemoveConfirmModal: (p: Record<string, unknown>) => { h.remove = p; return <div data-remove="" />; },
}));

import { useSubmissionActions, type SubmissionActions } from './useSubmissionActions';

const sub = (over: Partial<Submission>): Submission => ({
  path: 'link', name: 'Atlas', appId: 'atlas', category: 'System', icon: 'A', description: 'd', repoUrl: 'https://x',
  id: 'l1', status: 'listed', createdAt: '2026-09-01T00:00:00Z', serverId: 's1', ...over,
} as Submission);
const LIVE = sub({});
const DRAFT = sub({ id: 'd1', status: 'draft', serverId: undefined, description: 'new copy', createdAt: '2026-10-22T00:00:00Z' });
const FAILED = sub({ id: 'f1', status: 'failed', serverId: undefined, createdAt: '2026-10-23T00:00:00Z' });
const NEW_DRAFT = sub({ id: 'd2', appId: 'fresh', status: 'draft', serverId: undefined });
const INPUT = { path: 'p', name: 'N', appId: 'n', category: 'System', icon: 'I', description: 'x', repoUrl: 'r' } as unknown as SubmissionInput;

let api: SubmissionActions | null = null;
function Harness({ readCatalog }: { readCatalog: boolean }) {
  api = useSubmissionActions({ readCatalog });
  return <div data-testid="root">{api.overlays}</div>;
}

type Ctl = { rerender: (readCatalog: boolean) => void; unmount: () => void };
interface Step { label: string; run: (c: Ctl) => unknown; ms?: number }
interface Scenario {
  name: string;
  readCatalog: boolean;
  /** The catalog's answer: a value, { throws }, 'never', 'late' (answers after 20 s) or 'manual' (a step answers). */
  catalog: unknown;
  answers?: Record<string, unknown[]>;
  steps: Step[];
}
const S = (label: string, run: Step['run'], ms = 0): Step => ({ label, run, ms });
const argLabel = (a: unknown): string => {
  if (Array.isArray(a)) return `[${a.map(argLabel).join(' ')}]`;
  if (a && typeof a === 'object' && 'id' in a) return (a as { id: string }).id;
  return a && typeof a === 'object' ? (a as { appId?: string }).appId ?? '?' : String(a);
};
const wait = (ms: number): Step => S(`+${ms} ms`, () => {}, ms);
const press = (name: keyof SubmissionActions, ...args: unknown[]): Step =>
  S(`${String(name)}(${args.map(argLabel).join(',')})`,
    () => (api![name] as (...x: unknown[]) => unknown)(...args));
const formSubmit = (status: 'draft' | 'submitted'): Step => S(`form onSubmit ${status}`, () => (h.form!.onSubmit as (i: SubmissionInput, s: string) => void)(INPUT, status));
const formAsync = S('form onSubmitAsync', () => { void (h.form!.onSubmitAsync as (i: SubmissionInput) => Promise<unknown>)(INPUT); });
const formCancel = S('form onCancel', () => (h.form!.onCancel as () => void)());
const removeConfirm = S('remove onConfirm', () => (h.remove!.onConfirm as (g: Submission[]) => void)(h.remove!.group as Submission[]));
const removeCancel = S('remove onCancel', () => (h.remove!.onCancel as () => void)());
const release = S('release held', () => { for (const r of h.held.splice(0)) r(); });
/** Answers the n-th catalog read (0-based) of a 'manual' catalog. */
const answerRead = (n: number, value: unknown): Step => S(`catalog read ${n} answers`, () => h.catalogCalls[n]!(value));
/** Journals how many fake timers are still pending: a read left running keeps its deadline. */
const countTimers = S('count timers', () => { h.journal.push(['pending timers', vi.getTimerCount()]); });

const OK_CAT = { success: true, data: { source: 'remote', apps: [{ id: 'atlas' }, { id: 'b' }] } };

const SCENARIOS: Scenario[] = [
  { name: 'catalog read, refresh with ids, refresh fails', readCatalog: true, catalog: OK_CAT,
    answers: { refreshSubmissions: [{ ok: true }, { ok: false, error: 'E_GATE' }, { ok: false }, { ok: false, error: 'WALLET_LOCKED' }] },
    steps: [press('refresh'), press('refresh'), press('refresh'), press('refresh'), wait(5000)] },
  { name: 'empty catalog said unread, refresh without ids', readCatalog: true, catalog: { success: true, data: { source: 'empty', apps: [] } }, steps: [press('refresh'), wait(5000)] },
  { name: 'catalog refused', readCatalog: true, catalog: { success: false, error: 'x' }, steps: [press('refresh')] },
  { name: 'catalog without data', readCatalog: true, catalog: { success: true }, steps: [] },
  { name: 'catalog thrown', readCatalog: true, catalog: { throws: new Error('down') }, steps: [] },
  { name: 'catalog never answers: unreadable at the deadline', readCatalog: true, catalog: 'never', steps: [wait(14_999), wait(1)] },
  { name: 'catalog answers after the deadline', readCatalog: true, catalog: 'late', steps: [wait(15_000), wait(5_000)] },
  { name: 'catalog not read', readCatalog: false, catalog: OK_CAT, steps: [press('refresh'), wait(5000)] },
  { name: 'catalog read switched off then on', readCatalog: true, catalog: 'late', steps: [S('readCatalog off', c => c.rerender(false)), wait(20_000), S('readCatalog on', c => c.rerender(true)), wait(20_000)] },
  { name: 'unmounted before the catalog answers', readCatalog: true, catalog: 'late', steps: [S('unmount', c => c.unmount()), wait(20_000)] },
  // The read's cleanup, pinned without a timer of the stand-in's own: unmounting drops the
  // deadline, and an answer arriving afterwards changes nothing.
  { name: 'unmounted with the read pending leaves no deadline running', readCatalog: true, catalog: 'manual',
    steps: [countTimers, S('unmount', c => c.unmount()), countTimers, answerRead(0, { success: false }), wait(20_000)] },
  // An answer to a read that was switched off is ignored: the refresh still has no ids.
  { name: 'an answer to a read switched off is ignored', readCatalog: true, catalog: 'manual',
    steps: [S('readCatalog off', c => c.rerender(false)), countTimers, answerRead(0, OK_CAT), press('refresh'),
      S('readCatalog on', c => c.rerender(true)), answerRead(1, { success: false }), press('refresh')] },
  { name: 'resubmit: ok, refused, refused without reason', readCatalog: true, catalog: OK_CAT,
    answers: { resubmitSubmission: [{ ok: true }, { ok: false, error: 'E_R' }, { ok: false }] },
    steps: [press('resubmit', LIVE), press('resubmit', LIVE), press('resubmit', LIVE)] },
  { name: 'retry: sent, wallet locked, failed', readCatalog: true, catalog: OK_CAT,
    answers: { retrySubmission: [{ ok: true }, { ok: false, error: 'WALLET_LOCKED' }, { ok: false, error: 'queue_full' }] },
    steps: [press('retry', FAILED), press('retry', FAILED), press('retry', FAILED)] },
  { name: 'unmounted while the store works', readCatalog: true, catalog: OK_CAT,
    answers: { refreshSubmissions: ['hold'], resubmitSubmission: ['hold'], retrySubmission: ['hold'], sendSubmission: ['hold'] },
    steps: [press('refresh'), press('resubmit', LIVE), press('retry', FAILED), press('addApp'), formSubmit('submitted'), S('unmount', c => c.unmount()), release] },
  { name: 'send an update, then cancel', readCatalog: true, catalog: OK_CAT, steps: [press('sendUpdate', LIVE), formCancel] },
  { name: 'resume: nothing local, a live update draft, a new app draft', readCatalog: true, catalog: OK_CAT,
    steps: [press('resumeDraft', [LIVE]), press('resumeDraft', [DRAFT, LIVE]), formSubmit('draft'), press('resumeDraft', [NEW_DRAFT]), formAsync, formCancel] },
  { name: 'form submitted: sent, wallet locked, failed', readCatalog: true, catalog: OK_CAT,
    answers: { sendSubmission: [{ ok: true }, { ok: false, error: 'WALLET_LOCKED' }, { ok: false, error: 'E_S' }] },
    steps: [press('resumeDraft', [DRAFT, LIVE]), formSubmit('submitted'), press('addApp'), formSubmit('submitted'), press('publishLinked', INPUT), formSubmit('submitted')] },
  { name: 'remove: cancel, then confirm', readCatalog: true, catalog: OK_CAT,
    steps: [press('askRemove', [DRAFT, LIVE]), removeCancel, press('askRemove', [LIVE]), removeConfirm] },
  { name: 'a notice hides the unread line, then expires', readCatalog: true, catalog: { success: false },
    answers: { resubmitSubmission: [{ ok: true }] }, steps: [press('resubmit', LIVE), wait(4_999), wait(1)] },
];

async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
}

function state(): unknown {
  const root = document.querySelector('[data-testid="root"]');
  const form = root?.querySelector('[data-form]') ? h.form : null;
  const remove = root?.querySelector('[data-remove]') ? h.remove : null;
  return {
    refreshing: api?.refreshing, resubmittingId: api?.resubmittingId,
    form: form ? { prefill: form.prefill, seed: form.seed } : null,
    remove: remove ? (remove.group as Submission[]).map(s => s.id) : null,
    line: root?.querySelector('[role="status"]')?.textContent ?? null,
  };
}

async function play(s: Scenario): Promise<unknown> {
  h.journal.length = 0;
  h.held = [];
  h.form = null;
  h.remove = null;
  h.catalogCalls = [];
  h.answers = Object.fromEntries(Object.entries(s.answers ?? {}).map(([k, v]) => [k, [...v]]));
  api = null;
  let lateResolve: ((v: unknown) => void) | null = null;
  (window.mnemo.catalog as unknown as { get: unknown }).get = vi.fn(() => {
    h.journal.push(['catalog.get']);
    if (s.catalog === 'never') return new Promise(() => {});
    if (s.catalog === 'manual') return new Promise((resolve) => { h.catalogCalls.push(resolve); });
    if (s.catalog === 'late') {
      const p = new Promise((resolve) => { lateResolve = resolve; });
      setTimeout(() => { h.journal.push(['catalog answers late']); lateResolve?.(OK_CAT); }, 20_000);
      return p;
    }
    if (s.catalog && typeof s.catalog === 'object' && 'throws' in s.catalog) return Promise.reject((s.catalog as { throws: unknown }).throws);
    return Promise.resolve(s.catalog);
  });
  const view = render(<Harness readCatalog={s.readCatalog} />);
  const ctl: Ctl = { rerender: (rc) => view.rerender(<Harness readCatalog={rc} />), unmount: () => view.unmount() };
  const out: unknown[] = [];
  await flush();
  out.push(plain({ step: 'mount', state: state(), journal: h.journal.splice(0) }));
  for (const step of s.steps) {
    await act(async () => { step.run(ctl); });
    await flush();
    if (step.ms) { await act(async () => { vi.advanceTimersByTime(step.ms!); }); await flush(); }
    out.push(plain({ step: step.label, state: state(), journal: h.journal.splice(0) }));
  }
  cleanup();
  return out;
}

const GOLDEN = join(__dirname, 'useSubmissionActions.useSubmissionActions.golden.json');

describe('useSubmissionActions, pinned (golden)', () => {
  beforeEach(() => {
    localStorage.setItem('mnemo_lang', 'en');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { h.journal.push(['error', String(a[0])]); });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); cleanup(); });

  it('every scripted press does exactly what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
