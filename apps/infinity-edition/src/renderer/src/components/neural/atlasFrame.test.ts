// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * atlasFrame — what one atlas frame actually paints, and what it refuses to.
 *
 * The two findings this file exists to keep:
 *   1. an UNLINKED memory is on screen and reachable. That is the whole reason
 *      the atlas is not a branch of `neuralGraphFrame`, whose visible set keeps
 *      the largest connected component and drops the rest.
 *   2. an unchanged picture is not repainted. A static map at 60 fps is the
 *      exact shape of the boot-stall bugs doc 37 spent a campaign on.
 *
 * The canvas is a recorder, not jsdom's: we assert on the calls, and every
 * coordinate handed to it is checked for being a number somebody measured.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { drawAtlasFrame, fitPlotTitle, plotTitleShown, type AtlasFrameEnv, type AtlasState } from './atlasFrame';
import { layoutAtlas, degreesOf } from './neuralAtlas';
import { normalizeSpineType } from '../../lib/spineColors';
import { NEURAL_PALETTE_DARK } from './neuralGraphPalette';
import type { GraphNode, GraphLink } from './neuralTypes';

interface Call { op: string; args: unknown[] }

function recorder() {
  const calls: Call[] = [];
  const noop = (op: string) => (...args: unknown[]) => { calls.push({ op, args }); };
  const ctx = {
    calls,
    canvas: null as unknown,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    fillRect: noop('fillRect'),
    strokeRect: noop('strokeRect'),
    beginPath: noop('beginPath'),
    moveTo: noop('moveTo'),
    lineTo: noop('lineTo'),
    arc: noop('arc'),
    rect: noop('rect'),
    roundRect: noop('roundRect'),
    clip: noop('clip'),
    fill: noop('fill'),
    stroke: noop('stroke'),
    save: noop('save'),
    restore: noop('restore'),
    setLineDash: noop('setLineDash'),
    fillText: noop('fillText'),
    measureText: (text: string) => ({ width: text.length * 6 }),
  };
  return ctx;
}

function node(id: number, vaultId: string, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `memory ${id}`, spineType: 'concept', vectorDim: 'local',
    vaultId, vaultName: `Vault ${vaultId}`, degree: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    ...extra,
  };
}

function link(source: number, target: number, interVault = false): GraphLink {
  return { source, target, weight: 0.9, flowOffset: 0, interVault };
}

interface Harness {
  env: AtlasFrameEnv;
  ctx: ReturnType<typeof recorder>;
  state: AtlasState;
  paint: () => boolean;
}

function harness(opts: {
  nodes?: GraphNode[];
  links?: GraphLink[];
  shape?: 'rect' | 'disc';
  hiddenSpines?: Set<string>;
  hiddenVaults?: Set<string>;
  weights?: Record<string, number>;
  scale?: number;
} = {}): Harness {
  const nodes = opts.nodes ?? [node(1, 'a'), node(2, 'a'), node(3, 'b')];
  const links = opts.links ?? [];
  const layout = layoutAtlas(nodes, { shape: opts.shape ?? 'rect' });
  const state: AtlasState = {
    layout,
    degrees: degreesOf(links),
    nodeById: new Map(nodes.map(n => [n.id, n])),
    revision: 1,
  };
  const ctx = recorder();
  const canvas = { width: 800, height: 600 } as HTMLCanvasElement;
  const env: AtlasFrameEnv = {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    canvas,
    allNodesRef: { current: nodes },
    linksRef: { current: links },
    atlasRef: { current: state },
    hiddenSpinesRef: { current: opts.hiddenSpines ?? new Set() },
    hiddenVaultsRef: { current: opts.hiddenVaults ?? new Set() },
    vaultWeightsRef: { current: opts.weights ?? {} },
    transformRef: { current: { x: 400, y: 300, scale: opts.scale ?? 1 } },
    projMapRef: { current: new Map() },
    hoveredRef: { current: null },
    legendLensRef: { current: 'spine' },
    vaultColorsRef: { current: { a: '#ff0000', b: '#00ff00' } },
    isDarkRef: { current: true },
    TCRef: { current: NEURAL_PALETTE_DARK },
    hudCountRef: { current: null },
    frameKeyRef: { current: '' },
    selectedNodeId: null,
  };
  return { env, ctx, state, paint: () => drawAtlasFrame(env) };
}

/** Centres the camera on the board so everything is inside the canvas. */
function centre(h: Harness) {
  const b = h.state.layout.board;
  h.env.transformRef.current = { x: 400 - b.x - b.w / 2, y: 300 - b.y - b.h / 2, scale: 1 };
}

describe('drawAtlasFrame — who gets painted', () => {
  let h: Harness;
  beforeEach(() => { h = harness(); centre(h); });

  it('paints memories that have NO link at all', () => {
    expect(h.paint()).toBe(true);
    // No links were given, so every one of these three is unlinked.
    expect([...h.env.projMapRef.current.keys()].sort()).toEqual([1, 2, 3]);
  });

  it('leaves out a hidden spine, a hidden vault, and a vault muted to zero', () => {
    // Through normalizeSpineType, like the legend that fills the set: the raw
    // string a chronicle carries is not the key the filter is asked about.
    const hiddenSpine = harness({ hiddenSpines: new Set([normalizeSpineType('concept')]) });
    centre(hiddenSpine);
    hiddenSpine.paint();
    expect(hiddenSpine.env.projMapRef.current.size).toBe(0);

    const hiddenVault = harness({ hiddenVaults: new Set(['a']) });
    centre(hiddenVault);
    hiddenVault.paint();
    expect([...hiddenVault.env.projMapRef.current.keys()]).toEqual([3]);

    // The attention broadcast is keyed on the vault NAME, as everywhere else.
    const muted = harness({ weights: { 'Vault a': 0, 'Vault b': 100 } });
    centre(muted);
    muted.paint();
    expect([...muted.env.projMapRef.current.keys()]).toEqual([3]);
  });

  it('culls what is off the canvas', () => {
    h.env.transformRef.current = { x: 50_000, y: 50_000, scale: 1 };
    h.paint();
    expect(h.env.projMapRef.current.size).toBe(0);
  });

  it('hands the canvas nothing but finite numbers', () => {
    h.paint();
    for (const call of h.ctx.calls) {
      for (const arg of call.args) {
        if (typeof arg === 'number') expect(Number.isFinite(arg)).toBe(true);
      }
    }
  });
});

describe('drawAtlasFrame — the picture only moves when something moved', () => {
  it('refuses to repaint an unchanged frame', () => {
    const h = harness();
    centre(h);
    expect(h.paint()).toBe(true);
    const after = h.ctx.calls.length;
    expect(h.paint()).toBe(false);
    expect(h.ctx.calls.length).toBe(after);
  });

  it('repaints when the camera moves, when the population grows, and on hover', () => {
    const h = harness();
    centre(h);
    h.paint();

    h.env.transformRef.current = { ...h.env.transformRef.current, x: h.env.transformRef.current.x + 10 };
    expect(h.paint()).toBe(true);

    h.env.allNodesRef.current = [...h.env.allNodesRef.current, node(4, 'b')];
    expect(h.paint()).toBe(true);

    h.env.hoveredRef.current = 1;
    expect(h.paint()).toBe(true);
  });

  it('repaints when the attention broadcast mutes a vault, and when it un-mutes it', () => {
    // 🚨 The weights were read by the paint and ABSENT from the frame key: the
    // atlas dropped a muted vault's dots and its plot, but answered the change
    // by refusing to repaint — so the board kept showing a vault the human had
    // just silenced. Nothing else in the key moves (same nodes, same links,
    // same camera, same revision), so this test is the whole guarantee.
    const h = harness();
    centre(h);
    expect(h.paint()).toBe(true);

    h.env.vaultWeightsRef.current = { 'Vault a': 0, 'Vault b': 100 };
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()]).toEqual([3]);

    // Back to answering: the same change in the other direction.
    h.env.vaultWeightsRef.current = { 'Vault a': 100, 'Vault b': 100 };
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()].sort()).toEqual([1, 2, 3]);
  });

  it('repaints when one hidden name is SWAPPED for another — a size does not say who', () => {
    // A set's size is what the key used to carry, and a swap leaves it exactly
    // where it was. Two vaults, one hidden at a time: the size is 1 both times.
    const h = harness({ hiddenVaults: new Set(['a']) });
    centre(h);
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()]).toEqual([3]);

    h.env.hiddenVaultsRef.current = new Set(['b']);
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()].sort()).toEqual([1, 2]);
  });

  it('repaints when one hidden SPINE is swapped for another, for the same reason', () => {
    const h = harness({
      nodes: [node(1, 'a'), node(2, 'a', { spineType: 'decision' })],
      hiddenSpines: new Set([normalizeSpineType('concept')]),
    });
    centre(h);
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()]).toEqual([2]);

    h.env.hiddenSpinesRef.current = new Set([normalizeSpineType('decision')]);
    expect(h.paint()).toBe(true);
    expect([...h.env.projMapRef.current.keys()]).toEqual([1]);
  });

  it('still refuses a weights change that this picture cannot show', () => {
    // Only `=== 0` is read by the two loops below, so a vault moved from 100 to
    // 50 is honestly not a repaint — the key must not become "anything moved".
    const h = harness({ weights: { 'Vault a': 100, 'Vault b': 100 } });
    centre(h);
    expect(h.paint()).toBe(true);
    h.env.vaultWeightsRef.current = { 'Vault a': 50, 'Vault b': 100 };
    expect(h.paint()).toBe(false);
  });

  it('paints nothing at all without a layout, or on a canvas of no size', () => {
    const h = harness();
    h.env.atlasRef.current = null;
    expect(h.paint()).toBe(false);
    expect(h.ctx.calls.length).toBe(0);

    const sized = harness();
    sized.env.canvas = { width: 0, height: 0 } as HTMLCanvasElement;
    expect(sized.paint()).toBe(false);
  });
});

describe('drawAtlasFrame — what the picture says', () => {
  it('names each plot with its vault and how many it holds', () => {
    const h = harness();
    // Close enough for the whole names (a plot of two dots is narrow at 1:1).
    h.env.transformRef.current = { x: 10, y: 10, scale: 3 };
    h.paint();
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain('Vault a');
    expect(texts).toContain('Vault b');
    expect(texts).toContain('2');
    expect(texts).toContain('1');
  });

  it('dashes the cross-vault cables and only those', () => {
    const h = harness({ links: [link(1, 2, false), link(2, 3, true)] });
    centre(h);
    h.paint();
    const dashes = h.ctx.calls.filter(c => c.op === 'setLineDash').map(c => JSON.stringify(c.args[0]));
    expect(dashes).toContain('[2,3]');
    expect(dashes).toContain('[]');
  });

  it('counts, in the HUD, the population it actually painted', () => {
    const span = { textContent: '' } as HTMLSpanElement;
    const h = harness({ links: [link(1, 2), link(2, 3, true)] });
    centre(h);
    h.env.hudCountRef.current = span;
    h.paint();
    expect(span.textContent).toBe('3N · 2E · 2V');
  });

  it('does not count a cable whose far end is not on screen — either kind of cable', () => {
    const span = { textContent: '' } as HTMLSpanElement;
    // Only the 'b' plot is visible; the a—b cable has one end culled.
    const h = harness({ links: [link(1, 3, true)], hiddenVaults: new Set(['a']) });
    centre(h);
    h.env.hudCountRef.current = span;
    h.paint();
    expect(span.textContent).toBe('1N · 0E · 1V');

    // And the same inside ONE vault. The two kinds are drawn by two loops, and
    // a mutation check found the count honest in one of them only: the first
    // version of this test used a cross-vault cable, so the intra-vault loop
    // could have counted a cable it never drew and nothing would have said so.
    const spanIntra = { textContent: '' } as HTMLSpanElement;
    const intra = harness({
      nodes: [node(1, 'a'), node(2, 'a', { spineType: 'decision' })],
      links: [link(1, 2, false)],
      hiddenSpines: new Set([normalizeSpineType('decision')]),
    });
    centre(intra);
    intra.env.hudCountRef.current = spanIntra;
    intra.paint();
    expect(spanIntra.textContent).toBe('1N · 0E · 1V');
  });

  it('shows the hovered memory its neighbours and its tooltip', () => {
    const h = harness({ links: [link(1, 2), link(1, 3, true)] });
    centre(h);
    h.paint();
    const before = h.ctx.calls.filter(c => c.op === 'lineTo').length;

    h.env.hoveredRef.current = 1;
    h.paint();
    const after = h.ctx.calls.filter(c => c.op === 'lineTo').length;
    // Its two cables again, in its own colour, over the picture.
    expect(after).toBeGreaterThan(before * 2);
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain('memory 1');
  });

  it('labels the dots only from close up', () => {
    const far = harness({ scale: 1 });
    centre(far);
    far.paint();
    const farTexts = far.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(farTexts).not.toContain('memory 1');

    const near = harness({ scale: 3 });
    centre(near);
    near.env.transformRef.current.scale = 3;
    near.paint();
    const nearTexts = near.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(nearTexts).toContain('memory 1');
  });
});

describe('drawAtlasFrame — the shape the human picked', () => {
  it('outlines a rectangle plot with a rectangle', () => {
    const h = harness();
    centre(h);
    h.paint();
    expect(h.ctx.calls.some(c => c.op === 'strokeRect')).toBe(true);
  });

  it('outlines a disc plot with a circle, and never with a rectangle', () => {
    const h = harness({ shape: 'disc' });
    centre(h);
    h.paint();
    expect(h.ctx.calls.some(c => c.op === 'strokeRect')).toBe(false);
    // Two plots, so two outline arcs at least; the dots add their own.
    expect(h.ctx.calls.filter(c => c.op === 'arc').length).toBeGreaterThanOrEqual(2);
    // And it still says whose plot it is.
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain('Vault a');
  });
});

describe('fitPlotTitle — a narrow plot still says whose it is', () => {
  // 6.7 px per character of the bold 11px monospace, 7 px of padding each side.
  it('keeps the whole name when it fits', () => {
    expect(fitPlotTitle('Notes', 14 + 5 * 6.7)).toBe('Notes');
  });

  it('cuts the name with an ellipsis when it does not', () => {
    // Room for 5 characters: 4 letters and the ellipsis.
    expect(fitPlotTitle('Développement', 14 + 5 * 6.7)).toBe('Déve…');
  });

  it('does not end the cut on a space', () => {
    expect(fitPlotTitle('Agent Memory', 14 + 7 * 6.7)).toBe('Agent…');
  });

  it('keeps at least two letters, or shows nothing', () => {
    expect(fitPlotTitle('Développement', 14 + 3 * 6.7)).toBe('Dé…');
    expect(fitPlotTitle('Développement', 14 + 2 * 6.7)).toBeNull();
  });
});

describe('plotTitleShown — one answer for the painter and the click', () => {
  it('answers yes as long as the plot paints some title', () => {
    expect(plotTitleShown({ label: 'Développement', w: 100 }, 1)).toBe(true);
    expect(plotTitleShown({ label: 'Développement', w: 100 }, 0.35)).toBe(true);
    expect(plotTitleShown({ label: 'Développement', w: 100 }, 0.3)).toBe(false);
  });
});

describe('drawAtlasFrame — the plot under the pointer', () => {
  const labels = { memories: (n: number) => `on map: ${n}`, frame: 'click to frame' };

  it('draws the abbreviated title on a narrow plot', () => {
    const h = harness({ nodes: [node(1, 'a', { vaultName: 'Développement' })] });
    h.state.layout.plots[0]!.label = 'Développement';
    const plot = h.state.layout.plots[0]!;
    // A camera scale that leaves this plot 5 characters of title.
    h.env.transformRef.current = { x: 10, y: 10, scale: (14 + 5 * 6.7) / plot.w };
    h.paint();
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain('Déve…');
  });

  it('names the hovered plot in full, with what it holds, in a tooltip', () => {
    const h = harness();
    h.env.transformRef.current = { x: 10, y: 10, scale: 3 };
    const plot = h.state.layout.plots.find(p => p.vaultId === 'a')!;
    h.env.hoveredPlotRef = { current: 'a' };
    h.env.hoveredPlotClickableRef = { current: false };
    h.env.plotLabelsRef = { current: labels };
    h.paint();
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain(`on map: ${plot.count}`);
    expect(texts.filter(t => t === plot.label).length).toBe(2); // the title and the tooltip
    expect(texts).not.toContain('click to frame');
  });

  it('adds the click hint only where a press would frame the vault', () => {
    const h = harness();
    centre(h);
    h.env.hoveredPlotRef = { current: 'a' };
    h.env.hoveredPlotClickableRef = { current: true };
    h.env.plotLabelsRef = { current: labels };
    h.paint();
    const texts = h.ctx.calls.filter(c => c.op === 'fillText').map(c => String(c.args[0]));
    expect(texts).toContain('click to frame');
  });

  it('repaints when the pointer moves onto another plot', () => {
    const h = harness();
    centre(h);
    h.env.hoveredPlotRef = { current: null };
    h.env.plotLabelsRef = { current: labels };
    expect(h.paint()).toBe(true);
    expect(h.paint()).toBe(false);
    h.env.hoveredPlotRef.current = 'b';
    expect(h.paint()).toBe(true);
  });
});
