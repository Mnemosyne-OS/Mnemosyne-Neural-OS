// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralSettings — which knobs re-stream the graph, and which morph it.
 *
 * The graph has two ways of answering a settings change, and they are not
 * interchangeable:
 *
 *  - **Re-stream.** `handleTopologyChange` calls `onNeedsRefetch`, because a new
 *    figure has to be built from scratch: morphing into it would strand nodes at
 *    the previous topology's coordinates. It costs a full
 *    `neural:getTopologyMap`.
 *  - **Morph.** The seed, the family and the primes switch are dependencies of
 *    an effect in `useNeuralGraph` that re-runs `initializeCoordinates` over the
 *    nodes already in hand and then raises `mnemo:graphLayoutChanged`, which is
 *    also what tells the canvas backdrop to repaint. That effect's own comment
 *    says it "only smoothly morphs seed/family/expansion".
 *
 * 🪤 These tests exist because the first version of this file asserted the
 * OPPOSITE, on 2026-09-04, while the prime section was being restored to the
 * rail. The reasoning was that these values reach the graph through a single
 * door that only opens at load, so a change would move a stored number and
 * leave the picture alone — a dead control. There is a second door, twenty
 * lines further down, put there for exactly this. The tests passed, and the
 * mutation-check killed its mutant, because both were written from the same
 * wrong reading: they proved the code did what I believed, which is not the
 * same thing as proving it right. Had that shipped, every drag step of the seed
 * SLIDER would have fired a full topology re-fetch — the call doc 37 spent a
 * campaign cutting down — and traded a smooth morph for a re-stream.
 *
 * So the assertions below are written the other way round: the three prime
 * knobs must NOT re-fetch, and it is a regression if one starts to.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useNeuralSettings } from './useNeuralSettings';
import { resetWebGLVerdictForTests, reportWebGLFailure } from './webglSupport';

describe('useNeuralSettings — re-stream or morph', () => {
  beforeEach(() => localStorage.clear());

  it('re-streams when the topology changes', () => {
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));

    act(() => result.current.handleTopologyChange('klein'));

    expect(result.current.topology).toBe('klein');
    expect(localStorage.getItem('mnemo:graph_topology')).toBe('klein');
    expect(onNeedsRefetch).toHaveBeenCalledTimes(1);
  });

  it('does NOT re-stream for the prime family — it morphs in place', () => {
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));

    act(() => result.current.handlePrimeFamilyChange('sophie'));

    expect(result.current.primeFamily).toBe('sophie');
    expect(localStorage.getItem('mnemo:graph_prime_family')).toBe('sophie');
    expect(onNeedsRefetch, 'the morph effect already redraws this one')
      .not.toHaveBeenCalled();
  });

  it('does NOT re-stream for the prime seed, which is dragged', () => {
    // The control is a range input: a single drag walks through a dozen values.
    // One topology re-fetch per step would be a full IPC round trip each.
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));

    act(() => {
      for (let v = 3; v <= 12; v++) result.current.handlePrimeSeedChange(v);
    });

    expect(result.current.primeSeed).toBe(12);
    expect(onNeedsRefetch).not.toHaveBeenCalled();
  });

  it('does NOT re-stream when primes are switched off or back on', () => {
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));

    act(() => result.current.handleDisablePrimesChange(true));
    expect(result.current.disablePrimes).toBe(true);
    act(() => result.current.handleDisablePrimesChange(false));

    expect(result.current.disablePrimes).toBe(false);
    expect(onNeedsRefetch).not.toHaveBeenCalled();
  });

  it('does not re-stream for the knobs the running frame reads live either', () => {
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));

    act(() => result.current.handleCometSpeedChange(2.4));
    act(() => result.current.handleExpansionScaleChange(1.8));
    act(() => result.current.handlePulseRateChange(1.5));

    expect(onNeedsRefetch).not.toHaveBeenCalled();
  });

  it('persists every prime knob, so the restored section opens on the human choice', () => {
    // The section was absent from the rail for four months while these three
    // kept driving the layout; what they store is the only reason the graph
    // came back the same on the next boot.
    const { result } = renderHook(() => useNeuralSettings(vi.fn()));

    act(() => {
      result.current.handlePrimeFamilyChange('mersenne');
      result.current.handlePrimeSeedChange(9);
      result.current.handleDisablePrimesChange(true);
    });

    expect(localStorage.getItem('mnemo:graph_prime_family')).toBe('mersenne');
    expect(localStorage.getItem('mnemo:graph_prime_seed')).toBe('9');
    expect(localStorage.getItem('mnemo:graph_disable_primes')).toBe('true');
  });

  it('reads the seed back within the bounds the slider offers', () => {
    // The restored range input is 1-23; storage is clamped to the same window,
    // so a hand-edited or older value cannot put the slider outside its range.
    localStorage.setItem('mnemo:graph_prime_seed', '999');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.primeSeed).toBe(23);

    localStorage.setItem('mnemo:graph_prime_seed', '-4');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.primeSeed).toBe(1);

    localStorage.setItem('mnemo:graph_prime_seed', 'not a number');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.primeSeed).toBe(1);
  });
});

/**
 * The seam between `graphView` and this hook. `graphView.test.ts` proves the
 * arithmetic; this proves the hook ASKS for it at init — a helper whose caller
 * forgot to call it is the failure a green helper test cannot see.
 */
describe('useNeuralSettings — the view it opens on, and the limit that view can afford', () => {
  // A machine that CAN draw WebGL: jsdom has none, and its honest answer
  // ('none') would draw every stored 3D choice as 2D (tested further down).
  beforeEach(() => { localStorage.clear(); resetWebGLVerdictForTests({ ok: true }); });
  afterEach(() => resetWebGLVerdictForTests(undefined));

  it('opens on the stored view, and derives the two booleans from it', () => {
    localStorage.setItem('mnemo:graph_view', 'atlas');
    const { result } = renderHook(() => useNeuralSettings(vi.fn()));
    expect(result.current.view).toBe('atlas');
    expect(result.current.atlasMode).toBe(true);
    expect(result.current.webglMode).toBe(false);
  });

  it('still opens on the legacy boolean alone', () => {
    localStorage.setItem('mnemo:graph_webgl_mode', 'true');
    const { result } = renderHook(() => useNeuralSettings(vi.fn()));
    expect(result.current.view).toBe('3d');
    expect(result.current.webglMode).toBe(true);
  });

  it('makes the stored node limit legal for the stored view at init', () => {
    // A limit left behind by the 3D view, read back by the 2D view — drawn by
    // the GPU on this machine, so its ceiling is the GL one.
    localStorage.setItem('mnemo:graph_view', '2d');
    localStorage.setItem('mnemo:graph_node_limit', '100000');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.nodeLimit).toBe(10000);

    // The atlas lifts the default, or thirty vaults get thirteen dots each.
    localStorage.clear();
    localStorage.setItem('mnemo:graph_view', 'atlas');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.nodeLimit).toBe(1200);

    // And nothing is lifted in the other views: 400 stays 400.
    localStorage.clear();
    localStorage.setItem('mnemo:graph_view', '2d');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.nodeLimit).toBe(400);
  });
});

describe('useNeuralSettings — a machine that refuses WebGL', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => resetWebGLVerdictForTests(undefined));

  it('draws a stored 3D choice as 2D, within the 2D ceiling, and keeps the choice', () => {
    resetWebGLVerdictForTests({ ok: false, reason: 'none' });
    localStorage.setItem('mnemo:graph_view', '3d');
    localStorage.setItem('mnemo:graph_node_limit', '40000');
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));
    // Clamped at init, not one render later: a correction after mount would
    // cost main a second topology before the first one landed.
    expect(onNeedsRefetch).not.toHaveBeenCalled();
    expect(result.current.debouncedNodeLimit).toBe(1500);
    expect(result.current.chosenView).toBe('3d');
    expect(result.current.view).toBe('2d');
    expect(result.current.webglMode).toBe(false);
    expect(result.current.nodeLimit).toBe(1500);
    // 🚨 A refusal is not a choice: neither line is rewritten.
    expect(localStorage.getItem('mnemo:graph_view')).toBe('3d');
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('40000');
  });

  it('drops to 2D when the renderer fails after mount, clamps in memory, re-streams once', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    localStorage.setItem('mnemo:graph_view', '3d');
    localStorage.setItem('mnemo:graph_node_limit', '40000');
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));
    expect(result.current.view).toBe('3d');
    expect(result.current.nodeLimit).toBe(40000);

    act(() => reportWebGLFailure(new Error('Error creating WebGL context.')));

    expect(result.current.view).toBe('2d');
    expect(result.current.nodeLimit).toBe(1500);
    expect(result.current.debouncedNodeLimit).toBe(1500);
    expect(onNeedsRefetch).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('40000');
    err.mockRestore();
  });

  it('asks nothing of a machine that can draw it', () => {
    resetWebGLVerdictForTests({ ok: true });
    localStorage.setItem('mnemo:graph_view', '3d');
    localStorage.setItem('mnemo:graph_node_limit', '40000');
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));
    expect(result.current.view).toBe('3d');
    expect(result.current.nodeLimit).toBe(40000);
    expect(onNeedsRefetch).not.toHaveBeenCalled();
  });
});

describe('useNeuralSettings — the 2D ceiling follows who draws it', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => resetWebGLVerdictForTests(undefined));

  it('keeps the canvas ceiling on a machine without WebGL', () => {
    resetWebGLVerdictForTests({ ok: false, reason: 'none' });
    localStorage.setItem('mnemo:graph_view', '2d');
    localStorage.setItem('mnemo:graph_node_limit', '8000');
    expect(renderHook(() => useNeuralSettings(vi.fn())).result.current.nodeLimit).toBe(1500);
  });

  it('brings a 2D limit back under the canvas ceiling when the GPU layer is lost mid-session', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    localStorage.setItem('mnemo:graph_view', '2d');
    localStorage.setItem('mnemo:graph_node_limit', '8000');
    const onNeedsRefetch = vi.fn();
    const { result } = renderHook(() => useNeuralSettings(onNeedsRefetch));
    expect(result.current.nodeLimit).toBe(8000);

    act(() => reportWebGLFailure(new Error('context lost')));

    // Same view, smaller ceiling: the limit follows, in memory only.
    expect(result.current.view).toBe('2d');
    expect(result.current.nodeLimit).toBe(1500);
    expect(onNeedsRefetch).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('8000');
    err.mockRestore();
  });
});
