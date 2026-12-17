// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * sanitizeCard, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader of an untrusted payload: each scenario is one raw card, with
 * every field given right, wrong-typed, empty, over its cap, or absent. The
 * record is the card it returns AND its key order (the order a spread lays
 * the optional blocks down in is part of the shape).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { sanitizeCard } from './cockpitModel';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const long = (n: number, c = 'x') => c.repeat(n);

const FULL = {
  id: '  card-1  ', title: '  A   title\nwith   spaces ',
  mark: { label: 'ab', tint: '#a1B2c3', svg: 'M0 0 L10 10 Z' },
  status: 'running', seenAt: '2026-12-11T10:00:00Z',
  lines: ['one', '', 42, '  two  ', 'three', 'four', 'five'],
  meter: { done: 3, total: 10, blocks: 30 },
  meeting: { eventId: 'ev1', startAt: 1_700_000_000_000, people: [{ name: 'Ann', email: ' ANN@x.io ' }, { email: 'bad' }, null, { name: 'Bo' }], askTopic: true },
  live: { sessionId: 'rec-1', topics: ['a', 'a', 'b', 7] },
  journal: { day: '2026-12-11' },
  tone: 'alert', state: 'waiting', pendingMail: 2.7, tree: '  C:/repo  ',
  actions: [{ id: 'once', tone: 'primary' }, { id: 'once', tone: 'danger' }, { id: 'nope' }, null, 'x', { id: 'deny', tone: 'loud' }, { id: 'Show' }],
  declaredBy: 'agent', attention: true,
  stats: { startedAt: '2026-12-11T09:00:00Z', lastAt: 'not a date', files: 3.9, filesCapped: true, subagents: -1, transcript: ' t.jsonl ', documents: ['a.md', 'b.pdf', 'a.md', 7] },
  subject: 'subject', deadlineAt: '2026-12-11T11:00:00Z', replyable: true, snapshot: true,
};

interface Scenario { name: string; raw: unknown }

const SCENARIOS: Scenario[] = [
  { name: 'null', raw: null },
  { name: 'a string', raw: 'card' },
  { name: 'a number', raw: 7 },
  { name: 'no id', raw: { title: 't' } },
  { name: 'an id of blanks', raw: { id: '   ', title: 't' } },
  { name: 'no title', raw: { id: 'x' } },
  { name: 'a numeric title', raw: { id: 'x', title: 5 } },
  { name: 'the bare minimum', raw: { id: 'x', title: 't' } },
  { name: 'every field right', raw: FULL },
  { name: 'an id and a title past their caps', raw: { id: long(250), title: long(130, 'y'), status: long(170, 'z'), subject: long(210), declaredBy: long(90) } },
  { name: 'a mark that is a string', raw: { id: 'x', title: 't', mark: 'AB' } },
  { name: 'a mark with no label', raw: { id: 'x', title: 't', mark: { tint: '#fff' } } },
  { name: 'a mark with a bad tint and a smuggled svg', raw: { id: 'x', title: 't', mark: { label: 'longer', tint: 'red', svg: 'M0 0 <script>' } } },
  { name: 'a mark with a numeric tint and no svg', raw: { id: 'x', title: 't', mark: { label: 'q', tint: 3 } } },
  { name: 'an unreadable seenAt and a snapshot without it', raw: { id: 'x', title: 't', seenAt: 'yesterday', snapshot: true } },
  { name: 'a numeric seenAt', raw: { id: 'x', title: 't', seenAt: 1_700_000_000_000 } },
  { name: 'lines that are not a list', raw: { id: 'x', title: 't', lines: 'one' } },
  { name: 'exactly four lines then more', raw: { id: 'x', title: 't', lines: ['1', '2', '3', '4', '5', long(90)] } },
  { name: 'a long line', raw: { id: 'x', title: 't', lines: [long(90)] } },
  { name: 'every block wrong', raw: { id: 'x', title: 't', meter: { done: 5, total: 2 }, meeting: { eventId: 'e' }, live: { topics: ['a'] }, journal: { day: '11/12/2026' } } },
  { name: 'blocks of the wrong type', raw: { id: 'x', title: 't', meter: 'full', meeting: 3, live: true, journal: null } },
  { name: 'tone and state unknown', raw: { id: 'x', title: 't', tone: 'shiny', state: 'thinking' } },
  { name: 'tone and state of the wrong type', raw: { id: 'x', title: 't', tone: 1, state: {} } },
  { name: 'pendingMail negative', raw: { id: 'x', title: 't', pendingMail: -1 } },
  { name: 'pendingMail infinite', raw: { id: 'x', title: 't', pendingMail: Infinity } },
  { name: 'pendingMail a string', raw: { id: 'x', title: 't', pendingMail: '3' } },
  { name: 'pendingMail zero', raw: { id: 'x', title: 't', pendingMail: 0 } },
  { name: 'a blank tree and a numeric tree', raw: { id: 'x', title: 't', tree: '   ' } },
  { name: 'a numeric tree', raw: { id: 'x', title: 't', tree: 4 } },
  { name: 'actions that are not a list', raw: { id: 'x', title: 't', actions: { id: 'once' } } },
  {
    name: 'more actions than the cap',
    raw: { id: 'x', title: 't', actions: ['once', 'session', 'always', 'deny', 'place', 'dismiss', 'show', 'stop'].map(id => ({ id, tone: 'default' })) },
  },
  { name: 'an action id with a bad shape', raw: { id: 'x', title: 't', actions: [{ id: 5 }, { id: '' }] } },
  { name: 'attention and replyable not exactly true', raw: { id: 'x', title: 't', attention: 'yes', replyable: 1, snapshot: 'true' } },
  { name: 'stats that are empty', raw: { id: 'x', title: 't', stats: { filesCapped: false } } },
  { name: 'stats that are a string', raw: { id: 'x', title: 't', stats: 'lots' } },
  { name: 'a deadline that is not a date', raw: { id: 'x', title: 't', deadlineAt: 'soon' } },
  { name: 'a meeting with no people list and a live with no topics', raw: { id: 'x', title: 't', meeting: { eventId: 'e', startAt: 5 }, live: { sessionId: 's' } } },
  { name: 'a meter with no blocks asked and one with too few', raw: { id: 'x', title: 't', meter: { done: 0, total: 1, blocks: 1 } } },
];

function play(s: Scenario): unknown {
  const card = sanitizeCard(s.raw);
  return { card, keys: card ? Object.keys(card) : null };
}

const GOLDEN = join(__dirname, 'cockpitModel.sanitizeCard.golden.json');

describe('sanitizeCard, pinned (golden)', () => {
  it('every raw card reads exactly as it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
