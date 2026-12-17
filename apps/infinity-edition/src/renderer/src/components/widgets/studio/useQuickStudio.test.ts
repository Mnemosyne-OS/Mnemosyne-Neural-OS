// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQuickStudio.test.ts — what a far-view delete does to the board, the file
 * and the history (doc 92 §33-§34), behind the dialog.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import type { SetStateAction } from 'react';
import { useQuickStudio, type UseQuickStudioOptions } from './useQuickStudio';
import type { QuickDoors } from './useQuickBatch';
import type { Artboard } from './studioBoardStore';

const ROUTES = [{ route: 'gemini' as const, available: true, models: [{ id: 'flash', label: 'Flash', method: 'generateContent' as const }] }];

function setup(shared = false, infer?: (req: unknown) => Promise<unknown>) {
  let boards: Artboard[] = [];
  const doors: QuickDoors = {
    generateImage: vi.fn(async req => ({ success: true, data: { path: `C:/gen/${req.model.id}.png`, model: req.model.id } })),
    onProgress: () => () => {},
    unload: vi.fn(async () => ({ success: true })),
  };
  const opts = {
    removePlanes: vi.fn(),
    purgeHistory: vi.fn(),
    pathShared: vi.fn(() => shared),
    discardFile: vi.fn(async () => ({ success: true })),
  };
  const hook = renderHook((p: { boards: Artboard[] }) => useQuickStudio({
    routes: ROUTES, aspect: '', boards: p.boards,
    setBoards: (next: SetStateAction<Artboard[]>) => { boards = typeof next === 'function' ? next(boards) : next; },
    land: async (id, res) => {
      boards = boards.map(b => (b.id === id ? { ...b, path: res?.data?.path ?? null, status: 'ready' } : b));
      return true;
    },
    patch: () => {},
    eye: () => ({ x: 0, y: 0 }),
    errorText: c => c,
    t: k => k,
    fallback: { route: 'gemini', modelId: 'flash' },
    doors,
    ...opts,
    ...(infer ? { infer } : {}),
  } as UseQuickStudioOptions), { initialProps: { boards } });
  const sync = () => hook.rerender({ boards });
  return { hook, opts, sync, boardsNow: () => boards };
}

/** One picture drawn from afar, landed, the hook seeing its plane. */
async function onePicture(s: ReturnType<typeof setup>): Promise<string> {
  act(() => { s.hook.result.current.setPrompt('a moon'); });
  await act(async () => { s.hook.result.current.generate(); await Promise.resolve(); await Promise.resolve(); });
  s.sync();
  const job = s.hook.result.current.batch.jobs[0]!;
  expect(job.stage).toBe('done');
  return job.jobId;
}

afterEach(() => { cleanup(); });

describe('useQuickStudio — « improve my prompt » refused', () => {
  async function assistWith(reply: unknown) {
    const s = setup(false, async () => reply);
    act(() => { s.hook.result.current.setPrompt('a moon'); });
    await act(async () => { await s.hook.result.current.assist(); });
    return s.hook.result.current.assistError;
  }

  it.each([
    ['no_account', 'no_account'],
    ['CLOUD_CREDITS_EXHAUSTED', 'exhausted'],
  ] as const)('%s: the failure carries the credit reason, read from the raw code', async (errorCode, reason) => {
    const failure = await assistWith({ success: false, error: 'a sentence', errorCode });
    expect(failure?.text).toContain('imageStudio.quick.assistFailed');
    expect(failure?.credit).toBe(reason);
  });

  it('another refusal carries none', async () => {
    const failure = await assistWith({ success: false, error: 'bad key', errorCode: 'CLOUD_AUTH_FAILED' });
    expect(failure?.text).toContain('imageStudio.quick.assistFailed');
    expect(failure?.credit).toBe(null);
  });
});

describe('useQuickStudio — deleting from afar', () => {
  it('"off the board" is the studio\'s own undoable removal, files KEPT', async () => {
    const s = setup();
    const jobId = await onePicture(s);
    let err: string | null = 'x';
    await act(async () => { err = await s.hook.result.current.removePicture(jobId, 'plan'); });
    expect(err).toBeNull();
    expect(s.opts.removePlanes).toHaveBeenCalledWith([expect.any(String)], true);
    expect(s.opts.discardFile).not.toHaveBeenCalled();
    expect(s.opts.purgeHistory).not.toHaveBeenCalled();
  });

  it('"delete completely" erases the file, then strikes the plane from the history', async () => {
    const s = setup();
    const jobId = await onePicture(s);
    const boardId = s.hook.result.current.batch.jobs[0]!.boardId;
    await act(async () => { await s.hook.result.current.removePicture(jobId, 'disk'); });
    expect(s.opts.discardFile).toHaveBeenCalledWith('C:/gen/flash.png');
    expect(s.opts.purgeHistory).toHaveBeenCalledWith(boardId);
    expect(s.boardsNow().some(b => b.id === boardId)).toBe(false);
    expect(s.opts.removePlanes).not.toHaveBeenCalled();
  });

  it('a file another plane shows is refused behind the dialog too: nothing erased, nothing removed', async () => {
    const s = setup(true);
    const jobId = await onePicture(s);
    let err: string | null = null;
    await act(async () => { err = await s.hook.result.current.removePicture(jobId, 'disk'); });
    expect(err).toBe('FILE_SHARED');
    expect(s.opts.discardFile).not.toHaveBeenCalled();
    expect(s.opts.purgeHistory).not.toHaveBeenCalled();
    expect(s.hook.result.current.batch.jobs).toHaveLength(1);
  });

  it('an erase that throws keeps the picture and says why', async () => {
    const s = setup();
    s.opts.discardFile.mockRejectedValueOnce(new Error('EBUSY'));
    const jobId = await onePicture(s);
    let err: string | null = null;
    await act(async () => { err = await s.hook.result.current.removePicture(jobId, 'disk'); });
    expect(err).toBe('EBUSY');
    expect(s.opts.purgeHistory).not.toHaveBeenCalled();
    expect(s.hook.result.current.batch.jobs).toHaveLength(1);
  });
});
