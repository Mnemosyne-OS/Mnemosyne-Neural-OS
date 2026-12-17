// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * auraNeural — her neural map, around her, firing when she speaks.
 *
 * The figure comes from the Neural Map's math (canvas/neuralShapeCloud), turning
 * slowly in 3D with the orb at its centre. Without `figure` it is the one the
 * person chose in the Neural Map widget; OrbAura always pins a sphere (doc 31
 * §14.14: the map's Rössler drew one line beside the orb). Field note 2026-10-14: the canvas background layer drew this map
 * behind the orb and "the effect is nice", but it ran for the whole board and
 * all session. Here it exists only while the orb is open, with 200 nodes.
 *
 * What makes it react:
 *  - speaking: synaptic pulses leave the orb and travel OUTWARD along the
 *    links, a burst on every syllable attack, a shockwave that lights the nodes
 *    it crosses, and the spectrum brightens rings by distance (low voice near
 *    the orb, bright consonants at the rim);
 *  - listening: pulses travel INWARD, the map gathers what you say;
 *  - thinking: the map spins faster and sparks hop at random.
 *
 * Arcs (doc 31 §14.14, Tony 2026-10-16: « quand l'écoute se fait l'électricité
 * entre dans l'orbe, quand ça parle elle part de l'orbe vers l'extérieur, quand
 * elle charge, pulsation erratique »): while she listens, jagged arcs run from
 * the outer nodes INTO her rim and light it as they land; while she speaks they
 * leave her rim for the nodes, and each one that lands sends a pulse outward;
 * while a model loads, the figure beats at random intervals and random strengths.
 *
 * Direction is decided on the PROJECTED distance from the orb, not in model
 * space: on a cylinder every node is at the same model radius, and "outward"
 * has to mean outward on the screen.
 *
 * @module shell/voice/aura/auraNeural
 */
import { buildShapeCloud, type ShapeConfig } from '../../../canvas/neuralShapeCloud';
import {
  BAND_COUNT, CORE, CYAN, clamp01, clearScene, drawGlow, mix, paintCoreGlow, seeded, strokeJaggedArc, TWO_PI,
  type AuraPainter, type AuraScene,
} from './auraKit';

const NODES = 200;
const NEIGHBORS = 3;
/** Pool sizes: the counts never grow, whatever she says. */
export const NEURAL_MAX_PULSES = 96;
const MAX_WAVES = 6;
const MAX_HOPS = 9;
/** Spawns allowed in one frame (a stalled frame must not dump a second of pulses). */
const MAX_SPAWNS_PER_FRAME = 18;
/** Arcs alive at once, between her rim and her nodes. */
export const NEURAL_MAX_ARCS = 14;
/** Seconds an arc takes to cross, then to fade once it has landed. */
const ARC_GROW_S = 0.16;
const ARC_FADE_S = 0.24;
/** Kinks in an arc: enough to read as electricity, few enough to stay cheap. */
const ARC_KINKS = 7;

interface Node { x: number; y: number; z: number; px: number; py: number; ps: number; d: number; e: number }
interface Link { a: number; b: number; e: number }
interface Pulse { alive: boolean; from: number; to: number; link: number; k: number; speed: number; dir: number; hops: number; hue: number }
interface Wave { alive: boolean; rad: number; str: number }
/** An arc: `dir` −1 runs from the node into her rim, +1 from her rim to the node. */
interface Arc { alive: boolean; node: number; dir: number; age: number; landed: boolean }

/** How fast the figure turns, per phase (a multiplier on the prime tumble). */
function spinOf(s: AuraScene): number {
  switch (s.phase) {
    case 'thinking': return 3.6;
    case 'speaking': return 1.3 + s.level * 1.8;
    case 'listening': return 0.8;
    case 'loading': return 0.5;
    case 'greeting': return 1.2;
    default: return 1;
  }
}

/** Pulses per second, and which way they travel (+1 out, −1 in, 0 anywhere). */
function flowOf(s: AuraScene): { rate: number; dir: number } {
  switch (s.phase) {
    case 'speaking': return { rate: 5 + s.level * 60, dir: 1 };
    case 'listening': return { rate: 14, dir: -1 };
    case 'thinking': return { rate: 26, dir: 0 };
    case 'loading': return { rate: 10, dir: 0 };
    default: return { rate: 2, dir: 1 };
  }
}

/** Arcs per second: in while she listens, out while she speaks (louder = more), none otherwise. */
function arcRateOf(s: AuraScene): { rate: number; dir: number } {
  switch (s.phase) {
    case 'listening': return { rate: 7, dir: -1 };
    case 'speaking': return { rate: 2 + s.level * 12, dir: 1 };
    default: return { rate: 0, dir: 1 };
  }
}

/**
 * The neural-map painter; `livePulses` / `liveArcs` let a test check the pools never grow.
 * `figure` pins the figure instead of reading the Neural Map's (the called orb
 * wears a sphere, doc 31 §14.14).
 */
export function createNeuralAura(seed = 7, figure?: ShapeConfig): AuraPainter & { livePulses(): number; liveArcs(): number; rimLight(): number } {
  const rnd = seeded(seed);
  let nodes: Node[] = [];
  let links: Link[] = [];
  /** Per node: [neighbour, link index] pairs. */
  let adj: Array<Array<[number, number]>> = [];
  let extent = 1;
  let tumble = { x: 0.0009, y: 0.0009 };
  let rotX = 0.35, rotY = 0;
  let spawnAcc = 0;
  const pulses: Pulse[] = Array.from({ length: NEURAL_MAX_PULSES }, () => ({ alive: false, from: 0, to: 0, link: 0, k: 0, speed: 1, dir: 1, hops: 0, hue: 0 }));
  const waves: Wave[] = Array.from({ length: MAX_WAVES }, () => ({ alive: false, rad: 0, str: 0 }));
  const arcs: Arc[] = Array.from({ length: NEURAL_MAX_ARCS }, () => ({ alive: false, node: 0, dir: 1, age: 0, landed: false }));
  let arcAcc = 0;
  /** Light on her rim: an arc landing in her, or leaving her, or a heartbeat. */
  let rim = 0;
  /** The loading heartbeat: its current strength, when the next one comes, and the painter's own clock. */
  let beat = 0, nextBeat = 0, clock = 0;

  const reshape = () => {
    const cloud = buildShapeCloud(NODES, NEIGHBORS, figure);
    // [DOC-31 §14.14] Centred on its own middle before it turns: eight of the
    // twenty figures are not centred on their origin (up to 35 % of their size,
    // measured), and projected as they were the whole cloud sat BESIDE the orb,
    // turning around a point next to her (field 2026-10-16: « l'animation est à
    // côté »). The middle is the centroid (measured against the per-axis median:
    // the centroid centres the visible dots better on 6 figures of 8). The scale
    // stays the figure's own: it keeps the size it had, only its place moves.
    const count = cloud.nodes.length || 1;
    const mx = cloud.nodes.reduce((a, p) => a + p.x, 0) / count;
    const my = cloud.nodes.reduce((a, p) => a + p.y, 0) / count;
    const mz = cloud.nodes.reduce((a, p) => a + p.z, 0) / count;
    nodes = cloud.nodes.map(p => ({ x: p.x - mx, y: p.y - my, z: p.z - mz, px: 0, py: 0, ps: 1, d: 0, e: 0 }));
    links = cloud.links.map(([a, b]) => ({ a, b, e: 0 }));
    adj = nodes.map(() => []);
    links.forEach((l, i) => { adj[l.a]?.push([l.b, i]); adj[l.b]?.push([l.a, i]); });
    extent = cloud.extent > 0 ? cloud.extent : 1;
    // A figure with no prime spin would stand still: keep the default tumble.
    tumble = {
      x: Math.abs(cloud.tumble.x) > 1e-6 ? cloud.tumble.x : 0.0009,
      y: Math.abs(cloud.tumble.y) > 1e-6 ? cloud.tumble.y : 0.0009,
    };
    for (const p of pulses) p.alive = false;
  };
  reshape();

  /** Tournament pick: the nearest (dir>0) or farthest (dir<0) of a few random nodes. */
  const pickStart = (dir: number): number => {
    let best = Math.floor(rnd() * nodes.length);
    if (dir === 0) return best;
    for (let i = 0; i < 6; i++) {
      const c = Math.floor(rnd() * nodes.length);
      const dc = nodes[c]?.d ?? 0, db = nodes[best]?.d ?? 0;
      if (dir > 0 ? dc < db : dc > db) best = c;
    }
    return best;
  };

  const nextHop = (at: number, dir: number): [number, number] | null => {
    const list = adj[at];
    const here = nodes[at];
    if (!list || !here || list.length === 0) return null;
    let count = 0, chosen: [number, number] | null = null;
    for (const pair of list) {
      const nd = nodes[pair[0]]?.d ?? 0;
      if (dir > 0 && nd <= here.d) continue;
      if (dir < 0 && nd >= here.d) continue;
      count++;
      if (rnd() * count < 1) chosen = pair; // reservoir sample: uniform among the valid hops
    }
    return chosen;
  };

  const spawn = (dir: number, speedBoost: number) => {
    const slot = pulses.find(p => !p.alive);
    if (!slot || nodes.length === 0) return;
    const from = pickStart(dir);
    const hop = nextHop(from, dir);
    if (!hop) return;
    slot.alive = true;
    slot.from = from; slot.to = hop[0]; slot.link = hop[1];
    slot.k = 0; slot.hops = 0; slot.dir = dir;
    slot.speed = (1.6 + speedBoost) * (0.75 + rnd() * 0.5);
    slot.hue = rnd() < 0.55 ? 0 : rnd() < 0.5 ? 1 : 2;
    const n = nodes[from];
    if (n) n.e = Math.max(n.e, 0.6);
  };

  /** Starts a pulse from `from` (an arc that landed there hands it over). */
  const spawnFrom = (from: number, dir: number, speedBoost: number) => {
    const slot = pulses.find(p => !p.alive);
    if (!slot) return;
    const hop = nextHop(from, dir);
    if (!hop) return;
    slot.alive = true;
    slot.from = from; slot.to = hop[0]; slot.link = hop[1];
    slot.k = 0; slot.hops = 0; slot.dir = dir;
    slot.speed = (1.6 + speedBoost) * (0.75 + rnd() * 0.5);
    slot.hue = 0;
  };

  /** A node an arc can reach: far out for one coming in, mid-way for one going out. */
  const arcNode = (dir: number, hole: number, R: number): number => {
    const lo = dir < 0 ? R * 0.55 : hole * 1.3, hi = dir < 0 ? Infinity : R * 0.75;
    for (let i = 0; i < 10; i++) {
      const c = Math.floor(rnd() * nodes.length);
      const d = nodes[c]?.d ?? 0;
      if (d >= lo && d <= hi) return c;
    }
    return -1;
  };

  const spawnArc = (dir: number, hole: number, R: number) => {
    const slot = arcs.find(x => !x.alive);
    if (!slot || nodes.length === 0) return;
    const node = arcNode(dir, hole, R);
    if (node < 0) return;
    slot.alive = true; slot.node = node; slot.dir = dir; slot.age = 0; slot.landed = false;
    if (dir > 0) rim = Math.min(1.2, rim + 0.18);
  };

  const fireWave = (str: number, r: number) => {
    const w = waves.find(x => !x.alive) ?? waves[0];
    if (!w) return;
    w.alive = true; w.rad = r; w.str = str;
  };

  // ── Loading: an erratic heartbeat ─────────────────────────────────
  const beatHeart = (s: AuraScene) => {
    clock += s.dt;
    if (s.phase === 'loading' && clock >= nextBeat) {
      beat = 0.08 + rnd() * 0.24;
      nextBeat = clock + 0.12 + rnd() * 0.55;
      rim = Math.min(1.2, rim + beat * 2.4);
      for (let i = 0; i < 5; i++) {
        const n = nodes[Math.floor(rnd() * nodes.length)];
        if (n) n.e = Math.max(n.e, 0.5 + rnd() * 0.5);
      }
    }
    beat *= Math.exp(-s.dt * 9);
  };

  // ── Turn and project ────────────────────────────────────────────────
  /** Turns the figure, projects every node, and returns the figure's radius on screen. */
  const turnAndProject = (s: AuraScene): number => {
    const spin = spinOf(s) * (1 + beat * 5);
    rotY = (rotY + tumble.y * 60 * 3 * spin * s.dt) % TWO_PI;
    rotX = (rotX + tumble.x * 60 * 1.6 * spin * s.dt) % TWO_PI;
    const R = s.r * 3.1 * (1 + 0.035 * Math.sin(s.t * 0.8) + 0.12 * s.level + 0.06 * s.onset + beat);
    const scale = R / extent;
    const focal = R * 2.4;
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX), cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    for (const n of nodes) {
      const rx = n.x * cosY - n.z * sinY;
      const rz1 = n.x * sinY + n.z * cosY;
      const ry = n.y * cosX - rz1 * sinX;
      const rz = n.y * sinX + rz1 * cosX;
      const depth = Math.max(-focal * 0.85, rz * scale);
      const k3 = focal / (focal + depth);
      n.px = s.cx + rx * k3 * scale;
      n.py = s.cy + ry * k3 * scale;
      n.ps = k3;
      n.d = Math.hypot(n.px - s.cx, n.py - s.cy);
      n.e *= Math.exp(-s.dt * 2.6);
    }
    return R;
  };

  // ── Pulses: spawn, travel, light what they cross ──────────────────
  const stepPulses = (s: AuraScene, flow: { rate: number; dir: number }, boost: number) => {
    spawnAcc = Math.min(MAX_SPAWNS_PER_FRAME, spawnAcc + flow.rate * s.dt);
    if (s.onsetFired && s.phase === 'speaking') spawnAcc = Math.min(MAX_SPAWNS_PER_FRAME, spawnAcc + 6 + s.level * 10);
    while (spawnAcc >= 1) { spawn(flow.dir, boost); spawnAcc -= 1; }
    if (s.phase === 'thinking' && rnd() < s.dt * 30) {
      const n = nodes[Math.floor(rnd() * nodes.length)];
      if (n) n.e = Math.max(n.e, 0.7);
    }
    for (const p of pulses) {
      if (!p.alive) continue;
      p.k += s.dt * p.speed;
      const l = links[p.link];
      if (l) l.e = Math.max(l.e, 0.9);
      while (p.alive && p.k >= 1) {
        const arrived = nodes[p.to];
        if (arrived) arrived.e = 1;
        p.hops++;
        const hop = p.hops < MAX_HOPS ? nextHop(p.to, p.dir) : null;
        if (!hop) { p.alive = false; if (p.dir < 0) rim = Math.min(1.2, rim + 0.08); break; }
        p.from = p.to; p.to = hop[0]; p.link = hop[1]; p.k -= 1;
      }
    }
  };

  // ── Arcs: spawn, cross, land ──────────────────────────────────────
  const stepArcs = (s: AuraScene, R: number, boost: number) => {
    const arcFlow = arcRateOf(s);
    arcAcc = Math.min(4, arcAcc + arcFlow.rate * s.dt);
    if (s.onsetFired && s.phase === 'speaking') arcAcc = Math.min(4, arcAcc + 1.5 + s.level * 2);
    while (arcAcc >= 1) { spawnArc(arcFlow.dir, s.r * 0.92, R); arcAcc -= 1; }
    for (const x of arcs) {
      if (!x.alive) continue;
      x.age += s.dt;
      if (!x.landed && x.age >= ARC_GROW_S) {
        x.landed = true;
        if (x.dir < 0) rim = Math.min(1.2, rim + 0.35);
        else {
          const n = nodes[x.node];
          if (n) n.e = 1;
          spawnFrom(x.node, 1, boost);
        }
      }
      if (x.age > ARC_GROW_S + ARC_FADE_S) x.alive = false;
    }
  };

  // ── Shockwaves on syllable attacks ────────────────────────────────
  const stepWaves = (s: AuraScene, R: number) => {
    if (s.onsetFired && s.phase === 'speaking') fireWave(0.55 + 0.45 * s.level, s.r);
    for (const w of waves) {
      if (!w.alive) continue;
      w.rad += s.dt * R * 1.5;
      w.str *= Math.exp(-s.dt * 1.5);
      if (w.rad > R * 1.4 || w.str < 0.03) { w.alive = false; continue; }
      const band = R * 0.09;
      for (const n of nodes) {
        const off = Math.abs(n.d - w.rad);
        if (off < band) n.e = Math.max(n.e, w.str * (1 - off / band));
      }
    }
  };

  // ── Links: three depth buckets, one stroke each ───────────────────
  const paintLinks = (ctx: CanvasRenderingContext2D, s: AuraScene, hole: number) => {
    const voice = 1 + s.level * 1.4 + s.onset * 0.4;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = s.color;
    const bucketAlpha = [0.06, 0.11, 0.18];
    const bucketWidth = [0.5, 0.8, 1.15];
    for (let b = 0; b < 3; b++) {
      ctx.globalAlpha = Math.min(0.6, (bucketAlpha[b] ?? 0.1) * voice);
      ctx.lineWidth = bucketWidth[b] ?? 1;
      ctx.beginPath();
      for (const l of links) {
        const na = nodes[l.a], nb = nodes[l.b];
        if (!na || !nb || (na.d < hole && nb.d < hole)) continue;
        const depth = Math.min(na.ps, nb.ps);
        const bucket = depth < 0.9 ? 0 : depth < 1.05 ? 1 : 2;
        if (bucket !== b) continue;
        ctx.moveTo(na.px, na.py);
        ctx.lineTo(nb.px, nb.py);
      }
      ctx.stroke();
    }
  };

  // Lit links: what the pulses and waves just crossed.
  const paintLitLinks = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    ctx.strokeStyle = mix(s.color, CORE, 0.55);
    for (let b = 0; b < 3; b++) {
      const lo = 0.05 + b * 0.3, hi = lo + 0.3;
      ctx.globalAlpha = Math.min(1, lo + 0.25);
      ctx.lineWidth = 1 + b * 0.5;
      ctx.beginPath();
      let any = false;
      for (const l of links) {
        if (l.e < lo || (b < 2 && l.e >= hi)) continue;
        const na = nodes[l.a], nb = nodes[l.b];
        if (!na || !nb) continue;
        ctx.moveTo(na.px, na.py);
        ctx.lineTo(nb.px, nb.py);
        any = true;
      }
      if (any) ctx.stroke();
    }
    for (const l of links) l.e *= Math.exp(-s.dt * 3.2);
  };

  // ── Wave rings ────────────────────────────────────────────────────
  const paintWaveRings = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    for (const w of waves) {
      if (!w.alive) continue;
      ctx.globalAlpha = w.str * 0.35;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.2 + 2.4 * w.str;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, w.rad, 0, TWO_PI); ctx.stroke();
      ctx.globalAlpha = w.str * 0.18;
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, w.rad * 0.93, 0, TWO_PI); ctx.stroke();
    }
  };

  // ── Nodes: base dots batched, hot nodes glow ──────────────────────
  const paintNodes = (ctx: CanvasRenderingContext2D, s: AuraScene, R: number, hole: number) => {
    ctx.fillStyle = s.color;
    for (let b = 0; b < 3; b++) {
      ctx.globalAlpha = 0.28 + b * 0.24;
      ctx.beginPath();
      for (const n of nodes) {
        if (n.d < hole) continue;
        const band = s.bands[Math.min(BAND_COUNT - 1, Math.floor(clamp01(n.d / (R * 1.05)) * BAND_COUNT))] ?? 0;
        const lit = 0.25 * n.ps + band * 0.9 + n.e * 0.6;
        const bucket = lit < 0.3 ? 0 : lit < 0.65 ? 1 : 2;
        if (bucket !== b) continue;
        const rad = 0.8 + 1.3 * n.ps + band * 1.2;
        ctx.moveTo(n.px + rad, n.py);
        ctx.arc(n.px, n.py, rad, 0, TWO_PI);
      }
      ctx.fill();
    }
    for (const n of nodes) {
      if (n.e < 0.12 || n.d < hole) continue;
      drawGlow(ctx, s.color, n.px, n.py, (10 + 26 * n.e) * n.ps, n.e * 0.8);
      drawGlow(ctx, CORE, n.px, n.py, (4 + 9 * n.e) * n.ps, n.e);
    }
  };

  // ── Pulse heads ───────────────────────────────────────────────────
  const paintPulseHeads = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    const hues = [CORE, CYAN, s.color];
    for (const p of pulses) {
      if (!p.alive) continue;
      const a = nodes[p.from], b = nodes[p.to];
      if (!a || !b) continue;
      const x = a.px + (b.px - a.px) * p.k, y = a.py + (b.py - a.py) * p.k;
      const size = (7 + 9 * s.level) * (a.ps + (b.ps - a.ps) * p.k);
      drawGlow(ctx, hues[p.hue] ?? CORE, x, y, size * 2.4, 0.5);
      drawGlow(ctx, CORE, x, y, size, 0.95);
    }
  };

  // ── Arcs between her rim and her nodes ────────────────────────────
  const paintArcs = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    ctx.lineCap = 'round';
    for (const x of arcs) {
      if (!x.alive) continue;
      const n = nodes[x.node];
      if (!n) continue;
      const dx = n.px - s.cx, dy = n.py - s.cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;
      const rx = s.cx + (dx / dist) * s.r * 1.02, ry = s.cy + (dy / dist) * s.r * 1.02;
      const grow = Math.min(1, x.age / ARC_GROW_S);
      const fade = x.age <= ARC_GROW_S ? 1 : Math.max(0, 1 - (x.age - ARC_GROW_S) / ARC_FADE_S);
      // In: from the node to her rim. Out: from her rim to the node.
      const x0 = x.dir < 0 ? n.px : rx, y0 = x.dir < 0 ? n.py : ry;
      const x1 = x.dir < 0 ? rx : n.px, y1 = x.dir < 0 ? ry : n.py;
      const hx = x0 + (x1 - x0) * grow, hy = y0 + (y1 - y0) * grow;
      strokeJaggedArc(ctx, x0, y0, hx, hy, ARC_KINKS, rnd, s.color, fade);
    }
  };

  // ── Her rim: what lands in her, what leaves her, the heartbeat ───
  const paintRim = (ctx: CanvasRenderingContext2D, s: AuraScene) => {
    if (rim > 0.02) {
      const glow = Math.min(1, rim);
      drawGlow(ctx, s.color, s.cx, s.cy, s.r * 2.1, glow * 0.6);
      ctx.globalAlpha = glow * 0.75;
      ctx.strokeStyle = CORE;
      ctx.lineWidth = 1.2 + 2.2 * glow;
      ctx.beginPath(); ctx.arc(s.cx, s.cy, s.r * 1.04, 0, TWO_PI); ctx.stroke();
    }
    rim *= Math.exp(-s.dt * 4);
  };

  return {
    reshape,
    livePulses: () => pulses.reduce((n, p) => n + (p.alive ? 1 : 0), 0),
    liveArcs: () => arcs.reduce((n, x) => n + (x.alive ? 1 : 0), 0),
    rimLight: () => rim,
    paint(ctx: CanvasRenderingContext2D, s: AuraScene) {
      clearScene(ctx, s);
      if (nodes.length === 0) return;
      paintCoreGlow(ctx, s, 0.9);
      beatHeart(s);
      const R = turnAndProject(s);
      const flow = flowOf(s);
      const boost = s.phase === 'thinking' ? 2.4 : s.level * 2.8;
      stepPulses(s, flow, boost);
      stepArcs(s, R, boost);
      stepWaves(s, R);
      const hole = s.r * 0.92;
      paintLinks(ctx, s, hole);
      paintLitLinks(ctx, s);
      paintWaveRings(ctx, s);
      paintNodes(ctx, s, R, hole);
      paintPulseHeads(ctx, s);
      paintArcs(ctx, s);
      paintRim(ctx, s);

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}
