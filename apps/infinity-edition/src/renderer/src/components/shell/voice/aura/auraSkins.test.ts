// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraSkins — the five looks, run against a recording 2D context.
 *
 * What is pinned:
 *  - no painter ever hands the canvas a non-finite number or an alpha outside
 *    0..1, in any phase, at any loudness (a NaN coordinate paints nothing, and
 *    silently: the effect would just vanish);
 *  - each look REACTS: with her voice it puts more light away from the orb
 *    than in silence. The light at the orb itself (the shared core glow) is
 *    left out of the measure on purpose, so a painter that ignored her voice
 *    could not pass on the core glow's back;
 *  - each look's OWN reaction, on twins: two painters with the same history,
 *    one frame or one second apart in a single input. The global measure above
 *    let four mutants through (a warp with no light speed, a corona with flat
 *    flames, a vortex with no blast, pulses that ignore the voice): a look
 *    that lost its main reaction still brightened through its alpha and width;
 *  - the neural pulses spawn while she speaks and their pool never grows.
 */
import { describe, it, expect } from 'vitest';
import { createAuraPainter } from './auraSkins';
import { createNeuralAura, NEURAL_MAX_PULSES } from './auraNeural';
import { BAND_COUNT, type AuraPhase, type AuraScene } from './auraKit';
import type { OrbAuraId } from '../orbFaceConfig';

const LOOKS: OrbAuraId[] = ['neural', 'spectrum', 'vortex', 'warp', 'corona', 'particles'];
const PHASES: AuraPhase[] = ['idle', 'greeting', 'listening', 'thinking', 'speaking', 'loading'];
const W = 800, H = 600, CX = 400, CY = 300, R = 60;

interface Rec {
  bad: string[];
  ink: number;
  /** Length of the THIN strokes (streaks, links), whatever their alpha. */
  thinLen: number;
  /** Distance from the orb of every point of every filled path. */
  fillDist: number;
  fillN: number;
  /** Distance from the orb of every filled rectangle (vortex particles). */
  rectDist: number;
  rectN: number;
}

const newRec = (): Rec => ({ bad: [], ink: 0, thinLen: 0, fillDist: 0, fillN: 0, rectDist: 0, rectN: 0 });

/** A 2D context that records the light it is asked to paint FAR from the orb. */
function recordingCtx(rec: Rec): CanvasRenderingContext2D {
  let alpha = 1, lineWidth = 1;
  let path: Array<[number, number, boolean]> = []; // x, y, starts a sub-path
  const far = (x: number, y: number) => Math.hypot(x - CX, y - CY) > R * 1.4;
  const check = (name: string, args: unknown[]) => {
    for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) rec.bad.push(`${name}(${args.join(',')})`);
  };
  const gradient = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    createRadialGradient: (...a: number[]) => { check('createRadialGradient', a); return gradient; },
    createLinearGradient: (...a: number[]) => { check('createLinearGradient', a); return gradient; },
    beginPath: () => { path = []; },
    closePath: () => {},
    moveTo: (x: number, y: number) => { check('moveTo', [x, y]); path.push([x, y, true]); },
    lineTo: (x: number, y: number) => { check('lineTo', [x, y]); path.push([x, y, false]); },
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => { check('quadraticCurveTo', [a, b, x, y]); path.push([x, y, false]); },
    arc: (x: number, y: number, r: number, s: number, e: number) => {
      check('arc', [x, y, r, s, e]);
      if (r < 0) rec.bad.push(`arc radius ${r}`);
      path.push([x + r, y, true]);
    },
    stroke: () => {
      for (const [x, y] of path) if (far(x, y)) rec.ink += alpha * lineWidth;
      if (lineWidth < R * 0.05) {
        for (let i = 1; i < path.length; i++) {
          const p = path[i], q = path[i - 1];
          if (p && q && !p[2]) rec.thinLen += Math.hypot(p[0] - q[0], p[1] - q[1]);
        }
      }
    },
    fill: () => {
      for (const [x, y] of path) {
        if (far(x, y)) rec.ink += alpha;
        rec.fillDist += Math.hypot(x - CX, y - CY); rec.fillN++;
      }
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      check('fillRect', [x, y, w, h]);
      if (far(x + w / 2, y + h / 2)) rec.ink += alpha * Math.min(1, w * h / 4);
      if (w < 10) { rec.rectDist += Math.hypot(x + w / 2 - CX, y + h / 2 - CY); rec.rectN++; }
    },
    clearRect: (...a: number[]) => check('clearRect', a),
    drawImage: (_img: unknown, x: number, y: number, w: number, h: number) => {
      check('drawImage', [x, y, w, h]);
      if (far(x + w / 2, y + h / 2)) rec.ink += alpha * 2;
    },
    setTransform: () => {},
  };
  return new Proxy(target, {
    get: (t, k: string) => t[k],
    set: (t, k: string, v: unknown) => {
      if (k === 'globalAlpha') {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) rec.bad.push(`globalAlpha=${String(v)}`);
        alpha = Number(v);
      }
      if (k === 'lineWidth') {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) rec.bad.push(`lineWidth=${String(v)}`);
        lineWidth = Number(v);
      }
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function scene(phase: AuraPhase, level: number, t: number, onsetFired: boolean): AuraScene {
  const bands = new Float32Array(BAND_COUNT);
  if (level > 0) for (let i = 0; i < BAND_COUNT; i++) bands[i] = level * (0.4 + 0.6 * Math.abs(Math.sin(i + t)));
  return { w: W, h: H, cx: CX, cy: CY, r: R, t, dt: 1 / 60, level, onset: onsetFired ? 1 : level * 0.4, onsetFired, bands, phase, color: '#a78bff' };
}

/** Light painted far from the orb over the last `measure` of `frames` frames. */
function inkOf(id: OrbAuraId, phase: AuraPhase, level: number, frames = 180, measure = 60): Rec {
  const painter = createAuraPainter(id);
  if (!painter) throw new Error(`no painter for ${id}`);
  const warm: Rec = newRec();
  const rec: Rec = newRec();
  for (let f = 0; f < frames; f++) {
    // A syllable every 12 frames while speaking.
    const ctx = recordingCtx(f >= frames - measure ? rec : warm);
    painter.paint(ctx, scene(phase, level, f / 60, phase === 'speaking' && level > 0 && f % 12 === 0));
  }
  rec.bad.push(...warm.bad);
  return rec;
}

describe('createAuraPainter', () => {
  it('hands out a painter per look and nothing for none', () => {
    for (const id of LOOKS) expect(createAuraPainter(id)).not.toBeNull();
    expect(createAuraPainter('none')).toBeNull();
  });

  it('never shares state between two canvases', () => {
    expect(createAuraPainter('vortex')).not.toBe(createAuraPainter('vortex'));
  });
});

describe('every look stays finite', () => {
  for (const id of LOOKS) {
    it(`${id}: no NaN, no Infinity, no alpha outside 0..1, in any phase`, () => {
      for (const phase of PHASES) {
        for (const level of [0, 0.35, 1]) {
          const rec = inkOf(id, phase, level, 90, 30);
          expect(rec.bad, `${id} / ${phase} / ${level}`).toEqual([]);
        }
      }
    });
  }

  it('survives a degenerate box (zero-size canvas, zero radius) without a bad number', () => {
    for (const id of LOOKS) {
      const painter = createAuraPainter(id);
      const rec: Rec = newRec();
      const ctx = recordingCtx(rec);
      for (let f = 0; f < 20; f++) painter?.paint(ctx, { ...scene('speaking', 1, f / 60, f % 5 === 0), w: 0, h: 0, r: 0.0001 });
      expect(rec.bad, id).toEqual([]);
    }
  });
});

describe('every look reacts to her voice', () => {
  for (const id of LOOKS) {
    it(`${id}: puts more light away from the orb when she speaks than in silence`, () => {
      const silent = inkOf(id, 'speaking', 0);
      const loud = inkOf(id, 'speaking', 0.9);
      expect(loud.ink).toBeGreaterThan(silent.ink * 1.25);
    });
  }
});

/** Two painters of one look, fed the same history (they share their seeds). */
function twins(id: OrbAuraId, history: number) {
  const a = createAuraPainter(id), b = createAuraPainter(id);
  if (!a || !b) throw new Error(`no painter for ${id}`);
  for (let f = 0; f < history; f++) {
    const s = scene('speaking', 0, f / 60, false);
    a.paint(recordingCtx(newRec()), s);
    b.paint(recordingCtx(newRec()), s);
  }
  return [a, b] as const;
}

/** Paints `frames` frames into one record. */
function paintInto(p: { paint: (c: CanvasRenderingContext2D, s: AuraScene) => void }, frames: number, at: (f: number) => AuraScene): Rec {
  const rec = newRec();
  for (let f = 0; f < frames; f++) p.paint(recordingCtx(rec), at(f));
  return rec;
}

describe('each look, its own reaction (twins, one input apart)', () => {
  it('warp: the streaks stretch toward light speed when she speaks', () => {
    const [quiet, loud] = twins('warp', 30);
    const q = paintInto(quiet, 20, f => scene('speaking', 0, (30 + f) / 60, false));
    const l = paintInto(loud, 20, f => ({ ...scene('speaking', 0, (30 + f) / 60, false), level: 0.9 }));
    expect(l.thinLen).toBeGreaterThan(q.thinLen * 2);
  });

  it('corona: the flames rise with her voice and her spectrum', () => {
    const [quiet, loud] = twins('corona', 30);
    const q = paintInto(quiet, 1, () => scene('speaking', 0, 0.5, false));
    const l = paintInto(loud, 1, () => scene('speaking', 0.9, 0.5, false));
    expect(l.fillDist / l.fillN).toBeGreaterThan((q.fillDist / q.fillN) * 1.12);
  });

  it('vortex: a syllable attack throws the galaxy outward', () => {
    const [calm, struck] = twins('vortex', 60);
    const base = { ...scene('speaking', 0.6, 1, false), bands: new Float32Array(BAND_COUNT) };
    const c = paintInto(calm, 1, () => ({ ...base, onset: 0 }));
    const s = paintInto(struck, 1, () => ({ ...base, onset: 1, onsetFired: true }));
    expect(s.rectDist / s.rectN).toBeGreaterThan((c.rectDist / c.rectN) * 1.05);
  });

  it('particles: her voice pushes the cloud outward', () => {
    const [quiet, loud] = twins('particles', 30);
    const q = paintInto(quiet, 20, f => scene('speaking', 0, (30 + f) / 60, false));
    const l = paintInto(loud, 20, f => scene('speaking', 0.9, (30 + f) / 60, false));
    expect(l.rectDist / l.rectN).toBeGreaterThan((q.rectDist / q.rectN) * 1.15);
  });

  it('particles: while she listens the points flow into her', () => {
    const [still, listening] = twins('particles', 30);
    const a = paintInto(still, 30, f => scene('idle', 0, (30 + f) / 60, false));
    const b = paintInto(listening, 30, f => scene('listening', 0, (30 + f) / 60, false));
    expect(b.rectDist / b.rectN).toBeLessThan((a.rectDist / a.rectN) * 0.95);
  });

  it('neural: her voice sends more pulses down the map', () => {
    const quiet = createNeuralAura(), loud = createNeuralAura();
    let q = 0, l = 0;
    for (let f = 0; f < 90; f++) {
      quiet.paint(recordingCtx(newRec()), scene('speaking', 0, f / 60, false));
      loud.paint(recordingCtx(newRec()), { ...scene('speaking', 0, f / 60, false), level: 0.9 });
      q = Math.max(q, quiet.livePulses()); l = Math.max(l, loud.livePulses());
    }
    expect(l).toBeGreaterThan(q * 3);
  });
});

describe('neural pulses', () => {
  it('spawn while she speaks, and their pool never grows past its size', () => {
    const painter = createNeuralAura();
    const rec: Rec = newRec();
    let max = 0;
    for (let f = 0; f < 600; f++) {
      painter.paint(recordingCtx(rec), scene('speaking', 1, f / 60, f % 4 === 0));
      max = Math.max(max, painter.livePulses());
    }
    expect(max).toBeGreaterThan(10);
    expect(max).toBeLessThanOrEqual(NEURAL_MAX_PULSES);
  });

  it('stays nearly still at rest', () => {
    const painter = createNeuralAura();
    const rec: Rec = newRec();
    let max = 0;
    for (let f = 0; f < 120; f++) {
      painter.paint(recordingCtx(rec), scene('idle', 0, f / 60, false));
      max = Math.max(max, painter.livePulses());
    }
    expect(max).toBeLessThan(8);
  });
});
