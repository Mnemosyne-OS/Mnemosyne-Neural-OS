// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickBatch.test.ts — cloud together, local one at a time, released after each (doc 92 §32).
 *
 * The doors are fakes whose answers the test releases by hand: no picture is
 * drawn, nothing is billed, and the ORDER of calls is what is being asserted.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useQuickBatch, type QuickDoors, type QuickReply } from './useQuickBatch';
import type { QuickJob, QuickModel } from './quickBatch';

type Progress = Parameters<Parameters<QuickDoors['onProgress']>[0]>[0];

const model = (route: QuickModel['route'], id: string): QuickModel => ({
  key: `${route}|${id}`, route, id, label: id, method: 'generateContent', vendor: '', local: route === 'local',
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

/** A bridge whose every answer waits for the test, with a log of what was asked, in order. */
function fakeDoors() {
  const log: string[] = [];
  const pending = new Map<string, ReturnType<typeof deferred<QuickReply>>>();
  const listeners = new Set<(p: Progress) => void>();
  const unloads: Array<ReturnType<typeof deferred<unknown>>> = [];
  const doors: QuickDoors = {
    generateImage: vi.fn(req => {
      log.push(`draw ${req.model.id}${req.preview ? ' +preview' : ''}`);
      const d = deferred<QuickReply>();
      pending.set(req.model.id, d);
      return d.promise;
    }),
    onProgress: cb => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    unload: vi.fn(() => {
      log.push('unload');
      const d = deferred<unknown>();
      unloads.push(d);
      return d.promise;
    }),
  };
  const answer = async (id: string, ok = true) => {
    await act(async () => {
      pending.get(id)!.resolve(ok
        ? { success: true, data: { path: `C:/gen/${id}.png`, model: id } }
        : { success: false, error: 'BOOM' });
      await Promise.resolve();
    });
  };
  const release = async () => {
    await act(async () => {
      unloads.shift()!.resolve({ success: true });
      await Promise.resolve();
    });
  };
  const emit = (p: Progress) => act(() => { for (const l of listeners) l(p); });
  return { doors, log, answer, release, emit, listeners };
}

function setup() {
  const f = fakeDoors();
  const order: string[] = [];
  const addPlanes = vi.fn((_jobs: readonly QuickJob[]) => { order.push('planes'); });
  const land = vi.fn(async (_id: string, _res: QuickReply | null): Promise<boolean | void> => undefined);
  const dropPlane = vi.fn();
  const resetPlane = vi.fn();
  let n = 0;
  const hook = renderHook(() => useQuickBatch({
    addPlanes, land, dropPlane, resetPlane,
    newId: () => { n += 1; return `ab-${n}`; },
    doors: f.doors,
    now: () => 1000,
  }));
  return { ...f, hook, addPlanes, land, dropPlane, resetPlane, order };
}

/** Lets the chain's awaits run. */
const flush = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });

afterEach(() => { cleanup(); });

describe('useQuickBatch', () => {
  it('sends every cloud model at once, and puts the planes down first', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '1:1', [model('mnemo', 'flash'), model('openai', 'gpt')]); });
    // Both left before either answered: the cloud never waits on itself.
    expect(s.log).toEqual(['draw flash', 'draw gpt']);
    expect(s.addPlanes).toHaveBeenCalledTimes(1);
    expect(s.addPlanes.mock.calls[0]![0]).toHaveLength(2);
    expect(s.hook.result.current.jobs.map(j => j.stage)).toEqual(['drawing', 'drawing']);
    await s.answer('gpt');
    await s.answer('flash');
    expect(s.hook.result.current.jobs.map(j => j.stage)).toEqual(['done', 'done']);
    expect(s.land).toHaveBeenCalledTimes(2);
    // Nothing local ran, so nothing local is released.
    expect(s.doors.unload).not.toHaveBeenCalled();
  });

  it('draws local models one at a time, releasing each before the next loads', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview']);
    expect(s.hook.result.current.jobs.map(j => j.stage)).toEqual(['loading', 'queued']);
    await s.answer('sd15');
    await flush();
    // The first picture is in, and its model is being let go: still no second load.
    expect(s.log).toEqual(['draw sd15 +preview', 'unload']);
    expect(s.hook.result.current.jobs[0]).toMatchObject({ stage: 'done', released: false });
    await s.release();
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview']);
    expect(s.hook.result.current.jobs[0]!.released).toBe(true);
    await s.answer('nitro');
    await flush();
    await s.release();
    await flush();
    // Released after the LAST one too: an idle card holds no weights.
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview', 'unload']);
  });

  it('a failed local picture is released too, and the chain goes on', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    await s.answer('sd15', false);
    await flush();
    await s.release();
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview']);
    expect(s.hook.result.current.jobs[0]).toMatchObject({ stage: 'failed', error: 'BOOM' });
  });

  it('runs the cloud beside the local chain, not behind it', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('mnemo', 'flash')]); });
    await flush();
    expect(s.log).toContain('draw flash');
    expect(s.log).toContain('draw sd15 +preview');
  });

  it("gives each tile its own steps, and nobody else's", async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    const [first, second] = s.hook.result.current.jobs;
    s.emit({ kind: 'generate', pct: 40, stage: 'draw', jobId: first!.jobId, preview: 'data:image/jpeg;base64,AA' });
    // The chat's card and the near view draw on the same channel.
    s.emit({ kind: 'generate', pct: 90, stage: 'draw', jobId: 'chat-7' });
    s.emit({ kind: 'generate', pct: 90, stage: 'draw' });
    const now = s.hook.result.current.jobs;
    expect(now[0]).toMatchObject({ stage: 'drawing', pct: 40, preview: 'data:image/jpeg;base64,AA' });
    expect(now[1]).toMatchObject({ stage: 'queued', pct: null });
    expect(second!.jobId).not.toBe(first!.jobId);
  });

  it('takes a waiting job out of the queue: its plane goes, its model never loads', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    const waiting = s.hook.result.current.jobs[1]!;
    act(() => { s.hook.result.current.remove(waiting.jobId); });
    expect(s.dropPlane).toHaveBeenCalledWith(waiting.boardId);
    await s.answer('sd15');
    await flush();
    await s.release();
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload']);
  });

  it('never removes a job that is already drawing', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash')]); });
    act(() => { s.hook.result.current.remove(s.hook.result.current.jobs[0]!.jobId); });
    expect(s.dropPlane).not.toHaveBeenCalled();
    expect(s.hook.result.current.jobs).toHaveLength(1);
  });

  it('retries a failed cloud picture on its own plane', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash')]); });
    await s.answer('flash', false);
    const job = s.hook.result.current.jobs[0]!;
    expect(job.stage).toBe('failed');
    act(() => { s.hook.result.current.retry(job.jobId); });
    expect(s.resetPlane).toHaveBeenCalledWith(job.boardId);
    expect(s.log).toEqual(['draw flash', 'draw flash']);
  });

  it('refuses an empty prompt or no model, and sends nothing', () => {
    const s = setup();
    let n = -1;
    act(() => { n = s.hook.result.current.start('   ', '', [model('mnemo', 'flash')]); });
    expect(n).toBe(0);
    act(() => { n = s.hook.result.current.start('a fox', '', []); });
    expect(n).toBe(0);
    expect(s.log).toEqual([]);
    expect(s.addPlanes).not.toHaveBeenCalled();
  });

  it('stops listening when the studio closes', () => {
    const s = setup();
    expect(s.listeners.size).toBe(1);
    s.hook.unmount();
    expect(s.listeners.size).toBe(0);
  });

  it('draws a finished picture again onto a NEW plane beside it, the first one kept', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '1:1', [model('mnemo', 'flash'), model('openai', 'gpt')]); });
    await s.answer('flash');
    await s.answer('gpt');
    const first = s.hook.result.current.jobs[0]!;
    act(() => { s.hook.result.current.again(first.jobId); });
    const jobs = s.hook.result.current.jobs;
    // Inserted right after the picture it comes from, the first one untouched.
    expect(jobs).toHaveLength(3);
    expect(jobs[0]).toMatchObject({ jobId: first.jobId, stage: 'done' });
    expect(jobs[1]).toMatchObject({ parentId: first.boardId, stage: 'drawing', prompt: 'a fox', aspect: '1:1' });
    expect(jobs[1]!.boardId).not.toBe(first.boardId);
    // Its plane went down before its call left, as for a batch.
    const placed = s.addPlanes.mock.lastCall![0];
    expect(placed.map(j => j.boardId)).toEqual([jobs[1]!.boardId]);
    expect(s.log).toEqual(['draw flash', 'draw gpt', 'draw flash']);
  });

  it('a local picture drawn again waits its turn in the chain', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15')]); });
    await flush();
    await s.answer('sd15');
    await flush();
    await s.release();
    await flush();
    act(() => { s.hook.result.current.again(s.hook.result.current.jobs[0]!.jobId); });
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw sd15 +preview']);
  });

  it('never draws again a picture that is still coming', () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash')]); });
    act(() => { s.hook.result.current.again(s.hook.result.current.jobs[0]!.jobId); });
    expect(s.log).toEqual(['draw flash']);
  });

  it('a local picture drawn again WHILE another local one draws waits, then is released like the others', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    await s.answer('sd15');
    await flush();
    await s.release();
    await flush();
    // nitro is drawing now; sd15 is done. Draw sd15 again.
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview']);
    act(() => { s.hook.result.current.again(s.hook.result.current.jobs[0]!.jobId); });
    await flush();
    // Behind nitro, never beside it: one pipeline on the card at a time.
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview']);
    expect(s.hook.result.current.jobs[1]).toMatchObject({ stage: 'queued' });
    await s.answer('nitro');
    await flush();
    await s.release();
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload', 'draw nitro +preview', 'unload', 'draw sd15 +preview']);
  });

  it('a call that throws becomes a failed tile, never a tile stuck drawing', async () => {
    const s = setup();
    (s.doors.generateImage as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => { throw new Error('IPC_GONE'); });
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash')]); });
    await flush();
    expect(s.hook.result.current.jobs[0]).toMatchObject({ stage: 'failed', error: 'IPC_GONE' });
    expect(s.land).toHaveBeenCalledWith(expect.any(String), { success: false, error: 'IPC_GONE' });
  });

  it('a picture drawn but unreadable on its plane is a failed tile, as its plane is', async () => {
    const s = setup();
    s.land.mockResolvedValueOnce(false as never);
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash')]); });
    await s.answer('flash');
    await flush();
    expect(s.hook.result.current.jobs[0]).toMatchObject({ stage: 'failed', error: 'NO_IMAGE_RETURNED' });
  });

  it('a closed studio starts no further local picture', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('local', 'sd15'), model('local', 'nitro')]); });
    await flush();
    s.hook.unmount();
    await s.answer('sd15');
    await flush();
    await s.release();
    await flush();
    expect(s.log).toEqual(['draw sd15 +preview', 'unload']);
  });

  it('dismisses one finished tile, and only a finished one', async () => {
    const s = setup();
    act(() => { s.hook.result.current.start('a fox', '', [model('mnemo', 'flash'), model('openai', 'gpt')]); });
    await s.answer('flash');
    const [done, running] = s.hook.result.current.jobs;
    act(() => { s.hook.result.current.dismiss(running!.jobId); });
    expect(s.hook.result.current.jobs).toHaveLength(2);
    act(() => { s.hook.result.current.dismiss(done!.jobId); });
    expect(s.hook.result.current.jobs.map(j => j.jobId)).toEqual([running!.jobId]);
  });
});
