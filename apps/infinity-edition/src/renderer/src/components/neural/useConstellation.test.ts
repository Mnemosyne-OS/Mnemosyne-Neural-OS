// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConstellation — when the 2D arrangement runs, and what it leaves behind.
 * The layout itself is tested in constellationLayout.test.ts; this file holds
 * the schedule: settle, run in slices, stop, reframe only an untouched camera.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
const reliefCalls: { x: number; y: number }[][] = [];
vi.mock('./reliefField', () => ({
  buildRelief: (points: { x: number; y: number }[]) => { reliefCalls.push(points); return null; },
}));
import { useConstellation, populationKey, drawnKey, SETTLE_MS, RELIEF_CHECK_MS, type ConstellationInputs } from './useConstellation';
import type { GraphLink, GraphNode } from './neuralTypes';

function node(id: number, vaultId = 'A'): GraphNode {
  return { id, label: `n${id}`, spineType: 'NOTE', vectorDim: 'local', vaultId, vaultName: vaultId, degree: 1, x: 999, y: 999, z: 50, vx: 0, vy: 0, vz: 0 };
}
function link(source: number, target: number): GraphLink {
  return { source, target, weight: 0.9, flowOffset: 0, interVault: false };
}

let rafQueue: FrameRequestCallback[] = [];
function flushFrames(max = 2000) {
  for (let i = 0; i < max && rafQueue.length > 0; i++) {
    const q = rafQueue; rafQueue = [];
    act(() => { for (const cb of q) cb(performance.now()); });
  }
}

function inputs(over: Partial<ConstellationInputs> = {}): ConstellationInputs {
  const nodes = Array.from({ length: 12 }, (_, i) => node(i + 1, i < 6 ? 'A' : 'B'));
  const links = [link(1, 2), link(2, 3), link(7, 8), link(8, 9), link(3, 7)];
  return {
    active: true, ready: true,
    nodesRef: { current: nodes }, linksRef: { current: links },
    nodeCount: nodes.length, linkCount: links.length,
    reliefOn: false, reliefColor: '#5aa9ff',
    transformRef: { current: { x: 0, y: 0, scale: 1 } },
    autoFitDoneRef: { current: true },
    drawnRef: { current: null },
    ...over,
  };
}

describe('useConstellation', () => {
  // Only these two spies are restored: `vi.restoreAllMocks()` would also strip
  // the shared mocks of src/test/setup.ts (see NeuralGraph.atlas.test.tsx).
  let raf: { mockRestore: () => void };
  let caf: { mockRestore: () => void };
  beforeEach(() => {
    vi.useFakeTimers();
    rafQueue = [];
    raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { rafQueue.push(cb); return rafQueue.length; });
    caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { rafQueue = []; });
  });
  afterEach(() => { vi.useRealTimers(); raf.mockRestore(); caf.mockRestore(); });

  it('waits for the stream to settle, then arranges the nodes flat and stops', () => {
    const inp = inputs();
    const { result } = renderHook(() => useConstellation(inp));
    expect(inp.nodesRef.current[0]!.z).toBe(50); // nothing before the settle delay
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    expect(result.current.forming).toBe(0);
    flushFrames();
    expect(result.current.forming).toBeNull();
    expect(inp.nodesRef.current.every((n) => n.z === 0 && Math.abs(n.x) < 1000)).toBe(true);
    expect(rafQueue).toHaveLength(0); // it stopped: nothing moves on its own
  });

  it('reframes the camera at the end only when nobody moved it while it formed', () => {
    const untouched = inputs();
    renderHook(() => useConstellation(untouched));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    expect(untouched.autoFitDoneRef.current).toBe(false);

    const moved = inputs();
    renderHook(() => useConstellation(moved));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    moved.transformRef.current = { x: 40, y: 0, scale: 1 };
    flushFrames();
    expect(moved.autoFitDoneRef.current).toBe(true);
  });

  it('does not arrange again for the same population', () => {
    const inp = inputs();
    const { rerender } = renderHook((p: ConstellationInputs) => useConstellation(p), { initialProps: inp });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    const first = inp.nodesRef.current.map((n) => [n.x, n.y]);
    // Something moved a node (a gesture, say). The trigger fires (a count
    // moved — a stream batch that brought nothing new, say) on the SAME population.
    inp.nodesRef.current[0]!.x = 12345;
    rerender({ ...inp, nodeCount: inp.nodeCount + 1 });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    expect(inp.nodesRef.current[0]!.x).toBe(12345);
    expect(inp.nodesRef.current.slice(1).map((n) => [n.x, n.y])).toEqual(first.slice(1));
  });

  it('arranges again when the population changes', () => {
    const inp = inputs();
    const { rerender } = renderHook((p: ConstellationInputs) => useConstellation(p), { initialProps: inp });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    const added = node(13, 'B');
    inp.nodesRef.current = [...inp.nodesRef.current, added];
    inp.linksRef.current = [...inp.linksRef.current, link(13, 8)];
    rerender({ ...inp, nodeCount: 13, linkCount: 6 });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    expect(added.z).toBe(0);
  });

  it('does nothing outside the 2D view, and stops a layout cut off by leaving it', () => {
    const off = inputs({ active: false });
    renderHook(() => useConstellation(off));
    act(() => { vi.advanceTimersByTime(SETTLE_MS * 2); });
    expect(off.nodesRef.current[0]!.z).toBe(50);

    const inp = inputs();
    const { rerender } = renderHook((p: ConstellationInputs) => useConstellation(p), { initialProps: inp });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    rerender({ ...inp, active: false });
    expect(rafQueue).toHaveLength(0);
  });

  it('builds the relief from the nodes the frame DREW, not from every node it placed', () => {
    const inp = inputs({ reliefOn: true });
    renderHook(() => useConstellation(inp));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    // Frames run while it forms: the frame drew only the first four (the rest:
    // a hidden spine, say).
    inp.drawnRef.current = inp.nodesRef.current.slice(0, 4).map((n) => ({ n }));
    flushFrames();
    const last = reliefCalls[reliefCalls.length - 1]!;
    expect(last).toHaveLength(4);
  });

  it('rebuilds the relief when the drawn population changes, without arranging again', () => {
    const inp = inputs({ reliefOn: true });
    inp.drawnRef.current = inp.nodesRef.current.map((n) => ({ n }));
    renderHook(() => useConstellation(inp));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    const placed = inp.nodesRef.current.map((n) => [n.x, n.y]);
    const before = reliefCalls.length;
    // A vault is muted: the frame now draws six.
    inp.drawnRef.current = inp.nodesRef.current.slice(0, 6).map((n) => ({ n }));
    act(() => { vi.advanceTimersByTime(RELIEF_CHECK_MS); });
    expect(reliefCalls.length).toBe(before + 1);
    expect(reliefCalls[reliefCalls.length - 1]).toHaveLength(6);
    // Nobody moved: hiding a vault does not rearrange the others.
    expect(inp.nodesRef.current.map((n) => [n.x, n.y])).toEqual(placed);
    // And nothing more while nothing changes.
    act(() => { vi.advanceTimersByTime(RELIEF_CHECK_MS * 3); });
    expect(reliefCalls.length).toBe(before + 1);
  });

  it('leaves no relief when the frame drew nothing (every vault hidden)', () => {
    const inp = inputs({ reliefOn: true });
    inp.drawnRef.current = inp.nodesRef.current.map((n) => ({ n }));
    renderHook(() => useConstellation(inp));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    // Everything is hidden: the frame now draws nothing.
    inp.drawnRef.current = [];
    act(() => { vi.advanceTimersByTime(RELIEF_CHECK_MS); });
    expect(reliefCalls[reliefCalls.length - 1]).toEqual([]);
  });

  it('builds the first relief of a new population from the layout, not from the last frame of the old one', () => {
    const inp = inputs({ reliefOn: true });
    // A stale list from a previous population: two nodes the new layout does not have.
    inp.drawnRef.current = [{ n: node(90) }, { n: node(91) }];
    renderHook(() => useConstellation(inp));
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    expect(reliefCalls[reliefCalls.length - 1]).toHaveLength(inp.nodesRef.current.length);
  });

  it('does not leave a layout half-formed when a count moves mid-way on the same population', () => {
    // A stream batch that brings nothing new moves a count: the running
    // layout is cut off, and the same population must start it again rather
    // than be skipped as "already arranged".
    const inp = inputs();
    const { rerender, result } = renderHook((p: ConstellationInputs) => useConstellation(p), { initialProps: inp });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    expect(result.current.forming).toBe(0); // started, not finished
    rerender({ ...inp, nodeCount: inp.nodeCount + 1 });
    act(() => { vi.advanceTimersByTime(SETTLE_MS); });
    flushFrames();
    expect(result.current.forming).toBeNull();
    expect(inp.nodesRef.current.every((n) => n.z === 0)).toBe(true);
    expect(rafQueue).toHaveLength(0);
  });

  it('fingerprints the drawn population by its ids', () => {
    const a = [{ n: node(1) }, { n: node(2) }];
    expect(drawnKey(a)).toBe(drawnKey([{ n: node(1) }, { n: node(2) }]));
    expect(drawnKey(a)).not.toBe(drawnKey([{ n: node(1) }]));
    expect(drawnKey(null)).toBe('');
  });

  it('fingerprints a population by its nodes and links, not by object identity', () => {
    const a = populationKey([node(1), node(2)], [link(1, 2)]);
    expect(populationKey([node(1), node(2)], [link(1, 2)])).toBe(a);
    expect(populationKey([node(1), node(3)], [link(1, 3)])).not.toBe(a);
  });
});
