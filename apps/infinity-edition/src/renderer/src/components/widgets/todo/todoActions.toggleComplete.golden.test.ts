// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * toggleComplete, pinned before it is split (CONVENTIONS §4.3).
 *
 * Every collaborator with an effect or a stored answer is a recorder writing
 * into ONE journal, in order: the reads of the file (`readTodos`), the write
 * (`mutateTodos`, which applies the change to the scripted file and records
 * what it would write), the question (`readConfirmDone`, `askDone`), the
 * undo, the ring's answer, the pin offers, the cheer. The pure helpers
 * (`patchTask`, `locate`, `stageClearAfter`, `recordClear`, `rearm`) run for
 * real. `Date.now` and `Math.random` are pinned.
 *
 * Scenarios: every early return, the question asked and refused, the file
 * that moved while the question was open, a reopen, each pin choice, a list
 * brought to zero (with and without a colour), a write that failed, no cheer.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import type { Task, TodoData } from './todoShared';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

interface World {
  data: TodoData;
  confirm: boolean;
  answer: boolean;
  pinOnDone: 'always' | 'never' | 'ask';
  writeOk: boolean;
  /** What the file becomes while the question is on screen. */
  whileAsked?: (d: TodoData) => TodoData;
}

const rec = vi.hoisted(() => ({ journal: [] as unknown[][], world: null as unknown }));
const world = () => rec.world as World;

vi.mock('./todoStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./todoStore')>()),
  readTodos: () => { rec.journal.push(['readTodos']); return world().data; },
  mutateTodos: async (fn: (d: TodoData) => TodoData) => {
    const before = world().data;
    const next = fn(before);
    rec.journal.push(['mutateTodos', next === before ? 'same file' : plain(next)]);
    if (world().writeOk) world().data = next;
    return world().writeOk;
  },
}));
vi.mock('./todoUndo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./todoUndo')>()),
  readConfirmDone: () => { rec.journal.push(['readConfirmDone']); return world().confirm; },
  askDone: async (id: string, text: string) => {
    rec.journal.push(['askDone', id, text]);
    const w = world();
    if (w.whileAsked) w.data = w.whileAsked(w.data);
    return w.answer;
  },
  pushUndo: (...args: unknown[]) => { rec.journal.push(['pushUndo', plain(args)]); },
}));
vi.mock('./todoPinOffer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./todoPinOffer')>()),
  readPinOnDone: () => { rec.journal.push(['readPinOnDone']); return world().pinOnDone; },
  enqueuePinOffer: (...args: unknown[]) => { rec.journal.push(['enqueuePinOffer', ...args]); },
  dropPinOffersFor: (...args: unknown[]) => { rec.journal.push(['dropPinOffersFor', ...args]); },
}));
vi.mock('./todoRingAck', () => ({
  acknowledgeRing: (id: string) => { rec.journal.push(['acknowledgeRing', id]); },
}));
vi.mock('./todoCheer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./todoCheer')>()),
  makeCheer: (text: string, at: unknown, rand: () => number, stage: unknown) => {
    rec.journal.push(['makeCheer', text, plain(at), plain(stage), rand()]);
    return { id: 'cheer', text };
  },
  emitCheer: (cheer: unknown) => { rec.journal.push(['emitCheer', plain(cheer)]); },
}));

import { toggleComplete } from './todoActions';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const ALARM = { every: 1, unit: 'h', anchor: NOW - 10 * H, lastFiredAt: NOW - H, snoozedUntil: NOW + H, enabled: true } as unknown as Task['alarm'];
const PIN = { x: 10, y: 20 } as unknown as Task['pin'];

const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, text: `task ${id}`, completed: false, createdAt: NOW - 100 * H, ...extra }) as Task;

const DATA: TodoData = {
  wip: [
    task('plain'),
    task('note', { kind: 'note' } as Partial<Task>),
    task('done', { completed: true, completedAt: NOW - 5 * H, alarm: ALARM, pin: PIN }),
    task('alarmed', { alarm: ALARM, triage: { seenAt: NOW - H } } as unknown as Partial<Task>),
    task('pinned', { pin: PIN }),
  ],
  perso: [task('last-open'), task('p-done', { completed: true })],
  other: [],
  lists: { garden: [task('g-last'), task('g-done', { completed: true })], bare: [task('b-last'), task('b-done', { completed: true })] },
  cats: [
    { key: 'wip', color: '#111111' }, { key: 'perso', color: '#222222' }, { key: 'other' },
    { key: 'garden', label: 'Garden', color: '#00aa00' }, { key: 'bare', label: 'Bare' },
  ] as TodoData['cats'],
  stats: { completed: 40, streak: 3, best: 9, lastDoneDay: '2027-01-14', cleared: 2 },
};

/** The same file with one task replaced (or removed when `next` is null). */
function withTask(d: TodoData, id: string, next: ((t: Task) => Task) | null): TodoData {
  const wip = d.wip.flatMap((t) => (t.id !== id ? [t] : next ? [next(t)] : []));
  return { ...d, wip };
}

interface Scenario {
  name: string;
  id: string;
  opts?: Parameters<typeof toggleComplete>[1];
  world?: Partial<World>;
}

const SCENARIOS: Scenario[] = [
  { name: 'an unknown task', id: 'missing' },
  { name: 'a note is not ticked', id: 'note' },
  { name: 'asked, and refused', id: 'plain' },
  { name: 'asked, and accepted', id: 'plain', world: { answer: true }, opts: { at: { x: 5, y: 6 } } },
  { name: 'not asked: the caller named it', id: 'plain', opts: { confirm: false } },
  { name: 'not asked: the person said never', id: 'plain', world: { confirm: false } },
  { name: 'removed while the question was open', id: 'plain', world: { answer: true, whileAsked: (d) => withTask(d, 'plain', null) } },
  { name: 'became a note while the question was open', id: 'plain', world: { answer: true, whileAsked: (d) => withTask(d, 'plain', (t) => ({ ...t, kind: 'note' }) as Task) } },
  { name: 'checked elsewhere while the question was open: reopened', id: 'plain', world: { answer: true, whileAsked: (d) => withTask(d, 'plain', (t) => ({ ...t, completed: true })) } },
  { name: 'a finished one reopened, alarm re-armed, pin kept', id: 'done', world: { pinOnDone: 'ask' } },
  { name: 'an alarm disarmed, its triage mark seen', id: 'alarmed', opts: { confirm: false } },
  { name: 'pinned, the card goes', id: 'pinned', opts: { confirm: false }, world: { pinOnDone: 'always' } },
  { name: 'pinned, the card stays', id: 'pinned', opts: { confirm: false }, world: { pinOnDone: 'never' } },
  { name: 'pinned, the person is asked after the write', id: 'pinned', opts: { confirm: false }, world: { pinOnDone: 'ask' } },
  { name: 'pinned, asked, the write failed', id: 'pinned', opts: { confirm: false }, world: { pinOnDone: 'ask', writeOk: false } },
  { name: 'the last open task of a coloured list', id: 'last-open', opts: { confirm: false } },
  { name: 'the last open task of a custom list', id: 'g-last', opts: { confirm: false } },
  { name: 'the last open task of a list with no colour', id: 'b-last', opts: { confirm: false, celebrate: true } },
  { name: 'the last open task, no cheer', id: 'last-open', opts: { confirm: false, celebrate: false } },
  { name: 'the write failed: no undo', id: 'last-open', opts: { confirm: false }, world: { writeOk: false } },
];

/** A small seeded generator, so the cheer's draw is the same on every play. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648; };
}

async function play(s: Scenario): Promise<unknown> {
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  const random = vi.spyOn(Math, 'random').mockImplementation(seeded(3));
  rec.journal = [];
  rec.world = { data: structuredClone(DATA), confirm: true, answer: false, pinOnDone: 'never', writeOk: true, ...s.world } satisfies World;
  try {
    await toggleComplete(s.id, s.opts);
    return { journal: rec.journal };
  } finally {
    now.mockRestore();
    random.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'todoActions.toggleComplete.golden.json');

describe('toggleComplete, pinned (golden)', () => {
  it('every scripted tick reads, asks and writes exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
