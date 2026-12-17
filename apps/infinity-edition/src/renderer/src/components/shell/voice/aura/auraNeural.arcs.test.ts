// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The neural light reacts to what she does (doc 31 §14.14, Tony 2026-10-16:
 * « quand l'écoute se fait l'électricité entre dans l'orbe, quand ça parle elle
 * part de l'orbe vers l'extérieur, quand elle charge, pulsation erratique »).
 * Pinned: listening draws arcs that END on her rim, speaking draws arcs that
 * START on it, loading beats at irregular intervals, and nothing else draws an
 * arc; the pool never grows.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createNeuralAura, NEURAL_MAX_ARCS } from './auraNeural';
import { BAND_COUNT, type AuraPhase, type AuraScene } from './auraKit';

const W = 800, H = 600, CX = 400, CY = 300, R = 60;
const SPHERE = { topology: 'spherical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false };

type Pt = [number, number];
type Path = Pt[] & { width?: number };
/** Records every path as its points, with the width of its first stroke (an arc's glow is 3.4 px). */
function pathsCtx(paths: Path[]): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  let cur: Path = [];
  const target: Record<string, unknown> = {
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    beginPath: () => { cur = []; paths.push(cur); }, closePath: () => {},
    moveTo: (x: number, y: number) => { cur.push([x, y]); }, lineTo: (x: number, y: number) => { cur.push([x, y]); },
    quadraticCurveTo: () => {}, arc: () => {},
    stroke: () => { if (cur.width === undefined) cur.width = target.lineWidth as number; }, fill: () => {}, fillRect: () => {}, clearRect: () => {}, drawImage: () => {}, setTransform: () => {},
  };
  return new Proxy(target, { get: (t, k: string) => t[k], set: (t, k: string, v: unknown) => { t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
}

const scene = (t: number, phase: AuraPhase, level = 0): AuraScene => ({
  w: W, h: H, cx: CX, cy: CY, r: R, t, dt: 1 / 60, level, onset: 0, onsetFired: false,
  bands: new Float32Array(BAND_COUNT), phase, color: '#a78bff',
});

/** The arcs drawn in one frame: stroked first at 3.4 px, one moveTo and seven kinks. */
const arcsOf = (paths: Path[]) => paths.filter(p => p.width === 3.4 && p.length === 8);
const fromCentre = (p: Pt) => Math.hypot(p[0] - CX, p[1] - CY);

afterEach(() => { localStorage.removeItem('mnemo:graph_topology'); });

describe('the neural light follows what she does', () => {
  it('while she listens, arcs run from the nodes INTO her rim, and light it', () => {
    const painter = createNeuralAura(7, SPHERE);
    let landed = 0, maxRim = 0;
    for (let f = 0; f < 180; f++) {
      const paths: Path[] = [];
      painter.paint(pathsCtx(paths), scene(f / 60, 'listening'));
      maxRim = Math.max(maxRim, painter.rimLight());
      for (const arc of arcsOf(paths)) {
        const start = arc[0] as Pt, head = arc[7] as Pt;
        // Every arc starts out among the nodes, never on her.
        expect(fromCentre(start)).toBeGreaterThan(R * 1.2);
        if (Math.abs(fromCentre(head) - R * 1.02) < 1) landed++;
      }
    }
    expect(landed).toBeGreaterThan(10);
    expect(maxRim).toBeGreaterThan(0.3);
  });

  it('while she speaks, arcs leave her rim for the nodes', () => {
    const painter = createNeuralAura(7, SPHERE);
    let arcs = 0;
    for (let f = 0; f < 180; f++) {
      const paths: Path[] = [];
      painter.paint(pathsCtx(paths), scene(f / 60, 'speaking', 0.6));
      for (const arc of arcsOf(paths)) {
        arcs++;
        expect(fromCentre(arc[0] as Pt)).toBeCloseTo(R * 1.02, 0);
      }
      expect(painter.liveArcs()).toBeLessThanOrEqual(NEURAL_MAX_ARCS);
    }
    expect(arcs).toBeGreaterThan(10);
  });

  it('draws no arc at rest or while she thinks', () => {
    for (const phase of ['idle', 'thinking'] as const) {
      const painter = createNeuralAura(7, SPHERE);
      for (let f = 0; f < 120; f++) {
        const paths: Path[] = [];
        painter.paint(pathsCtx(paths), scene(f / 60, phase));
        expect(painter.liveArcs(), phase).toBe(0);
      }
    }
  });

  it('while a model loads, beats at irregular intervals', () => {
    const painter = createNeuralAura(7, SPHERE);
    const beats: number[] = [];
    let before = painter.rimLight();
    for (let f = 0; f < 360; f++) {
      painter.paint(pathsCtx([]), scene(f / 60, 'loading'));
      const now = painter.rimLight();
      if (now - before > 0.15) beats.push(f / 60);
      before = now;
    }
    expect(beats.length).toBeGreaterThan(5);
    const gaps = beats.slice(1).map((b, i) => b - (beats[i] as number));
    const mean = gaps.reduce((a, g) => a + g, 0) / gaps.length;
    const spread = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    // Erratic: the gaps differ from one beat to the next, by more than a frame or two.
    expect(spread).toBeGreaterThan(0.05);
  });

  it('at rest it beats not at all', () => {
    const painter = createNeuralAura(7, SPHERE);
    for (let f = 0; f < 120; f++) painter.paint(pathsCtx([]), scene(f / 60, 'idle'));
    expect(painter.rimLight()).toBeLessThan(0.02);
  });
});
