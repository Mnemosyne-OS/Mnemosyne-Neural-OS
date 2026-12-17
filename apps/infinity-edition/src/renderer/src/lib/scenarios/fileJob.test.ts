// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { runFileJob, groupBySubject, canUndoFiling, FILE_CHUNK, type FileJobDeps } from './fileJob';
import type { PlanRow } from './scenarioRun';

const row = (path: string, topic: string | null): PlanRow => ({ path, name: path.split('\\').pop() as string, topic, by: topic ? 'name' : null });
const DATE = new Date(2026, 9, 21, 19, 0);

function deps(over: Partial<FileJobDeps> = {}): FileJobDeps & { calls: Array<{ files: string[]; destDir: string; receiptId: string }> } {
  const calls: Array<{ files: string[]; destDir: string; receiptId: string }> = [];
  return {
    calls,
    ensureParent: async () => ({ id: 'cours', absolutePath: 'C:\\ws\\cours' }),
    ensureSubject: async (subject) => ({ folder: `D:\\Cours\\${subject}`, created: subject === 'chimie' }),
    move: async (files, destDir, receiptId) => {
      calls.push({ files, destDir, receiptId });
      return { success: true, data: { receiptId, moved: files.map(f => ({ from: f, to: `${destDir}\\x` })), left: [], cloud: 'checked' } };
    },
    newReceiptId: () => 'r1',
    ...over,
  };
}

describe('groupBySubject', () => {
  it('groups by subject in the order she sees them, « not placed » apart', () => {
    const g = groupBySubject([row('a', 'stats'), row('b', null), row('c', 'droit'), row('d', 'stats')]);
    expect([...g.bySubject]).toEqual([['stats', ['a', 'd']], ['droit', ['c']]]);
    expect(g.unplaced).toBe(1);
  });
});

describe('runFileJob', () => {
  it('🚨 moves each subject into its evening folder, under ONE receipt id chosen before the first chunk', async () => {
    const d = deps();
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats'), row('C:\\dl\\b.pdf', 'chimie'), row('C:\\dl\\c.pdf', null)], { date: DATE, deps: d });
    expect(d.calls.map(c => [c.destDir, c.receiptId])).toEqual([
      ['D:\\Cours\\stats\\2026-10-21', 'r1'],
      ['D:\\Cours\\chimie\\2026-10-21', 'r1'],
    ]);
    expect(res).toMatchObject({ receiptId: 'r1', created: ['chimie'], unplaced: 1, stopped: false, cloud: 'checked' });
    expect(res.moved.map(m => m.subject)).toEqual(['stats', 'chimie']);
    expect(canUndoFiling(res)).toBe(true);
  });

  it('🚨 a « not placed » file never moves, and no receipt is opened', async () => {
    const d = deps();
    const res = await runFileJob([row('C:\\dl\\c.pdf', null)], { date: DATE, deps: d });
    expect(d.calls).toEqual([]);
    expect(res).toMatchObject({ receiptId: null, unplaced: 1, moved: [] });
    expect(canUndoFiling(res)).toBe(false);
  });

  it('sends at most one chunk per call, and says how far it got', async () => {
    const d = deps();
    const rows = Array.from({ length: FILE_CHUNK + 3 }, (_, i) => row(`C:\\dl\\f${i}.pdf`, 'stats'));
    const seen: number[] = [];
    await runFileJob(rows, { date: DATE, deps: d, onProgress: p => seen.push(p.done) });
    expect(d.calls.map(c => c.files.length)).toEqual([FILE_CHUNK, 3]);
    expect(seen.at(-1)).toBe(FILE_CHUNK + 3);
  });

  it('🚨 stop is heard between two chunks: what moved stays moved, the rest stays where it was', async () => {
    const d = deps();
    let n = 0;
    const rows = [...Array.from({ length: FILE_CHUNK + 2 }, (_, i) => row(`C:\\dl\\f${i}.pdf`, 'stats')), row('C:\\dl\\z.pdf', 'droit')];
    const res = await runFileJob(rows, { date: DATE, deps: d, shouldStop: () => n++ >= 2 });
    expect(res.stopped).toBe(true);
    expect(res.moved).toHaveLength(FILE_CHUNK);
    expect(res.left.filter(l => l.reason === 'stopped').map(l => l.path)).toEqual(['C:\\dl\\f8.pdf', 'C:\\dl\\f9.pdf', 'C:\\dl\\z.pdf']);
  });

  it('a subject whose folder cannot be made keeps its files, named; the others go on', async () => {
    const d = deps({ ensureSubject: async (s) => { if (s === 'notes') throw new Error('READ_BY_ANOTHER:NOTES'); return { folder: `D:\\Cours\\${s}`, created: false }; } });
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'notes'), row('C:\\dl\\b.pdf', 'stats')], { date: DATE, deps: d });
    expect(res.subjectErrors).toEqual([{ subject: 'notes', error: 'READ_BY_ANOTHER:NOTES' }]);
    expect(res.left).toEqual([{ path: 'C:\\dl\\a.pdf', reason: 'subject-failed', error: 'READ_BY_ANOTHER:NOTES' }]);
    expect(res.moved.map(m => m.from)).toEqual(['C:\\dl\\b.pdf']);
  });

  it('no COURS vault possible: every file stays, every subject says why', async () => {
    const d = deps({ ensureParent: async () => { throw new Error('NO_WORKSPACE_ROOT'); } });
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats')], { date: DATE, deps: d });
    expect(res.left).toEqual([{ path: 'C:\\dl\\a.pdf', reason: 'subject-failed', error: 'NO_WORKSPACE_ROOT' }]);
    expect(d.calls).toEqual([]);
  });

  it('no chunk sent: no receipt to undo', async () => {
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats')], { date: DATE, deps: deps({ ensureSubject: async () => { throw new Error('x'); } }) });
    expect(res.receiptId).toBeNull();
    expect(canUndoFiling(res)).toBe(false);
  });

  it('🎭 a chunk refused by main: its files are named as left, never lost from the result', async () => {
    const move = vi.fn().mockResolvedValue({ success: false, error: 'DEST_NOT_WATCHED' });
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats')], { date: DATE, deps: deps({ move }) });
    expect(res.left).toEqual([{ path: 'C:\\dl\\a.pdf', reason: 'failed', error: 'DEST_NOT_WATCHED' }]);
    expect(canUndoFiling(res)).toBe(false);
  });

  it('🚨 a chunk past its deadline is « unknown », and the undo stays offered (main may have moved it)', async () => {
    const move = vi.fn().mockRejectedValue(new Error('scenario.filing.move timed out'));
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats')], { date: DATE, deps: deps({ move }) });
    expect(res.left).toEqual([{ path: 'C:\\dl\\a.pdf', reason: 'unknown', error: 'scenario.filing.move timed out' }]);
    expect(res.receiptId).toBe('r1');
    expect(canUndoFiling(res)).toBe(true);
  });

  it('🎭 RECEIPT_NOT_WRITTEN: what DID move is reported as moved and stays undoable', async () => {
    const move = vi.fn().mockResolvedValue({
      success: false, error: 'RECEIPT_NOT_WRITTEN',
      data: { receiptId: 'r1', moved: [{ from: 'C:\\dl\\a.pdf', to: 'D:\\x' }], left: [], cloud: 'checked' },
    });
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats'), row('C:\\dl\\b.pdf', 'stats')], { date: DATE, deps: deps({ move }) });
    expect(res.moved.map(m => m.from)).toEqual(['C:\\dl\\a.pdf']);
    expect(res.left).toEqual([{ path: 'C:\\dl\\b.pdf', reason: 'failed', error: 'RECEIPT_NOT_WRITTEN' }]);
    // Main wrote the move on the receipt before making it: the undo stays offered.
    expect(canUndoFiling(res)).toBe(true);
  });

  it('🎭 one unchecked chunk makes the evening unchecked', async () => {
    const move = vi.fn().mockResolvedValue({ success: true, data: { receiptId: 'r1', moved: [], left: [], cloud: 'unchecked' } });
    const res = await runFileJob([row('C:\\dl\\a.pdf', 'stats')], { date: DATE, deps: deps({ move }) });
    expect(res.cloud).toBe('unchecked');
  });
});
