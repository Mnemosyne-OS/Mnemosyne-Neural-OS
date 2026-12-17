// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * graphView — the view the Neural Map opens on, and the ceilings that follow.
 *
 * Two things are worth pinning here because getting them wrong is invisible:
 * the MIGRATION (an install that only ever knew the boolean must not open on a
 * blank view, and a build older than the third view must not either), and the
 * limit arithmetic — a ceiling that fails to clamp hands the 2D canvas a
 * population it cannot draw, and a floor that fails to lift hands the atlas
 * thirteen dots per vault.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  GRAPH_VIEW_KEY, LEGACY_WEBGL_KEY, GRAPH_VIEWS,
  readGraphView, writeGraphView, isGraphView,
  nodeCeiling, nodeStep, nodeFloor, clampLimitForView, nextGraphView, resolveView, splitLinksForView, viewChipLabel,
  DEFAULT_GRAPH_VIEW, type GraphView, type ViewStorage, streamBatchSize } from './graphView';

function fakeStorage(initial: Record<string, string> = {}): ViewStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k]! : null),
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

describe('graphView — reading the stored view', () => {
  it('prefers the view key over the legacy boolean', () => {
    const s = fakeStorage({ [GRAPH_VIEW_KEY]: 'atlas', [LEGACY_WEBGL_KEY]: 'true' });
    expect(readGraphView(s)).toBe('atlas');
  });

  it('falls back to the legacy boolean — that is every install written before it', () => {
    expect(readGraphView(fakeStorage({ [LEGACY_WEBGL_KEY]: 'true' }))).toBe('3d');
    // 🚨 PRESENT but not 'true' is a person who turned WebGL off, not an absence:
    // the default must not overrule them.
    expect(readGraphView(fakeStorage({ [LEGACY_WEBGL_KEY]: 'false' }))).toBe('2d');
    expect(readGraphView(fakeStorage({ [LEGACY_WEBGL_KEY]: '' }))).toBe('2d');
  });

  it('opens a storage that chose NOTHING on the default, which is the atlas', () => {
    expect(DEFAULT_GRAPH_VIEW).toBe('atlas');
    expect(readGraphView(fakeStorage())).toBe('atlas');
    // And the atlas is the first view offered, not the last.
    expect(GRAPH_VIEWS[0]).toBe('atlas');
  });

  it('treats an unknown name as the default rather than opening on nothing', () => {
    expect(readGraphView(fakeStorage({ [GRAPH_VIEW_KEY]: 'hologram' }))).toBe(DEFAULT_GRAPH_VIEW);
    expect(isGraphView('hologram')).toBe(false);
    expect(GRAPH_VIEWS.every(isGraphView)).toBe(true);
  });

  it('says so when the storage throws, and still answers', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken: ViewStorage = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(readGraphView(broken)).toBe(DEFAULT_GRAPH_VIEW);
    writeGraphView(broken, 'atlas');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('graphView — writing it', () => {
  it('writes the name and the boolean projection, so an older build still opens a real view', () => {
    const s = fakeStorage();
    writeGraphView(s, '3d');
    expect(s.data[GRAPH_VIEW_KEY]).toBe('3d');
    expect(s.data[LEGACY_WEBGL_KEY]).toBe('true');

    writeGraphView(s, 'atlas');
    expect(s.data[GRAPH_VIEW_KEY]).toBe('atlas');
    // NOT 'true': an older build would then start the WebGL renderer for a
    // choice that has nothing to do with it. 'false' is the flat canvas, which
    // is the surface the atlas actually draws on.
    expect(s.data[LEGACY_WEBGL_KEY]).toBe('false');
  });
});

describe('graphView — the population each view can afford', () => {
  it('gives every view its own ceiling and step', () => {
    expect(nodeCeiling('3d', true)).toBe(100_000);
    expect(nodeCeiling('atlas', true)).toBe(6_000);
    expect(nodeCeiling('2d', false)).toBe(1_500);
    // The GPU draws the 2D view past the canvas painter's ceiling.
    expect(nodeCeiling('2d', true)).toBe(10_000);
    expect(nodeStep('3d', true)).toBeGreaterThan(nodeStep('atlas', true));
    expect(nodeStep('atlas', false)).toBeGreaterThan(nodeStep('2d', false));
    // A 10 000-node slider in steps of 50 is two hundred stops.
    expect(nodeStep('2d', true)).toBeGreaterThan(nodeStep('2d', false));
  });

  it('only the atlas has a floor — and it is the atlas that would look empty without one', () => {
    expect(nodeFloor('atlas')).toBe(1_200);
    expect(nodeFloor('2d')).toBe(50);
    expect(nodeFloor('3d')).toBe(50);
  });

  it('clamps down to the ceiling and up to the floor', () => {
    expect(clampLimitForView(100_000, '2d', false)).toBe(1_500);
    expect(clampLimitForView(100_000, '2d', true)).toBe(10_000);
    expect(clampLimitForView(100_000, 'atlas', true)).toBe(6_000);
    expect(clampLimitForView(400, 'atlas', true)).toBe(1_200);
    // Leaving the atlas never RAISES anything: a 2D view asked for 400 keeps 400.
    expect(clampLimitForView(400, '2d', true)).toBe(400);
    expect(clampLimitForView(400, '3d', true)).toBe(400);
  });

  it('answers a number nobody measured with the floor, never with NaN', () => {
    expect(clampLimitForView(Number.NaN, '2d', true)).toBe(50);
    expect(clampLimitForView(Number.POSITIVE_INFINITY, 'atlas', true)).toBe(1_200);
  });
});

describe('graphView — the toolbar chip', () => {
  it('cycles through every view and comes back', () => {
    let v: GraphView = GRAPH_VIEWS[0]!;
    const seen: GraphView[] = [v];
    for (let i = 0; i < GRAPH_VIEWS.length; i++) {
      v = nextGraphView(v);
      seen.push(v);
    }
    // Every view reached, and back to the start: no view is unreachable from
    // the chip alone (the drawer is not the only door).
    expect(new Set(seen.slice(0, GRAPH_VIEWS.length)).size).toBe(GRAPH_VIEWS.length);
    expect(seen[GRAPH_VIEWS.length]).toBe(GRAPH_VIEWS[0]);
  });

  it('prints letters, not a glyph', () => {
    expect(viewChipLabel('3d')).toBe('3D');
    expect(viewChipLabel('2d')).toBe('2D');
    expect(viewChipLabel('atlas')).toBe('ATLAS');
  });
});

describe('streamBatchSize — a load lasts about sixty batches, whatever its size', () => {
  it('keeps small loads at ten per batch', () => {
    expect(streamBatchSize(12)).toBe(10);
    expect(streamBatchSize(600)).toBe(10);
  });

  it('grows the batch with the load', () => {
    expect(streamBatchSize(6_000)).toBe(100);
    expect(Math.ceil(6_000 / streamBatchSize(6_000))).toBe(60);
    expect(streamBatchSize(100_000)).toBe(1_667);
  });

  it('answers ten for a count it cannot read', () => {
    expect(streamBatchSize(0)).toBe(10);
    expect(streamBatchSize(Number.NaN)).toBe(10);
  });
});

describe('a machine without WebGL', () => {
  it('draws the chosen 3D view as the 2D one, and leaves the other views alone', () => {
    expect(resolveView('3d', false)).toBe('2d');
    expect(resolveView('3d', true)).toBe('3d');
    expect(resolveView('atlas', false)).toBe('atlas');
    expect(resolveView('2d', false)).toBe('2d');
  });

  it('cycles the chip past 3D, and still through every other view', () => {
    const seen: GraphView[] = [];
    let v: GraphView = 'atlas';
    for (let i = 0; i < 4; i++) { v = nextGraphView(v, false); seen.push(v); }
    expect(seen).not.toContain('3d');
    expect(new Set(seen)).toEqual(new Set(['2d', 'atlas']));
  });
});

describe('splitLinksForView — what "inter-vault only" means per view', () => {
  const L = (source: number, target: number, weight: number, interVault: boolean) => ({ source, target, weight, interVault });
  // 1-2 inside a vault, 2-3 a bridge, 4-5 a weak bridge under the threshold.
  const all = [L(1, 2, 0.9, false), L(2, 3, 0.8, true), L(4, 5, 0.3, true)];

  it('over the constellation: every island stays and is arranged by every link, only bridges are drawn', () => {
    const s = splitLinksForView(all, 0.5, true, '2d');
    expect(s.drawn.map(l => [l.source, l.target])).toEqual([[2, 3]]);
    expect(s.layout.map(l => [l.source, l.target])).toEqual([[1, 2], [2, 3]]);
    expect([...s.nodeIds].sort()).toEqual([1, 2, 3]);
  });

  it('over a figure or the atlas: the old meaning, only the bridges and their ends', () => {
    for (const view of ['3d', 'atlas'] as const) {
      const s = splitLinksForView(all, 0.5, true, view);
      expect(s.drawn.map(l => [l.source, l.target])).toEqual([[2, 3]]);
      expect([...s.nodeIds].sort()).toEqual([2, 3]);
    }
  });

  it('without the option: everything above the threshold, in every view', () => {
    const s = splitLinksForView(all, 0.5, false, '2d');
    expect(s.drawn).toEqual(s.layout);
    expect([...s.nodeIds].sort()).toEqual([1, 2, 3]);
  });
});
