// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * imagesWakeFill.test.ts — the missed image search waits for the engine and
 * never wakes it (field 2026-12-11).
 */
import { describe, it, expect, vi } from 'vitest';
import { waitThenSearch, WAKE_DEADLINE_MS, WAKE_POLL_MS, type WakeFillDeps, type ImagesWaking } from './imagesWakeFill';

const waking: ImagesWaking = { reason: 'warming', query: 'where is the emergency stop', workspaceIds: ['w-kx12'] };
const hit = { vault: 'DEMO_KX12', workspaceId: 'w-kx12', chronicleId: 5, fileName: 'image5.png', filePath: 'C:/x/image5.png', score: 0.15, width: 1, height: 1, thumbDataUrl: null };

/** A fake clock: sleep advances it, nothing really waits. */
function fakeDeps(statuses: Array<{ warm: boolean; indexRunning: boolean } | null>, search: WakeFillDeps['search']) {
  let t = 0;
  let i = 0;
  const deps: WakeFillDeps = {
    status: vi.fn(async () => statuses[Math.min(i++, statuses.length - 1)] ?? null),
    search: vi.fn(search),
    sleep: vi.fn(async (ms: number) => { t += ms; }),
    now: () => t,
  };
  return deps;
}

describe('waitThenSearch — wait for the engine, never wake it', () => {
  it('polls while the engine loads, then searches the SAME question on the SAME vaults once', async () => {
    const deps = fakeDeps(
      [{ warm: false, indexRunning: false }, { warm: false, indexRunning: false }, { warm: true, indexRunning: false }],
      async () => ({ state: 'searched', results: [hit], allPaths: ['C:/x/image5.png'] }),
    );
    const out = await waitThenSearch(waking, deps, () => false);
    expect(out).toEqual({ state: 'found', results: [hit], allPaths: ['C:/x/image5.png'] });
    expect(deps.search).toHaveBeenCalledTimes(1);
    expect(deps.search).toHaveBeenCalledWith({ query: 'where is the emergency stop', workspaceIds: ['w-kx12'] });
    expect(deps.status).toHaveBeenCalledTimes(3);
  });

  it('never searches while the engine is cold or an index pass runs (a cold search would load it)', async () => {
    const deps = fakeDeps([{ warm: false, indexRunning: false }, { warm: true, indexRunning: true }, null], async () => null);
    const out = await waitThenSearch(waking, deps, () => false);
    expect(out).toEqual({ state: 'gave-up' });
    expect(deps.search).not.toHaveBeenCalled();
  });

  it('gives up at the deadline, so the line never spins for ever', async () => {
    const deps = fakeDeps([{ warm: false, indexRunning: false }], async () => null);
    await waitThenSearch(waking, deps, () => false);
    expect((deps.status as ReturnType<typeof vi.fn>).mock.calls.length).toBe(Math.ceil(WAKE_DEADLINE_MS / WAKE_POLL_MS));
  });

  it('a search that finds nothing says so; one refused or absent gives up; a transient one keeps waiting', async () => {
    const warm = { warm: true, indexRunning: false };
    expect(await waitThenSearch(waking, fakeDeps([warm], async () => ({ state: 'searched', results: [], allPaths: [] })), () => false))
      .toEqual({ state: 'none' });
    expect(await waitThenSearch(waking, fakeDeps([warm], async () => ({ state: 'absent' })), () => false))
      .toEqual({ state: 'gave-up' });
    expect(await waitThenSearch(waking, fakeDeps([warm], async () => null), () => false))
      .toEqual({ state: 'gave-up' });
    let calls = 0;
    const flaky = fakeDeps([warm], async () => (++calls === 1 ? { state: 'transient' } : { state: 'searched', results: [hit], allPaths: [] }));
    expect((await waitThenSearch(waking, flaky, () => false)).state).toBe('found');
    expect(flaky.search).toHaveBeenCalledTimes(2);
  });

  it('stops when the answer is gone (conversation switched, chat closed)', async () => {
    let cancelled = false;
    const deps = fakeDeps([{ warm: false, indexRunning: false }], async () => null);
    (deps.sleep as ReturnType<typeof vi.fn>).mockImplementation(async () => { cancelled = true; });
    expect(await waitThenSearch(waking, deps, () => cancelled)).toEqual({ state: 'cancelled' });
    expect(deps.search).not.toHaveBeenCalled();
  });

  it('a question the search cannot take, or no vault to search, gives up without asking anything', async () => {
    const deps = fakeDeps([{ warm: true, indexRunning: false }], async () => null);
    expect(await waitThenSearch({ ...waking, query: 'x'.repeat(301) }, deps, () => false)).toEqual({ state: 'gave-up' });
    expect(await waitThenSearch({ ...waking, workspaceIds: [] }, deps, () => false)).toEqual({ state: 'gave-up' });
    expect(deps.status).not.toHaveBeenCalled();
  });
});
