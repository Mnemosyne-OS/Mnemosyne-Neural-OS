// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cometLayer.test.ts — what the 2D layer draws, recorded on a fake context.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createCometLayer, type CometLook } from './cometLayer';
import { makeVolley, type Rect, type Volley } from './brainComets';

interface Rec { op: string; value?: unknown }
let recs: Rec[] = [];
let has2d = true;

function fakeContext() {
  const ctx: Record<string, unknown> = {};
  const fn = (op: string) => (...args: unknown[]) => { recs.push({ op, value: args }); };
  for (const op of ['clearRect', 'setTransform', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill', 'rect']) ctx[op] = fn(op);
  ctx.roundRect = fn('roundRect');
  for (const prop of ['globalCompositeOperation', 'fillStyle', 'strokeStyle', 'globalAlpha', 'lineWidth', 'lineCap']) {
    let v: unknown;
    Object.defineProperty(ctx, prop, { get: () => v, set: (x) => { v = x; recs.push({ op: `set:${prop}`, value: x }); } });
  }
  return ctx;
}

const RECT: Rect = { left: 300, top: 100, width: 300, height: 200 };
const LOOK: CometLook = { colors: ['#56b6a9', '#e5b567', '#e88a95', '#7bc96f', '#b58ff7'], glow: '#cfe8ea', day: false };
const anchor = () => ({ x: 100, y: 200 });
const flying = (now: number): Volley => ({ ...makeVolley(1, 'explorer', 5, 0, 4), start: now });

beforeEach(() => {
  recs = [];
  has2d = true;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => (has2d ? fakeContext() : null)) as never);
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('createCometLayer', () => {
  it('lays a pointer-transparent canvas over the host, and takes it away on dispose', () => {
    const host = document.createElement('div');
    const layer = createCometLayer(host)!;
    expect(host.querySelector('canvas')).toBe(layer.canvas);
    expect(layer.canvas.style.pointerEvents).toBe('none');
    layer.dispose();
    expect(host.querySelector('canvas')).toBeNull();
  });

  it('without a 2D context there is no layer, and nothing is added', () => {
    has2d = false;
    const host = document.createElement('div');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(createCometLayer(host)).toBeNull();
    expect(host.childElementCount).toBe(0);
    expect(warn).toHaveBeenCalled();
  });

  it('draws a flying comet as a trail with a head, adding light at night', () => {
    const layer = createCometLayer(document.createElement('div'))!;
    const v = flying(0);
    const mid = v.comets[0]!.delay + v.comets[0]!.dur / 2;
    layer.draw([v], mid, LOOK, anchor, () => RECT);
    expect(recs.filter(r => r.op === 'stroke').length).toBeGreaterThanOrEqual(10);
    expect(recs.some(r => r.op === 'set:globalCompositeOperation' && r.value === 'lighter')).toBe(true);
    expect(recs.some(r => r.op === 'set:fillStyle' && r.value === LOOK.glow)).toBe(true);
    expect(recs.some(r => r.op === 'set:strokeStyle' && r.value === LOOK.colors[1])).toBe(true);
  });

  it('by day the comets are ink: no added light, no light head', () => {
    const layer = createCometLayer(document.createElement('div'))!;
    const v = flying(0);
    const mid = v.comets[0]!.delay + v.comets[0]!.dur / 2;
    layer.draw([v], mid, { ...LOOK, day: true }, anchor, () => RECT);
    expect(recs.some(r => r.op === 'set:globalCompositeOperation' && r.value === 'lighter')).toBe(false);
    expect(recs.some(r => r.op === 'set:fillStyle' && r.value === LOOK.glow)).toBe(false);
  });

  it('draws nothing for a volley that has not taken off, or whose window is not there', () => {
    const layer = createCometLayer(document.createElement('div'))!;
    layer.draw([makeVolley(1, 'explorer', 5, 0, 4)], 0.5, LOOK, anchor, () => RECT);
    layer.draw([flying(0)], 0.5, LOOK, anchor, () => null);
    expect(recs.filter(r => r.op === 'stroke')).toEqual([]);
  });

  it('rings the window once the first comet lands', () => {
    const layer = createCometLayer(document.createElement('div'))!;
    const v = flying(0);
    const first = Math.min(...v.comets.map(c => c.delay + c.dur));
    layer.draw([v], first + 0.1, LOOK, anchor, () => RECT);
    const ring = recs.find(r => r.op === 'roundRect');
    expect(ring).toBeDefined();
    const [x, y, w, h] = ring!.value as number[];
    // Outside the frame: the backdrop is under the window, a ring inside would be hidden.
    expect(x!).toBeLessThan(RECT.left);
    expect(y!).toBeLessThan(RECT.top);
    expect(w!).toBeGreaterThan(RECT.width);
    expect(h!).toBeGreaterThan(RECT.height);
  });
});
