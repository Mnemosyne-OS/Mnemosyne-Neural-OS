// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * batchModel.test — a batch sits where it happened, a session whose batch is
 * unknown stays visible, and the line never sums what it did not measure.
 */
import { describe, it, expect } from 'vitest';
import {
  batchStats, dragIdsFor, folderOf, groupSessions, idsThatMove, queueItemFor, queueProgress, sessionsIn,
} from './batchModel';

const s = (id: string, over: Partial<RecordingSession> = {}): RecordingSession => ({
  id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:00:00.000Z', systemAudio: false,
  tracks: { solo: { file: 'audio.wav', bytes: 1000, durationMs: 60_000 } }, dir: `/r/${id}`, ...over,
});
const b = (id: string): RecorderBatch => ({ id, createdAt: '2026-10-21T09:00:00.000Z' });
const item = (sessionId: string, state: RecorderQueueItem['state'], over: Partial<RecorderQueueItem> = {}): RecorderQueueItem =>
  ({ sessionId, modelId: 'm', state, plannedMs: 60_000, ...over });
const queue = (items: RecorderQueueItem[]): RecorderQueueState =>
  ({ items, startedAt: '2026-10-21T12:00:00.000Z', stopping: false });

describe('groupSessions', () => {
  it('folds a batch into one row placed where its newest file is', () => {
    const rows = groupSessions(
      [s('new'), s('b2', { batch: 'B', imported: { name: 'x 2.wav' } }), s('mid'), s('b10', { batch: 'B', imported: { name: 'x 10.wav' } })],
      [b('B')],
    );
    expect(rows.map(r => (r.kind === 'session' ? r.session.id : `batch:${r.batch.id}`))).toEqual(['new', 'batch:B', 'mid']);
  });

  it('orders a batch by its original file names, naturally', () => {
    const rows = groupSessions(
      [s('c', { batch: 'B', imported: { name: 'take 10.wav' } }), s('a', { batch: 'B', imported: { name: 'take 2.wav' } })],
      [b('B')],
    );
    const batch = rows[0]!;
    expect(batch.kind === 'batch' && batch.sessions.map(x => x.id)).toEqual(['a', 'c']);
  });

  it('🎭 lists a session whose batch is unknown on its own, never hides it', () => {
    const rows = groupSessions([s('lost', { batch: 'gone' })], []);
    expect(rows).toEqual([{ kind: 'session', session: s('lost', { batch: 'gone' }) }]);
  });
  it('🚨 shows an EMPTY folder, at the top, newest first — a folder made by hand must not vanish', () => {
    const older = { id: 'E1', createdAt: '2026-10-22T09:00:00.000Z' };
    const newer = { id: 'E2', createdAt: '2026-10-23T09:00:00.000Z' };
    const rows = groupSessions([s('a'), s('b1', { batch: 'B' })], [older, b('B'), newer]);
    expect(rows.map(r => (r.kind === 'session' ? r.session.id : `batch:${r.batch.id}`)))
      .toEqual(['batch:E2', 'batch:E1', 'a', 'batch:B']);
  });
});

describe('folders (doc 112 §18)', () => {
  const known = new Set(['F']);

  it('🎭 a dead folder id counts as no folder, the same rule as the list', () => {
    expect(folderOf(s('a', { batch: 'gone' }), known)).toBeNull();
    expect(folderOf(s('a', { batch: 'F' }), known)).toBe('F');
  });

  it('splits the library into a folder and what is outside every folder', () => {
    const all = [s('in', { batch: 'F' }), s('out'), s('lost', { batch: 'gone' })];
    expect(sessionsIn(all, 'F', known).map(x => x.id)).toEqual(['in']);
    expect(sessionsIn(all, null, known).map(x => x.id)).toEqual(['out', 'lost']);
  });

  it('a selected recording carries the selection; an unselected one travels alone', () => {
    expect(dragIdsFor('a', new Set(['a', 'b']))).toEqual(['a', 'b']);
    expect(dragIdsFor('c', new Set(['a', 'b']))).toEqual(['c']);
    expect(dragIdsFor('a', new Set(['a']))).toEqual(['a']);
  });

  it('a drop on the folder a recording is already in moves nothing, and a broken one never moves', () => {
    const all = [s('in', { batch: 'F' }), s('out'), s('bad', { broken: true })];
    expect(idsThatMove(['in', 'out', 'bad', 'nope'], all, 'F', known)).toEqual(['out']);
    expect(idsThatMove(['in', 'out'], all, null, known)).toEqual(['in']);
  });
});

describe('batchStats', () => {
  it('counts what is transcribed and offers the rest, never a broken one', () => {
    const st = batchStats([s('a', { transcript: true }), s('b'), s('c', { broken: true })]);
    expect(st).toMatchObject({ files: 3, transcribed: 1, remaining: ['b'] });
  });

  it('sums lengths and sizes', () => {
    expect(batchStats([s('a'), s('b')])).toMatchObject({ durationMs: 120_000, bytes: 2000 });
  });

  it('🎭 says « unknown » rather than a partial sum when ONE length is missing', () => {
    expect(batchStats([s('a'), s('b', { tracks: {} })])).toMatchObject({ durationMs: null, bytes: null });
  });
});

describe('queueProgress', () => {
  it('counts what is left in AUDIO, the running file minus what is done of it', () => {
    const p = queueProgress(
      queue([item('a', 'done'), item('b', 'running'), item('c', 'waiting')]),
      { sessionId: 'b', doneMs: 20_000 },
    );
    expect(p).toMatchObject({ position: 2, total: 3, done: 1, remainingMs: 40_000 + 60_000 });
  });

  it('🎭 has no remainder as soon as one file left has an unmeasured length', () => {
    const p = queueProgress(queue([item('a', 'running'), item('b', 'waiting', { plannedMs: null })]), null);
    expect(p.remainingMs).toBeNull();
  });

  it('counts failures, stops and transcripts that were not filed', () => {
    const p = queueProgress(queue([
      item('a', 'done', { fileError: 'NO_TARGET' }), item('b', 'failed', { error: 'NO_AUDIO' }), item('c', 'stopped'),
    ]), null);
    expect(p).toMatchObject({ position: null, done: 1, failed: 1, stopped: 1, unfiled: 1, remainingMs: 0 });
  });
});

describe('queueItemFor', () => {
  it('answers the latest entry for a session, or null', () => {
    const q = queue([item('a', 'failed'), item('a', 'waiting')]);
    expect(queueItemFor(q, 'a')!.state).toBe('waiting');
    expect(queueItemFor(q, 'zz')).toBeNull();
    expect(queueItemFor(null, 'a')).toBeNull();
  });
});
