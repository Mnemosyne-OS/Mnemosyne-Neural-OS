// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesGraphData.test.ts — when the notes topology is (re)built.
 *
 * The trap this replaces: the map was rebuilt on every change of the file
 * list, from mount — four rebuilds of the whole topology at boot (measured
 * 2026-09-02, ~1.6 s of synchronous main-process work each), under the
 * cursor, for a view that was not even open. The rule now: once per set of
 * roots, once per ABSENCE of the person (OS idle), and on the resync button.
 * An idle probe that fails is an unknown, never "idle".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useNotesGraphData, IDLE_POLL_MS, IDLE_REFRESH_SECONDS, TOPOLOGY_RETRY_MS } from './useNotesGraphData';
import type { NoteFile } from './NotesAppTypes';

const w = window as unknown as { mnemo: Record<string, Record<string, unknown>> };

function install() {
  const getTopologyMap = vi.fn().mockResolvedValue({ success: true, nodes: [{ id: 1 }], links: [] });
  const onLinksProgress = vi.fn().mockReturnValue(() => {});
  const idleSeconds = vi.fn().mockResolvedValue({ success: true, seconds: 0 });
  w.mnemo = {
    ...w.mnemo,
    neural: { ...(w.mnemo?.neural ?? {}), getTopologyMap, onLinksProgress },
    system: { ...(w.mnemo?.system ?? {}), idleSeconds },
  };
  return { getTopologyMap, idleSeconds };
}

/** One idle poll tick, with the async probe settled. */
async function tick() {
  await act(async () => {
    vi.advanceTimersByTime(IDLE_POLL_MS);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useNotesGraphData — when the topology is built', () => {
  let saved: typeof w.mnemo;
  beforeEach(() => { saved = w.mnemo; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); w.mnemo = saved; });

  it('loads once per set of roots, named as the notes requester, and not again on a re-render', async () => {
    const { getTopologyMap } = install();
    const { result, rerender } = renderHook(({ dir }) => useNotesGraphData(dir), { initialProps: { dir: 'C:/notes' } });
    await act(async () => { await result.current.loadSemanticTopology(); });
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
    expect(getTopologyMap.mock.calls[0]![0]).toMatchObject({ pathRoots: ['C:/notes'] });
    expect(getTopologyMap.mock.calls[0]![0].requester).toMatch(/^notes#\d+$/);
    expect(getTopologyMap.mock.calls[0]![0]).not.toHaveProperty('fresh');
    // A re-render with the same roots changes nothing.
    rerender({ dir: 'C:/notes' });
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
  });

  it('asks NOTHING while the notes directory is unknown (the map of every vault nobody wanted)', async () => {
    const { getTopologyMap } = install();
    const { result, rerender } = renderHook(({ dir }) => useNotesGraphData(dir), {
      initialProps: { dir: null as string | null },
    });
    await act(async () => { await result.current.loadSemanticTopology(); });
    expect(getTopologyMap).not.toHaveBeenCalled();
    // The directory resolves: the real call, with roots.
    rerender({ dir: 'C:/notes' });
    await act(async () => { await result.current.loadSemanticTopology(); });
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
    expect(getTopologyMap.mock.calls[0]![0]).toMatchObject({ pathRoots: ['C:/notes'] });
  });

  it('two mounted surfaces carry two requesters, so neither supersedes the other', async () => {
    const { getTopologyMap } = install();
    const a = renderHook(() => useNotesGraphData('C:/notes'));
    const b = renderHook(() => useNotesGraphData('C:/notes'));
    await act(async () => { await a.result.current.loadSemanticTopology(); });
    await act(async () => { await b.result.current.loadSemanticTopology(); });
    const [ra, rb] = getTopologyMap.mock.calls.map(c => c[0].requester as string);
    expect(ra).toMatch(/^notes#\d+$/);
    expect(rb).toMatch(/^notes#\d+$/);
    expect(ra).not.toBe(rb);
  });

  it('rebuilds from disk ONCE per absence: idle past the threshold, then not again until the person came back', async () => {
    const { getTopologyMap, idleSeconds } = install();
    renderHook(() => useNotesGraphData('C:/notes'));
    // Active: nothing.
    idleSeconds.mockResolvedValue({ success: true, seconds: 5 });
    await tick();
    expect(getTopologyMap).not.toHaveBeenCalled();
    // Away: one fresh rebuild…
    idleSeconds.mockResolvedValue({ success: true, seconds: IDLE_REFRESH_SECONDS });
    await tick();
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
    expect(getTopologyMap.mock.calls[0]![0]).toMatchObject({ fresh: true });
    // …and not a second one while still away.
    idleSeconds.mockResolvedValue({ success: true, seconds: IDLE_REFRESH_SECONDS * 10 });
    await tick();
    await tick();
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
    // Back, then away again: another one.
    idleSeconds.mockResolvedValue({ success: true, seconds: 3 });
    await tick();
    idleSeconds.mockResolvedValue({ success: true, seconds: IDLE_REFRESH_SECONDS + 1 });
    await tick();
    expect(getTopologyMap).toHaveBeenCalledTimes(2);
  });

  it('an idle probe that fails is an unknown: no rebuild', async () => {
    const { getTopologyMap, idleSeconds } = install();
    renderHook(() => useNotesGraphData('C:/notes'));
    idleSeconds.mockResolvedValue({ success: false, error: 'no powerMonitor' });
    await tick();
    idleSeconds.mockRejectedValue(new Error('ipc down'));
    await tick();
    idleSeconds.mockResolvedValue({ success: true, seconds: Number.NaN });
    await tick();
    expect(getTopologyMap).not.toHaveBeenCalled();
  });

  it('the resync button rebuilds from disk, flags itself, and leaves the map state alone', async () => {
    const { getTopologyMap } = install();
    const { result } = renderHook(() => useNotesGraphData('C:/notes'));
    await act(async () => { await result.current.loadSemanticTopology(); });
    expect(result.current.semanticMapState).toBe('ready');
    act(() => { result.current.resyncTopology(); });
    expect(result.current.resyncing).toBe(true);
    // The resonance panel reads this state: a resync must not blank it.
    expect(result.current.semanticMapState).toBe('ready');
    expect(getTopologyMap).toHaveBeenCalledTimes(2);
    expect(getTopologyMap.mock.calls[1]![0]).toMatchObject({ fresh: true });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.resyncing).toBe(false);
    expect(result.current.semanticMapState).toBe('ready');
  });

  it('stops polling when unmounted', async () => {
    const { idleSeconds } = install();
    const { unmount } = renderHook(() => useNotesGraphData('C:/notes'));
    await tick();
    expect(idleSeconds).toHaveBeenCalledTimes(1);
    unmount();
    await tick();
    expect(idleSeconds).toHaveBeenCalledTimes(1);
  });

  it('an answer that arrives after unmount arms no retry', async () => {
    // Close the widget while the vaults are still mounting: the empty answer
    // used to schedule a retry the unmount cleanup had already run and could
    // not clear — up to ten more topology builds for a window that was gone.
    const { getTopologyMap } = install();
    let resolveLate!: (v: unknown) => void;
    getTopologyMap.mockImplementationOnce(() => new Promise(r => { resolveLate = r; }));
    const { result, unmount } = renderHook(() => useNotesGraphData('C:/notes'));
    let pending!: Promise<void>;
    act(() => { pending = result.current.loadSemanticTopology(); });
    unmount();
    await act(async () => { resolveLate({ success: true, nodes: [], links: [] }); await pending; });
    await act(async () => { vi.advanceTimersByTime(TOPOLOGY_RETRY_MS + 1); await Promise.resolve(); });
    expect(getTopologyMap).toHaveBeenCalledTimes(1);
  });

  it('an answer for the roots of a moment ago never overwrites the current map', async () => {
    const { getTopologyMap } = install();
    let resolveOld!: (v: unknown) => void;
    getTopologyMap.mockImplementationOnce(() => new Promise(r => { resolveOld = r; }));
    getTopologyMap.mockResolvedValueOnce({ success: true, nodes: [{ id: 'new' }], links: [] });
    const { result, rerender } = renderHook(({ dir }) => useNotesGraphData(dir), { initialProps: { dir: 'C:/old' } });
    let oldLoad!: Promise<void>;
    act(() => { oldLoad = result.current.loadSemanticTopology(); });
    rerender({ dir: 'C:/new' });
    await act(async () => { await result.current.loadSemanticTopology(); });
    expect(result.current.semanticTopology.nodes[0]?.id).toBe('new');

    await act(async () => { resolveOld({ success: true, nodes: [{ id: 'old' }], links: [] }); await oldLoad; });
    expect(result.current.semanticTopology.nodes[0]?.id).toBe('new');
  });
});

describe('scanAllBacklinks', () => {
  let saved: typeof w.mnemo;
  const note = (name: string): NoteFile => ({ name, path: `C:/notes/${name}`, isDirectory: false });
  beforeEach(() => { saved = w.mnemo; });
  afterEach(() => { w.mnemo = saved; });

  it('reads a few files at a time, never the whole corpus at once', async () => {
    install();
    const pending: Array<(v: unknown) => void> = [];
    const readFile = vi.fn(() => new Promise(r => { pending.push(r); }));
    w.mnemo = { ...w.mnemo, dialog: { ...(w.mnemo?.dialog ?? {}), readFile } };
    const { result } = renderHook(() => useNotesGraphData('C:/notes'));
    const files = Array.from({ length: 20 }, (_, i) => note(`n${i}.md`));

    let scan!: Promise<void>;
    act(() => { scan = result.current.scanAllBacklinks(files); });
    // `Promise.all` over the corpus fired all twenty at the IPC channel at once.
    expect(readFile).toHaveBeenCalledTimes(8);

    while (pending.length > 0) {
      const release = pending.splice(0);
      await act(async () => {
        for (const r of release) r({ success: true, content: '' });
        await Promise.resolve();
        await Promise.resolve();
      });
    }
    await act(async () => { await scan; });
    expect(readFile).toHaveBeenCalledTimes(20);
  });

  it('the newest scan wins, whatever order the reads come back in', async () => {
    install();
    const gates = new Map<string, (v: unknown) => void>();
    const readFile = vi.fn((p: string) => new Promise(r => { gates.set(p, r); }));
    w.mnemo = { ...w.mnemo, dialog: { ...(w.mnemo?.dialog ?? {}), readFile } };
    const { result } = renderHook(() => useNotesGraphData('C:/notes'));

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = result.current.scanAllBacklinks([note('a.md')]); });
    act(() => { second = result.current.scanAllBacklinks([note('b.md')]); });

    await act(async () => { gates.get('C:/notes/b.md')!({ success: true, content: 'see [[Target]]' }); await second; });
    expect(result.current.backlinksMap['target']).toEqual(['C:/notes/b.md']);

    // The OLDER scan lands last: its map (Other, no Target) must not replace
    // the newer one — that is how a link vanished right after being saved.
    await act(async () => { gates.get('C:/notes/a.md')!({ success: true, content: 'see [[Other]]' }); await first; });
    expect(result.current.backlinksMap['target']).toEqual(['C:/notes/b.md']);
    expect(result.current.backlinksMap['other']).toBeUndefined();
  });
  it("does not read again what the explorer crawl already read", async () => {
    install();
    const readFile = vi.fn(async () => ({ success: true, content: '' }));
    w.mnemo = { ...w.mnemo, dialog: { ...(w.mnemo?.dialog ?? {}), readFile } };
    const { result } = renderHook(() => useNotesGraphData('C:/notes'));
    const files = Array.from({ length: 20 }, (_, i) => note(`n${i}.md`));
    const known = Object.fromEntries(files.map(f => [f.path, 'see [[Target]]']));

    await act(async () => { await result.current.scanAllBacklinks(files, known); });

    // Twenty notes, twenty IPC round trips — for content the caller was holding.
    expect(readFile).not.toHaveBeenCalled();
    expect(result.current.backlinksMap['target']).toHaveLength(20);
  });

  it('still reads what it was NOT handed', async () => {
    install();
    const readFile = vi.fn(async () => ({ success: true, content: 'see [[Other]]' }));
    w.mnemo = { ...w.mnemo, dialog: { ...(w.mnemo?.dialog ?? {}), readFile } };
    const { result } = renderHook(() => useNotesGraphData('C:/notes'));
    const files = [note('cached.md'), note('deep.md')];

    await act(async () => {
      await result.current.scanAllBacklinks(files, { 'C:/notes/cached.md': 'see [[Target]]' });
    });

    // A crawl stops at its own ceilings (600 dirs, 1500 files): a listed note
    // it never reached is still read here, or its links would vanish.
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledWith('C:/notes/deep.md');
    expect(result.current.backlinksMap['target']).toEqual(['C:/notes/cached.md']);
    expect(result.current.backlinksMap['other']).toEqual(['C:/notes/deep.md']);
  });
});
