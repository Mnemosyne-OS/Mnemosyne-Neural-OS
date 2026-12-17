// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The neural light is drawn AROUND the orb, whatever figure the Neural Map uses
 * (doc 31 §14.14, field 2026-10-16: « l'animation est à côté »). Eight of the
 * twenty figures are not centred on their origin (up to 35 % of their size,
 * measured), and the light projected them around the orb's centre as they
 * were: the whole cloud sat beside her, turning, at rest and while she talked.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createNeuralAura } from './auraNeural';
import { BAND_COUNT, type AuraScene } from './auraKit';

const W = 800, H = 600, CX = 400, CY = 300, R = 60;

/** Records the centre of every node dot (the small filled arcs). */
function dotsCtx(dots: Array<[number, number]>): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {}, quadraticCurveTo: () => {},
    arc: (x: number, y: number, r: number) => { if (r < 8) dots.push([x, y]); },
    stroke: () => {}, fill: () => {}, fillRect: () => {}, clearRect: () => {}, drawImage: () => {}, setTransform: () => {},
  };
  return new Proxy(target, { get: (t, k: string) => t[k], set: (t, k: string, v: unknown) => { t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
}

const scene = (t: number): AuraScene => ({
  w: W, h: H, cx: CX, cy: CY, r: R, t, dt: 1 / 60, level: 0, onset: 0, onsetFired: false,
  bands: new Float32Array(BAND_COUNT), phase: 'idle', color: '#a78bff',
});

afterEach(() => { localStorage.removeItem('mnemo:graph_topology'); });

// Rössler is left out on purpose: its flat disc falls inside the orb's own disc,
// where no dot is drawn (measured: 44 to 47 of its 200 dots are drawn), and what
// shows is its spike, on one side by nature of the figure. Neither the centroid
// nor the median centres those drawn dots (29 px off, measured).
describe.each(['seashell', 'dini', 'borromean', 'brain', 'lorenz', 'trefoil', 'cylindrical'])('the neural light with the « %s » figure', (topology) => {
  it('is centred on the orb, frame after frame as it turns', () => {
    localStorage.setItem('mnemo:graph_topology', topology);
    const painter = createNeuralAura();
    for (let f = 0; f < 120; f++) {
      const dots: Array<[number, number]> = [];
      painter.paint(dotsCtx(dots), scene(f / 60));
      if (f % 30 !== 29 || dots.length === 0) continue;
      const mx = dots.reduce((a, d) => a + d[0], 0) / dots.length;
      const my = dots.reduce((a, d) => a + d[1], 0) / dots.length;
      expect(Math.hypot(mx - CX, my - CY), `${topology} frame ${f}`).toBeLessThan(R * 0.4);
    }
  });
});

// [DOC-31 §14.14] The called orb wears a pinned sphere, whatever the Neural Map shows.
describe('the neural light with a pinned figure', () => {
  it('turns the sphere it was given, not the Neural Map figure', () => {
    localStorage.setItem('mnemo:graph_topology', 'rossler');
    const sphere = { topology: 'spherical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false };
    const pinned = createNeuralAura(7, sphere);
    const mapped = createNeuralAura(7);
    let pinnedFar = 0, mappedFar = 0;
    for (let f = 0; f < 120; f++) {
      const a: Array<[number, number]> = [], b: Array<[number, number]> = [];
      pinned.paint(dotsCtx(a), scene(f / 60));
      mapped.paint(dotsCtx(b), scene(f / 60));
      if (f !== 119) continue;
      const mean = (d: Array<[number, number]>) => Math.hypot(d.reduce((s, p) => s + p[0], 0) / d.length - CX, d.reduce((s, p) => s + p[1], 0) / d.length - CY);
      pinnedFar = mean(a); mappedFar = mean(b);
      // A sphere draws far more of its dots outside her disc than Rössler's flat disc does.
      expect(a.length).toBeGreaterThan(b.length);
    }
    expect(pinnedFar).toBeLessThan(R * 0.2);
    expect(mappedFar).toBeGreaterThan(pinnedFar);
  });
});
