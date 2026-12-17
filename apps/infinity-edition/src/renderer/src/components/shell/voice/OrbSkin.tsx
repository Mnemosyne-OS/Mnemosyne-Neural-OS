// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbSkin — the voice orb's ABSTRACT living skins: glowing animated spheres as
 * an alternative to the expressive face (OrbFace). Six looks: aurora (flowing
 * ribbons), nebula (drifting color clouds), plasma (energy beam + core), halo
 * (orbiting ring), constellation (a twinkling micro neural map), storm (a
 * core with gyroscope rings and arcs that run in while she listens and out
 * while she speaks) and particles (a turning sphere of points that bristles
 * with her voice, orbParticles). Three more (mercury, prism, lava) are drawn
 * by a fragment shader in OrbShaderSkin; OrbSkin hands them over.
 *
 * All SVG, one rAF loop per mounted orb that mutates attributes directly (no
 * per-frame React state). Motion tracks the assistant's phase — slow breathing
 * at rest, faster while thinking — and while speaking the amplitude is driven
 * by the live TTS loudness (getTtsLevel), so the orb visibly "carries" the
 * voice. `still` paints a single deterministic frame instead of animating
 * (settings thumbnails). The state color arrives via `color`, exactly like
 * OrbFace/InfinityLoader.
 */
import { useEffect, useId, useRef, type ReactElement } from 'react';
import { getTtsLevel } from '../../widgets/chat/useTextToSpeech';
import { isShaderSkin, type OrbShaderSkinId, type OrbSkinId } from './orbFaceConfig';
import { createOrbPacer } from './orbPacing';
import { ORB_PHASE_SPEED as SPEED, type OrbPhase as Phase } from './orbPhaseTime';
import { OrbShaderSkin } from './OrbShaderSkin';
import { makeOrbParticles, orbParticleFrame } from '@mnemosyne_os/avatar/orbParticles';

// Fixed secondary hues shared by the skins (the primary hue is the state color).
const CYAN = '#4ee1ff', VIOLET = '#a78bff', PINK = '#ff8bd0', CORE = '#eaf6ff';

interface SkinProps { uid: string; phase: Phase; color: string; still: boolean }

/** One shared rAF driver: accumulates phase-scaled time (speed changes never
 *  jump because t only integrates), smooths the live TTS level, and hands both
 *  to the painter. `still` paints a single frame at a fixed t and stops. */
function useOrbAnim(paint: (t: number, lvl: number) => void, phase: Phase, still: boolean): void {
  const paintRef = useRef(paint); paintRef.current = paint;
  const phaseRef = useRef(phase); phaseRef.current = phase;
  useEffect(() => {
    if (still) { paintRef.current(2.5, 0); return; }
    let raf = 0, t = 0, lvl = 0, last = performance.now();
    // Gives the frame back to a drag or a struggling board (orbPacing).
    const pacer = createOrbPacer();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      t += dt * (SPEED[phaseRef.current] ?? 1);
      const target = phaseRef.current === 'speaking' ? Math.min(1, getTtsLevel() * 1.6) : 0;
      lvl += (target - lvl) * 0.22;
      if (pacer.shouldPaint(now)) paintRef.current(t, lvl);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [still]);
}

/** Horizontal sine ribbon across the 120-viewBox, edge-tapered so it hugs the
 *  sphere instead of slamming into the clip. */
function wavePath(t: number, amp: number, yBase: number, k: number, ph: number): string {
  let d = '';
  for (let x = 4; x <= 116; x += 4) {
    const taper = Math.sin(((x - 4) / 112) * Math.PI);
    const y = yBase + Math.sin(x * k + t + ph) * amp * taper;
    d += (d ? ' L ' : 'M ') + x.toFixed(1) + ',' + y.toFixed(1);
  }
  return d;
}

// ── Aurora — three flowing ribbons through a glass sphere ────────────────────
function AuroraSkin({ uid, phase, color, still }: SkinProps) {
  const p1 = useRef<SVGPathElement>(null);
  const p2 = useRef<SVGPathElement>(null);
  const p3 = useRef<SVGPathElement>(null);
  useOrbAnim((t, lvl) => {
    const breathe = 1 + 0.18 * Math.sin(t * 0.9);
    const amp = (7 + lvl * 15) * breathe;
    p1.current?.setAttribute('d', wavePath(t, amp, 52 + 3 * Math.sin(t * 0.5), 0.075, 0));
    p2.current?.setAttribute('d', wavePath(t * 1.25, amp * 0.8, 62, 0.095, 2.1));
    p3.current?.setAttribute('d', wavePath(t * 0.8, amp * 0.65, 70 + 2 * Math.sin(t * 0.6 + 1), 0.06, 4.2));
  }, phase, still);
  return (
    <g clipPath={`url(#oc${uid})`}>
      <defs>
        <linearGradient id={`ag${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={color} stopOpacity="0" />
          <stop offset="30%" stopColor={color} />
          <stop offset="55%" stopColor={CYAN} />
          <stop offset="78%" stopColor={VIOLET} />
          <stop offset="100%" stopColor={VIOLET} stopOpacity="0" />
        </linearGradient>
        <filter id={`af${uid}`} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>
      <g filter={`url(#af${uid})`} style={{ mixBlendMode: 'screen' }}>
        <path ref={p1} d={wavePath(2.5, 8, 52, 0.075, 0)} fill="none" stroke={`url(#ag${uid})`} strokeWidth={4.4} strokeLinecap="round" opacity={0.9} />
        <path ref={p2} d={wavePath(3.1, 6.4, 62, 0.095, 2.1)} fill="none" stroke={`url(#ag${uid})`} strokeWidth={3.2} strokeLinecap="round" opacity={0.65} />
        <path ref={p3} d={wavePath(2, 5.2, 70, 0.06, 4.2)} fill="none" stroke={`url(#ag${uid})`} strokeWidth={2.4} strokeLinecap="round" opacity={0.45} />
      </g>
    </g>
  );
}

// ── Nebula — blurred color clouds drifting on Lissajous paths ────────────────
const NEBULA_BLOBS = [
  { r: 26, fx: 0.9, fy: 1.3, px: 0, py: 1.1, ax: 16, ay: 10 },
  { r: 22, fx: 1.2, fy: 0.7, px: 2.2, py: 3.6, ax: 18, ay: 12 },
  { r: 20, fx: 0.7, fy: 1.05, px: 4.1, py: 0.4, ax: 14, ay: 14 },
  { r: 24, fx: 1.05, fy: 0.85, px: 5.3, py: 2.4, ax: 17, ay: 9 },
];

function NebulaSkin({ uid, phase, color, still }: SkinProps) {
  const b0 = useRef<SVGCircleElement>(null);
  const b1 = useRef<SVGCircleElement>(null);
  const b2 = useRef<SVGCircleElement>(null);
  const b3 = useRef<SVGCircleElement>(null);
  const refs = [b0, b1, b2, b3];
  const hues = [color, CYAN, PINK, VIOLET];
  useOrbAnim((t, lvl) => {
    NEBULA_BLOBS.forEach((b, i) => {
      const el = refs[i]?.current;
      if (!el) return;
      el.setAttribute('cx', (60 + Math.sin(t * b.fx + b.px) * b.ax).toFixed(1));
      el.setAttribute('cy', (60 + Math.cos(t * b.fy + b.py) * b.ay).toFixed(1));
      el.setAttribute('r', (b.r * (1 + lvl * 0.35 + 0.06 * Math.sin(t * 1.7 + i))).toFixed(1));
    });
  }, phase, still);
  return (
    <g clipPath={`url(#oc${uid})`}>
      <defs>
        {hues.map((h, i) => (
          <radialGradient key={i} id={`ng${uid}${i}`}>
            <stop offset="0%" stopColor={h} stopOpacity="0.85" />
            <stop offset="70%" stopColor={h} stopOpacity="0.25" />
            <stop offset="100%" stopColor={h} stopOpacity="0" />
          </radialGradient>
        ))}
        <filter id={`nf${uid}`} x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5" /></filter>
      </defs>
      <g filter={`url(#nf${uid})`} style={{ mixBlendMode: 'screen' }}>
        {NEBULA_BLOBS.map((b, i) => <circle key={i} ref={refs[i]} cx={60} cy={60} r={b.r} fill={`url(#ng${uid}${i})`} />)}
      </g>
    </g>
  );
}

// ── Plasma — horizontal energy beam, pulsing core, gradient rim ──────────────
function PlasmaSkin({ uid, phase, color, still }: SkinProps) {
  const beam = useRef<SVGPathElement>(null);
  const core = useRef<SVGCircleElement>(null);
  const glow = useRef<SVGCircleElement>(null);
  useOrbAnim((t, lvl) => {
    const amp = 1.6 + lvl * 6 + 0.5 * Math.sin(t * 2.3);
    beam.current?.setAttribute('d', wavePath(t * 1.4, amp, 60, 0.11, 0));
    const r = 3.2 + lvl * 5 + 0.5 * Math.sin(t * 3.1);
    core.current?.setAttribute('r', r.toFixed(2));
    glow.current?.setAttribute('r', (r * 3.4).toFixed(2));
  }, phase, still);
  return (
    <g>
      <defs>
        <linearGradient id={`pb${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={color} stopOpacity="0" />
          <stop offset="18%" stopColor={color} stopOpacity="0.9" />
          <stop offset="50%" stopColor={CORE} />
          <stop offset="82%" stopColor={color} stopOpacity="0.9" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`pg${uid}`}>
          <stop offset="0%" stopColor={CORE} stopOpacity="0.9" />
          <stop offset="40%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`pr${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={CYAN} stopOpacity="0.5" />
          <stop offset="55%" stopColor={color} stopOpacity="0.12" />
          <stop offset="100%" stopColor={VIOLET} stopOpacity="0.5" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#oc${uid})`}>
        <circle ref={glow} cx={60} cy={60} r={11} fill={`url(#pg${uid})`} />
        <path ref={beam} d={wavePath(3.5, 1.6, 60, 0.11, 0)} fill="none" stroke={`url(#pb${uid})`} strokeWidth={2.4} strokeLinecap="round" />
        <circle ref={core} cx={60} cy={60} r={3.2} fill={CORE} />
      </g>
      <circle cx={60} cy={60} r={50} fill="none" stroke={`url(#pr${uid})`} strokeWidth={1.6} />
    </g>
  );
}

// ── Halo — breathing ring with two particles on a tilted orbit ───────────────
function HaloSkin({ uid, phase, color, still }: SkinProps) {
  const ring = useRef<SVGCircleElement>(null);
  const inner = useRef<SVGCircleElement>(null);
  const dotA = useRef<SVGCircleElement>(null);
  const dotB = useRef<SVGCircleElement>(null);
  useOrbAnim((t, lvl) => {
    const r = 30 + 2.4 * Math.sin(t * 0.9) + lvl * 6;
    if (ring.current) {
      ring.current.setAttribute('r', r.toFixed(2));
      ring.current.setAttribute('stroke-width', (2.6 + lvl * 3).toFixed(2));
    }
    inner.current?.setAttribute('r', (r * 0.72).toFixed(2));
    const place = (dot: SVGCircleElement | null, ang: number) => {
      if (!dot) return;
      const depth = (Math.sin(ang) + 1) / 2;                 // 0 back → 1 front
      dot.setAttribute('cx', (60 + Math.cos(ang) * r).toFixed(2));
      dot.setAttribute('cy', (60 + Math.sin(ang) * r * 0.42).toFixed(2));
      dot.setAttribute('r', (1.6 + 1.6 * depth).toFixed(2));
      dot.setAttribute('opacity', (0.35 + 0.65 * depth).toFixed(2));
    };
    place(dotA.current, t * 1.15);
    place(dotB.current, t * 1.15 + Math.PI * 0.72);
  }, phase, still);
  return (
    <g>
      <defs>
        <radialGradient id={`hg${uid}`}>
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="70%" stopColor={color} stopOpacity="0.06" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <filter id={`hf${uid}`} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.4" /></filter>
      </defs>
      <circle ref={inner} cx={60} cy={60} r={22} fill={`url(#hg${uid})`} />
      <g filter={`url(#hf${uid})`}>
        <circle ref={ring} cx={60} cy={60} r={30} fill="none" stroke={color} strokeWidth={2.6} opacity={0.85} />
      </g>
      <circle ref={dotA} cx={90} cy={60} r={2.4} fill={CORE} />
      <circle ref={dotB} cx={38} cy={68} r={2} fill={CYAN} />
    </g>
  );
}

// ── Constellation — a twinkling micro neural map inside the sphere ───────────
const C_NODES: ReadonlyArray<readonly [number, number]> = [
  [44, 36], [72, 30], [90, 54], [78, 82], [52, 88], [30, 68], [36, 46], [62, 58], [86, 68],
];
const C_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 8], [8, 3], [3, 4], [4, 5], [5, 6], [6, 0], [6, 7], [7, 1], [7, 3], [7, 5],
];

function ConstellationSkin({ uid, phase, color, still }: SkinProps) {
  const nodeRefs = useRef<Array<SVGCircleElement | null>>([]);
  const edgeRefs = useRef<Array<SVGLineElement | null>>([]);
  useOrbAnim((t, lvl) => {
    const pos: Array<[number, number]> = C_NODES.map(([bx, by], i) => [
      bx + 2.4 * Math.sin(t * (0.5 + (i % 3) * 0.17) + i * 1.7),
      by + 2.4 * Math.cos(t * (0.6 + (i % 4) * 0.13) + i * 2.1),
    ]);
    pos.forEach(([x, y], i) => {
      const el = nodeRefs.current[i];
      if (!el) return;
      const twinkle = 0.55 + 0.45 * Math.sin(t * 1.9 + i * 2.4);
      el.setAttribute('cx', x.toFixed(1));
      el.setAttribute('cy', y.toFixed(1));
      el.setAttribute('r', ((i === 7 ? 3 : 1.9) + twinkle * 0.9 + lvl * 2).toFixed(2));
      el.setAttribute('opacity', (0.45 + 0.55 * twinkle).toFixed(2));
    });
    C_EDGES.forEach(([a, b], i) => {
      const el = edgeRefs.current[i];
      const pa = pos[a], pb = pos[b];
      if (!el || !pa || !pb) return;
      el.setAttribute('x1', pa[0].toFixed(1)); el.setAttribute('y1', pa[1].toFixed(1));
      el.setAttribute('x2', pb[0].toFixed(1)); el.setAttribute('y2', pb[1].toFixed(1));
      el.setAttribute('opacity', (0.16 + 0.14 * Math.sin(t * 1.1 + i) + lvl * 0.3).toFixed(2));
    });
  }, phase, still);
  return (
    <g clipPath={`url(#oc${uid})`}>
      {C_EDGES.map(([a, b], i) => (
        <line key={i} ref={el => { edgeRefs.current[i] = el; }}
          x1={C_NODES[a]?.[0]} y1={C_NODES[a]?.[1]} x2={C_NODES[b]?.[0]} y2={C_NODES[b]?.[1]}
          stroke={color} strokeWidth={0.9} opacity={0.25} />
      ))}
      {C_NODES.map(([x, y], i) => (
        <circle key={i} ref={el => { nodeRefs.current[i] = el; }}
          cx={x} cy={y} r={i === 7 ? 3 : 2} fill={i % 3 === 1 ? CYAN : color}
          style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
      ))}
    </g>
  );
}

// ── Storm (doc 31 §14.14) ─────────────────────────────────────────────────
// An orb that matches the light behind it: the neural light's arcs and gyro,
// inside her. A bright core, three rings turning
// like a gyroscope, nodes on a sphere that turns with them, and jagged arcs
// between the core and the nodes: INTO the core while she listens, OUT of it
// while she speaks (louder = faster), hopping at speed while she thinks, and an
// erratic heartbeat of the core while a model loads.

/** Arcs and nodes in the storm. */
const S_ARCS = 6;
const S_NODES = 12;
/** Kinks in an arc. */
const S_KINKS = 6;

/** Nodes on a sphere of radius 37, spread by the golden angle. */
const S_SPHERE: ReadonlyArray<readonly [number, number, number]> = Array.from({ length: S_NODES }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / S_NODES;
  const rad = Math.sqrt(1 - y * y);
  const a = i * 2.399963;
  return [Math.cos(a) * rad * 37, y * 37, Math.sin(a) * rad * 37] as const;
});

/** The three gyroscope rings, as planes: each ring is a circle of radius 42 in that plane. */
const S_RINGS: ReadonlyArray<(c: number, s: number) => readonly [number, number, number]> = [
  (c, s) => [c * 42, 0, s * 42],
  (c, s) => [c * 42, s * 42, 0],
  (c, s) => [c * 42, s * 42 * 0.866, s * 42 * 0.5],
];

/** Respawn delay (skin-time) of an arc that finished, per phase: idle is sparse, the rest busy. */
function stormDelay(phase: Phase, r: number): number {
  switch (phase) {
    case 'idle': return 0.35 + r * 1.1;
    case 'loading': return 0.1 + r * 0.5;
    case 'thinking': return r * 0.05;
    default: return r * 0.12;
  }
}

/** A tiny seeded generator: a still thumbnail paints the same frame every time. */
function stormRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function StormSkin({ uid, phase, color, still }: SkinProps) {
  const ringRefs = useRef<Array<SVGPathElement | null>>([]);
  const nodeRefs = useRef<Array<SVGCircleElement | null>>([]);
  const glowRefs = useRef<Array<SVGPathElement | null>>([]);
  const boltRefs = useRef<Array<SVGPathElement | null>>([]);
  const coreRef = useRef<SVGCircleElement | null>(null);
  const haloRef = useRef<SVGCircleElement | null>(null);
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const st = useRef({
    rnd: stormRng(7),
    arcs: Array.from({ length: S_ARCS }, (_, i) => ({ node: (i * 5) % S_NODES, age: -i * 0.09, dur: 0.42, landed: false })),
    last: 0, beat: 0, nextBeat: 0, flash: 0,
  }).current;

  useOrbAnim((t, lvl) => {
    const ph = phaseRef.current;
    const dt = Math.min(0.1, Math.max(0, t - st.last));
    st.last = t;
    const rnd = st.rnd;

    // Loading: the core beats at random intervals and random strengths.
    if (ph === 'loading' && t >= st.nextBeat) {
      st.beat = 0.35 + rnd() * 0.65;
      st.nextBeat = t + 0.05 + rnd() * 0.28;
    }
    st.beat *= Math.exp(-dt * 7);

    // The gyroscope: the whole sphere turns on two axes, kicked by a beat.
    const ay = t * 0.9 + st.beat * 0.4, ax = t * 0.55 + 0.4;
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
    const turn = (p: readonly [number, number, number]): [number, number, number] => {
      const x1 = p[0] * cy - p[2] * sy, z1 = p[0] * sy + p[2] * cy;
      return [x1, p[1] * cx - z1 * sx, p[1] * sx + z1 * cx];
    };
    const ringOpacity = 0.18 + lvl * 0.3 + st.beat * 0.3;
    S_RINGS.forEach((ring, k) => {
      const el = ringRefs.current[k];
      if (!el) return;
      let d = '';
      for (let j = 0; j <= 36; j++) {
        const a = (j / 36) * Math.PI * 2;
        const q = turn(ring(Math.cos(a), Math.sin(a)));
        d += (j ? ' L ' : 'M ') + (60 + q[0]).toFixed(1) + ',' + (60 + q[1]).toFixed(1);
      }
      el.setAttribute('d', d);
      el.setAttribute('opacity', ringOpacity.toFixed(2));
    });
    const pos = S_SPHERE.map(p => turn(p));
    pos.forEach(([x, y, z], i) => {
      const el = nodeRefs.current[i];
      if (!el) return;
      const front = (z + 37) / 74;
      el.setAttribute('cx', (60 + x).toFixed(1));
      el.setAttribute('cy', (60 + y).toFixed(1));
      el.setAttribute('r', (1.1 + front * 1.3 + lvl * 0.8).toFixed(2));
      el.setAttribute('opacity', (0.3 + front * 0.6).toFixed(2));
    });

    // Arcs: into the core while she listens, out of it otherwise.
    const inward = ph === 'listening';
    const pace = ph === 'speaking' ? 1 + lvl * 2.2 : ph === 'thinking' ? 2.4 : 1;
    st.arcs.forEach((arc, i) => {
      arc.age += dt * pace;
      if (arc.age > arc.dur) {
        // A node seen from the side, not one in front of her core: its arc must read.
        arc.node = Math.floor(rnd() * S_NODES);
        for (let k = 0; k < 8; k++) {
          const p = pos[arc.node];
          if (p && Math.hypot(p[0], p[1]) > 24) break;
          arc.node = Math.floor(rnd() * S_NODES);
        }
        arc.age = -stormDelay(ph, rnd());
        arc.dur = ph === 'loading' ? 0.12 + rnd() * 0.12 : 0.36 + rnd() * 0.12;
        arc.landed = false;
      }
      const glow = glowRefs.current[i], bolt = boltRefs.current[i];
      if (!glow || !bolt) return;
      const n = pos[arc.node];
      if (arc.age < 0 || !n) { glow.setAttribute('opacity', '0'); bolt.setAttribute('opacity', '0'); return; }
      const growEnd = arc.dur * 0.45;
      const grow = Math.min(1, arc.age / growEnd);
      const fade = arc.age <= growEnd ? 1 : Math.max(0, 1 - (arc.age - growEnd) / (arc.dur - growEnd));
      if (!arc.landed && grow >= 1) { arc.landed = true; if (inward) st.flash = 1; }
      if (!inward && arc.age < dt * pace * 1.5) st.flash = Math.max(st.flash, 0.6);
      const nx = 60 + n[0], ny = 60 + n[1];
      const x0 = inward ? nx : 60, y0 = inward ? ny : 60;
      const x1 = inward ? 60 : nx, y1 = inward ? 60 : ny;
      const hx = x0 + (x1 - x0) * grow, hy = y0 + (y1 - y0) * grow;
      const len = Math.hypot(hx - x0, hy - y0);
      if (len < 1) { glow.setAttribute('opacity', '0'); bolt.setAttribute('opacity', '0'); return; }
      const px = -(hy - y0) / len, py = (hx - x0) / len;
      let d = 'M ' + x0.toFixed(1) + ',' + y0.toFixed(1);
      for (let k = 1; k < S_KINKS; k++) {
        const f = k / S_KINKS;
        const off = (rnd() - 0.5) * len * 0.32 * Math.sin(Math.PI * f);
        d += ' L ' + (x0 + (hx - x0) * f + px * off).toFixed(1) + ',' + (y0 + (hy - y0) * f + py * off).toFixed(1);
      }
      d += ' L ' + hx.toFixed(1) + ',' + hy.toFixed(1);
      glow.setAttribute('d', d); bolt.setAttribute('d', d);
      glow.setAttribute('opacity', (0.55 * fade).toFixed(2));
      bolt.setAttribute('opacity', (0.95 * fade).toFixed(2));
    });
    st.flash *= Math.exp(-dt * 5);

    // The core: breathes, takes the flashes and the beats.
    const core = coreRef.current, halo = haloRef.current;
    const pulse = st.flash + st.beat + lvl;
    if (core) core.setAttribute('r', (4.2 + 0.8 * Math.sin(t * 2.2) + pulse * 3.2).toFixed(2));
    if (halo) {
      halo.setAttribute('r', (13 + pulse * 9).toFixed(1));
      halo.setAttribute('opacity', Math.min(1, 0.4 + pulse * 0.5).toFixed(2));
    }
  }, phase, still);

  return (
    <g clipPath={`url(#oc${uid})`}>
      <defs>
        <radialGradient id={`sc${uid}`}>
          <stop offset="0%" stopColor={CORE} stopOpacity="0.9" />
          <stop offset="35%" stopColor={color} stopOpacity="0.55" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle ref={haloRef} cx={60} cy={60} r={13} fill={`url(#sc${uid})`} opacity={0.4} />
      {S_RINGS.map((_, k) => (
        <path key={k} ref={el => { ringRefs.current[k] = el; }} d="M 60,60" fill="none"
          stroke={k === 1 ? CYAN : color} strokeWidth={0.7} opacity={0.2} />
      ))}
      {S_SPHERE.map((_, i) => (
        <circle key={i} ref={el => { nodeRefs.current[i] = el; }} cx={60} cy={60} r={1.5}
          fill={i % 4 === 1 ? CYAN : color} style={{ filter: `drop-shadow(0 0 2px ${color})` }} />
      ))}
      {Array.from({ length: S_ARCS }, (_, i) => (
        <g key={i}>
          <path ref={el => { glowRefs.current[i] = el; }} d="M 60,60" fill="none" stroke={color}
            strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" opacity={0}
            style={{ filter: `drop-shadow(0 0 2px ${color})` }} />
          <path ref={el => { boltRefs.current[i] = el; }} d="M 60,60" fill="none" stroke={CORE}
            strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" opacity={0} />
        </g>
      ))}
      <circle ref={coreRef} cx={60} cy={60} r={4.2} fill={CORE} style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
    </g>
  );
}

// ── Particles — the backdrop woman's points, as an orb ────────────────────────
// The backdrop woman's companion: the same voice level moves her lips and
// makes it bristle.
const PARTICLE_CLOUD = makeOrbParticles();

function ParticlesSkin({ uid, phase, color, still }: SkinProps) {
  const back = useRef<SVGPathElement>(null);
  const mid = useRef<SVGPathElement>(null);
  const front = useRef<SVGPathElement>(null);
  const core = useRef<SVGPathElement>(null);
  useOrbAnim((t, lvl) => {
    const f = orbParticleFrame(PARTICLE_CLOUD, t, lvl, phase === 'listening' ? 1 : 0);
    back.current?.setAttribute('d', f.back);
    mid.current?.setAttribute('d', f.mid);
    front.current?.setAttribute('d', f.front);
    core.current?.setAttribute('d', f.core);
  }, phase, still);
  const first = orbParticleFrame(PARTICLE_CLOUD, 2.5, 0, 0);
  return (
    <g clipPath={`url(#oc${uid})`}>
      <path ref={back} d={first.back} fill={color} opacity={0.3} />
      <path ref={mid} d={first.mid} fill={color} opacity={0.6} />
      <path ref={front} d={first.front} fill={CYAN} opacity={0.85} style={{ filter: `drop-shadow(0 0 1.5px ${color})` }} />
      <path ref={core} d={first.core} fill={CORE} opacity={0.9} style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
    </g>
  );
}

const SKINS: Record<Exclude<OrbSkinId, 'face' | OrbShaderSkinId>, (p: SkinProps) => ReactElement> = {
  aurora: AuroraSkin, nebula: NebulaSkin, plasma: PlasmaSkin, halo: HaloSkin, constellation: ConstellationSkin, storm: StormSkin,
  particles: ParticlesSkin,
};

export function OrbSkin({ skin, phase, color, size = 150, still = false }: {
  skin: Exclude<OrbSkinId, 'face'>; phase: Phase; color: string; size?: number; still?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  // Mercury, prism and lava are drawn by a fragment shader, not in this SVG.
  // Keyed by skin: a new pick starts fresh, even after the previous one fell back to its disc.
  if (isShaderSkin(skin)) return <OrbShaderSkin key={skin} skin={skin} phase={phase} color={color} size={size} still={still} />;
  const Inner = SKINS[skin];
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" style={{ overflow: 'visible' }} aria-hidden>
      <defs>
        <clipPath id={`oc${uid}`}><circle cx={60} cy={60} r={50.5} /></clipPath>
        <radialGradient id={`ov${uid}`} cx="38%" cy="26%" r="60%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.14" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={60} cy={60} r={52} fill="#0d0a17" />
      <Inner uid={uid} phase={phase} color={color} still={still} />
      {/* Glass volume: top-left sheen + a faint rim, shared by every skin. */}
      <circle cx={60} cy={60} r={52} fill={`url(#ov${uid})`} pointerEvents="none" />
      <circle cx={60} cy={60} r={51.2} fill="none" stroke="#ffffff" strokeOpacity={0.1} strokeWidth={1.1} />
    </svg>
  );
}
