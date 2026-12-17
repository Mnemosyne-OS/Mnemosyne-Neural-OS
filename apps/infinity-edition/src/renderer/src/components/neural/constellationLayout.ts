// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * constellationLayout — the 2D view's own arrangement: memories placed near the
 * memories they resemble.
 *
 * The 2D view used to flatten the 3D FIGURES (helix, Dini surface…): thousands
 * of points squashed onto a curve read as a blot, and the shape meant nothing
 * — it was the maths', not the memory's. Here the shape comes from the links
 * main already sends (each node's nearest neighbours by vector): a force layout
 * pulls linked memories together and pushes everything else apart, so clusters
 * appear where the human wrote about one subject. The model is ForceAtlas2's
 * (linear attraction, repulsion weighted by degree, gravity), which is what
 * Gephi uses for the same job.
 *
 * Rules:
 *  - DETERMINISTIC: the same population and links give the same picture (the
 *    seed is computed from the data, never `Math.random`), in any arrival order
 *    (nodes and links are sorted first).
 *  - STEPPED, not run in one go: the caller runs a few iterations per frame, so
 *    the page never freezes and the constellation is seen forming. It then
 *    STOPS — nothing moves on its own once it is done (doc 37, atlas rule).
 *  - Repulsion is Barnes–Hut (a quadtree, θ = 1.2): O(n log n) a step, which is
 *    what makes 10 000 nodes possible at all; an all-pairs pass is 10⁸.
 *  - The result is scaled to a fixed radius, like the figures, so the camera
 *    framed on the seed still frames the finished constellation.
 */

export interface ConstellationNode {
  id: number;
  /** The node's vault: nodes start grouped by vault, which is where they end anyway. */
  vault: string;
}

export interface ConstellationLink {
  source: number;
  target: number;
  weight: number;
}

/** World radius the layout is scaled to (the figures use 200 × expansion). */
export const CONSTELLATION_RADIUS = 400;
/** Iterations to a finished layout. */
export const CONSTELLATION_ITERATIONS = 260;

const THETA = 1.2;
const REPULSION = 1.0;
const ATTRACTION = 1.2;
const GRAVITY = 0.05;
/** The distance-proportional part of the gravity (see `step`). */
export const STRONG_GRAVITY = 0.002;

/** 32-bit FNV-1a: the seed is derived from the data, so the picture is too. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A quadtree over the positions, rebuilt each step. Flat typed arrays, not
 * objects: at 10 000 nodes a tree of objects is 20 000 allocations a frame.
 */
class QuadTree {
  // Per cell: centre of mass, total mass, bounds (x, y, half-size), children, a single body.
  cx: Float64Array; cy: Float64Array; mass: Float64Array;
  bx: Float64Array; by: Float64Array; half: Float64Array;
  child: Int32Array; body: Int32Array;
  count = 0;

  constructor(capacity: number) {
    this.cx = new Float64Array(capacity); this.cy = new Float64Array(capacity); this.mass = new Float64Array(capacity);
    this.bx = new Float64Array(capacity); this.by = new Float64Array(capacity); this.half = new Float64Array(capacity);
    this.child = new Int32Array(capacity * 4); this.body = new Int32Array(capacity);
  }

  private cell(x: number, y: number, half: number): number {
    const c = this.count++;
    this.bx[c] = x; this.by[c] = y; this.half[c] = half;
    this.cx[c] = 0; this.cy[c] = 0; this.mass[c] = 0;
    this.child[c * 4] = this.child[c * 4 + 1] = this.child[c * 4 + 2] = this.child[c * 4 + 3] = -1;
    this.body[c] = -1;
    return c;
  }

  build(xs: Float64Array, ys: Float64Array, ms: Float64Array, n: number): void {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = (xs[i] ?? 0), y = (ys[i] ?? 0);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    this.count = 0;
    const half = Math.max(maxX - minX, maxY - minY) / 2 + 1;
    const root = this.cell((minX + maxX) / 2, (minY + maxY) / 2, half);
    for (let i = 0; i < n; i++) this.insert(root, i, xs, ys, ms, 0);
  }

  private insert(c: number, i: number, xs: Float64Array, ys: Float64Array, ms: Float64Array, depth: number): void {
    const x = (xs[i] ?? 0), y = (ys[i] ?? 0), m = (ms[i] ?? 0);
    // Mass and centre of mass on the way down.
    const total = (this.mass[c] ?? 0) + m;
    this.cx[c] = ((this.cx[c] ?? 0) * (this.mass[c] ?? 0) + x * m) / total;
    this.cy[c] = ((this.cy[c] ?? 0) * (this.mass[c] ?? 0) + y * m) / total;
    this.mass[c] = total;

    const isLeaf = this.child[c * 4] === -1;
    if (isLeaf && this.body[c] === -1 && total === m) { this.body[c] = i; return; }
    // Two bodies at the same spot (or a very deep tree): keep them in one cell.
    if (depth > 40) return;
    if (isLeaf) {
      const h = (this.half[c] ?? 0) / 2;
      const bx = (this.bx[c] ?? 0), by = (this.by[c] ?? 0);
      for (let q = 0; q < 4; q++) {
        this.child[c * 4 + q] = this.cell(bx + (q & 1 ? h : -h), by + (q & 2 ? h : -h), h);
      }
      const prev = (this.body[c] ?? 0);
      this.body[c] = -1;
      if (prev !== -1) this.push(c, prev, xs, ys, ms, depth);
    }
    this.push(c, i, xs, ys, ms, depth);
  }

  private push(c: number, i: number, xs: Float64Array, ys: Float64Array, ms: Float64Array, depth: number): void {
    const q = ((xs[i] ?? 0) >= (this.bx[c] ?? 0) ? 1 : 0) | ((ys[i] ?? 0) >= (this.by[c] ?? 0) ? 2 : 0);
    this.insert((this.child[c * 4 + q] ?? 0), i, xs, ys, ms, depth + 1);
  }

  /** Adds to (fx, fy)[i] the repulsion of every body, far cells as one. */
  repel(i: number, xs: Float64Array, ys: Float64Array, ms: Float64Array, fx: Float64Array, fy: Float64Array, stack: Int32Array): void {
    const x = (xs[i] ?? 0), y = (ys[i] ?? 0), m = (ms[i] ?? 0);
    let sp = 0;
    stack[sp++] = 0;
    let ax = 0, ay = 0;
    while (sp > 0) {
      const c = (stack[--sp] ?? 0);
      const cm = (this.mass[c] ?? 0);
      if (cm === 0) continue;
      const dx = x - (this.cx[c] ?? 0), dy = y - (this.cy[c] ?? 0);
      const d2 = dx * dx + dy * dy + 0.01;
      const isLeaf = this.child[c * 4] === -1;
      const size = (this.half[c] ?? 0) * 2;
      if (isLeaf || size * size < THETA * THETA * d2) {
        if (isLeaf && this.body[c] === i && cm === m) continue;
        // FA2 repulsion: k · m_i · m_j / d, along the unit vector = / d².
        const f = REPULSION * m * cm / d2;
        ax += dx * f; ay += dy * f;
      } else {
        for (let q = 0; q < 4; q++) stack[sp++] = (this.child[c * 4 + q] ?? 0);
      }
    }
    fx[i] = (fx[i] ?? 0) + ax;
    fy[i] = (fy[i] ?? 0) + ay;
  }
}

export class ConstellationLayout {
  readonly ids: number[];
  readonly x: Float64Array;
  readonly y: Float64Array;
  private readonly mass: Float64Array;
  private readonly fx: Float64Array;
  private readonly fy: Float64Array;
  private readonly src: Int32Array;
  private readonly dst: Int32Array;
  private readonly w: Float64Array;
  private readonly tree: QuadTree;
  private readonly stack: Int32Array;
  private readonly iterations: number;
  private readonly strongGravity: number;
  iteration = 0;

  constructor(
    nodes: ConstellationNode[],
    links: ConstellationLink[],
    iterations = CONSTELLATION_ITERATIONS,
    strongGravity = STRONG_GRAVITY,
  ) {
    this.strongGravity = strongGravity;
    // Sorted: the picture must not depend on the order batches arrived in.
    const sorted = [...nodes].sort((a, b) => a.id - b.id);
    const n = sorted.length;
    this.ids = sorted.map((s) => s.id);
    this.iterations = iterations;
    const index = new Map(this.ids.map((id, i) => [id, i]));

    const valid = links
      .filter((l) => index.has(l.source) && index.has(l.target) && l.source !== l.target)
      .sort((a, b) => a.source - b.source || a.target - b.target);
    this.src = new Int32Array(valid.length);
    this.dst = new Int32Array(valid.length);
    this.w = new Float64Array(valid.length);
    const degree = new Float64Array(n);
    valid.forEach((l, k) => {
      const a = index.get(l.source) ?? 0, b = index.get(l.target) ?? 0;
      this.src[k] = a; this.dst[k] = b; this.w[k] = Math.max(0.05, l.weight);
      degree[a] = (degree[a] ?? 0) + 1; degree[b] = (degree[b] ?? 0) + 1;
    });

    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.mass = new Float64Array(n);
    this.fx = new Float64Array(n);
    this.fy = new Float64Array(n);
    for (let i = 0; i < n; i++) this.mass[i] = (degree[i] ?? 0) + 1;
    // A quadtree over n bodies has fewer than ~4n cells, deeper duplicates aside.
    this.tree = new QuadTree(Math.max(64, n * 8));
    this.stack = new Int32Array(Math.max(256, n * 8));

    this.seed(sorted);
  }

  /**
   * Vaults on a sunflower spiral (biggest first), each vault's nodes on a
   * sunflower around its centre. Deterministic, and already close to the end:
   * linked nodes are mostly in the same vault.
   */
  private seed(sorted: ConstellationNode[]): void {
    const byVault = new Map<string, number[]>();
    sorted.forEach((s, i) => {
      const list = byVault.get(s.vault);
      if (list) list.push(i); else byVault.set(s.vault, [i]);
    });
    const vaults = [...byVault.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));
    const total = sorted.length || 1;
    vaults.forEach(([name, members], v) => {
      const r = 60 * Math.sqrt(v);
      const t = v * GOLDEN + (hash(name) % 1000) / 1000 * 0.3;
      const cx = r * Math.cos(t), cy = r * Math.sin(t);
      const spread = 40 * Math.sqrt(members.length / total) + 4;
      members.forEach((i, k) => {
        const rr = spread * Math.sqrt((k + 0.5) / members.length);
        const tt = k * GOLDEN;
        this.x[i] = cx + rr * Math.cos(tt);
        this.y[i] = cy + rr * Math.sin(tt);
      });
    });
  }

  get done(): boolean {
    return this.iteration >= this.iterations;
  }

  /** 0..1 */
  get progress(): number {
    return Math.min(1, this.iteration / this.iterations);
  }

  /** One iteration. Returns false once the layout is finished (and does nothing then). */
  step(): boolean {
    if (this.done) return false;
    const n = this.ids.length;
    const { x, y, mass, fx, fy } = this;
    fx.fill(0);
    fy.fill(0);
    if (n > 1) {
      this.tree.build(x, y, mass, n);
      for (let i = 0; i < n; i++) this.tree.repel(i, x, y, mass, fx, fy, this.stack);
    }
    this.attract();
    this.move(n);
    this.iteration++;
    return true;
  }

  /** Adds every link's pull to both of its ends. */
  private attract(): void {
    const { x, y, fx, fy } = this;
    for (let k = 0; k < this.src.length; k++) {
      const a = (this.src[k] ?? 0), b = (this.dst[k] ?? 0);
      const dx = (x[b] ?? 0) - (x[a] ?? 0), dy = (y[b] ?? 0) - (y[a] ?? 0);
      // LinLog attraction (FA2): the pull grows with log(1 + d), not with d, so
      // a tight cluster stays tight while the gaps BETWEEN clusters open up —
      // with a linear pull every cluster leans on its neighbours into one disc.
      const d = Math.hypot(dx, dy) || 1;
      const f = ATTRACTION * (this.w[k] ?? 0) * Math.log(1 + d) / d;
      fx[a] = (fx[a] ?? 0) + dx * f; fy[a] = (fy[a] ?? 0) + dy * f;
      fx[b] = (fx[b] ?? 0) - dx * f; fy[b] = (fy[b] ?? 0) - dy * f;
    }
  }

  /** Moves every node by its force plus gravity, damped by its mass and capped by the cooling. */
  private move(n: number): void {
    const { x, y, mass, fx, fy } = this;
    // Cooling: the largest move a node may make shrinks from 30 to 0.5 units.
    const t = this.iteration / this.iterations;
    const maxStep = 30 * (1 - t) + 0.5;
    for (let i = 0; i < n; i++) {
      const m = (mass[i] ?? 0);
      // Gravity toward the centre: a constant pull, plus a pull that GROWS with
      // distance ("strong gravity" in FA2). Without the second term a memory
      // with a single link is pushed out by the whole mass and ends far away,
      // held by one long thread (terrain, 2026-09-29).
      const px = x[i] ?? 0, py = y[i] ?? 0;
      const d = Math.hypot(px, py) || 1;
      const g = m * (GRAVITY * 10 + this.strongGravity * d);
      let dx = (fx[i] ?? 0) - g * px / d;
      let dy = (fy[i] ?? 0) - g * py / d;
      // Heavy nodes (hubs) move less — but by the SQUARE ROOT of their mass,
      // not the mass: a 200-link hub moving 200× slower than the rest could
      // not reach its neighbours in the iterations there are (measured on 30
      // hubs of 100 links: mean gap to their neighbours 84 → 63 units), and
      // no damping at all broke the vaults into fragments.
      const damp = Math.sqrt(m);
      dx /= damp; dy /= damp;
      const len = Math.hypot(dx, dy);
      if (len > maxStep) { dx *= maxStep / len; dy *= maxStep / len; }
      x[i] = (x[i] ?? 0) + dx;
      y[i] = (y[i] ?? 0) + dy;
    }
  }

  /**
   * Centre and scale of the current positions: the mean, and a factor that
   * puts the RMS distance at CONSTELLATION_RADIUS / 1.6 (for a filled disc
   * that is its edge at about the radius). O(n), no sort, so the frame can ask
   * for it while the layout is forming.
   */
  private frame(): { mx: number; my: number; k: number } {
    const n = this.ids.length;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += (this.x[i] ?? 0); my += (this.y[i] ?? 0); }
    mx /= n || 1; my /= n || 1;
    let ss = 0;
    for (let i = 0; i < n; i++) ss += ((this.x[i] ?? 0) - mx) ** 2 + ((this.y[i] ?? 0) - my) ** 2;
    const rms = Math.sqrt(ss / (n || 1)) || 1;
    return { mx, my, k: CONSTELLATION_RADIUS / (1.6 * rms) };
  }

  /** The positions in world units (centred, scaled — see `frame`). */
  normalized(): Map<number, { x: number; y: number }> {
    const out = new Map<number, { x: number; y: number }>();
    const { mx, my, k } = this.frame();
    this.ids.forEach((id, i) => out.set(id, { x: ((this.x[i] ?? 0) - mx) * k, y: ((this.y[i] ?? 0) - my) * k }));
    return out;
  }

  /**
   * Writes the positions into the graph's own node objects (x, y, and z = 0:
   * a constellation is flat). Nodes the layout does not know are left alone.
   */
  applyTo(nodes: ReadonlyMap<number, { x: number; y: number; z: number }>): void {
    const { mx, my, k } = this.frame();
    for (let i = 0; i < this.ids.length; i++) {
      const n = nodes.get((this.ids[i] ?? 0));
      if (!n) continue;
      n.x = ((this.x[i] ?? 0) - mx) * k;
      n.y = ((this.y[i] ?? 0) - my) * k;
      n.z = 0;
    }
  }
}
