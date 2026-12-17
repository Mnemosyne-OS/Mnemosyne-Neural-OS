// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { GraphNode } from './neuralTypes';
import { normalizeSpineType } from '../../lib/spineColors';
import { brainPoint, regionsByVault, type LayoutRegion } from './neuralBrain';

export type { LayoutRegion } from './neuralBrain';

export interface TopologyNode {
  id: number;
  /** The chronicle's id in its vault (the map id is unique across vaults, this one is not). */
  chronicleId?: number;
  label: string;
  spineType: string;
  vectorDim: 'local' | 'cloud' | 'dual' | 'none';
  vaultId: string;
  vaultName: string;
  /** Length of the chronicle's text in characters; absent when unreadable. */
  chars?: number;
}

export interface TopologyLink {
  source: number;
  target: number;
  weight: number;
  interVault: boolean;
}

const primesCache: number[] = [2, 3, 5, 7, 11];

/**
 * Returns the n-th prime number (0-indexed) with incremental caching.
 */
export function getNthPrime(n: number): number {
  let candidate = (primesCache[primesCache.length - 1] ?? 0) + 2;
  while (primesCache.length <= n) {
    const sq = Math.sqrt(candidate);
    let isPrime = true;
    for (const p of primesCache) {
      if (p > sq) break;
      if (candidate % p === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) primesCache.push(candidate);
    candidate += 2;
  }
  return primesCache[n] ?? 0;
}

/**
 * Derives three per-axis angular velocities (radians/frame) from the active prime
 * configuration, so each prime seed/family yields a distinct, deterministic
 * multi-axis tumble. With primes disabled it falls back to a gentle, mostly-Y spin.
 */
export function getPrimeRotationSpeeds(
  primeSeed: number,
  primeFamily: string,
  disablePrimes: boolean
): { x: number; y: number; z: number } {
  const base = 0.0009;
  if (disablePrimes) {
    return { x: base * 0.35, y: base * 1.0, z: base * 0.18 };
  }
  const families = ['standard', 'twin', 'sophie', 'mersenne', 'euler', 'icard', 'trochet', 'nieman'];
  const fIdx = Math.max(0, families.indexOf(primeFamily));
  const fScale = 1 + (fIdx % 4) * 0.3;
  const p1 = getNthPrime(primeSeed);
  const p2 = getNthPrime(primeSeed + 3);
  const p3 = getNthPrime(primeSeed + 6);
  // Direction flips per prime so axes don't all spin the same way.
  const dir = (p: number) => (p % 4 < 2 ? 1 : -1);
  return {
    x: base * (0.4 + (p1 % 7) / 7) * fScale * dir(p1 + fIdx),
    y: base * (0.7 + (p2 % 9) / 9) * dir(p2),
    z: base * (0.3 + (p3 % 5) / 5) * fScale * dir(p3 + fIdx),
  };
}

/**
 * Simple trial division primality test.
 */
export function isPrime(num: number): boolean {
  if (num <= 1) return false;
  if (num <= 3) return true;
  if (num % 2 === 0 || num % 3 === 0) return false;
  const limit = Math.sqrt(num);
  for (let i = 5; i <= limit; i += 6) {
    if (num % i === 0 || num % (i + 2) === 0) return false;
  }
  return true;
}

const twinCache: number[] = [];
/** How far the twin search has already read the prime sequence. */
let twinScanned = 0;
/**
 * Returns the n-th twin prime using search-based discovery.
 *
 * 🚨 The scan position lives beside the cache, not inside the call. Restarting
 * it at zero on every call re-pushed pairs the cache already held, so the cache
 * filled with repeats instead of continuing: `twin` returned 3,5,3,5,3,5… and
 * `sophie` returned 2 for every index. With `r = sqrt(p) * 6` and
 * `theta = p * 2.399963`, that put the whole twin layout on two radii and every
 * Sophie-Germain node on ONE point, on top of each other. The values also
 * depended on the order the caller asked for them, which is the other half of
 * the same defect: the graph and its backdrop are two instances asking in
 * different orders and got different layouts from a function documented as
 * deterministic.
 */
export function getNthTwinPrime(n: number): number {
  while (twinCache.length <= n) {
    const p = getNthPrime(twinScanned++);
    if (isPrime(p + 2)) {
      twinCache.push(p);
      twinCache.push(p + 2);
    }
  }
  return twinCache[n] ?? 0;
}

const sophieCache: number[] = [];
/** How far the Sophie-Germain search has already read the prime sequence. */
let sophieScanned = 0;
/**
 * Returns the n-th Sophie Germain prime (p where 2p+1 is also prime).
 *
 * See `getNthTwinPrime` for why the scan position is module state: the same
 * restart-at-zero defect collapsed this family to the single value 2.
 */
export function getNthSophieGermain(n: number): number {
  while (sophieCache.length <= n) {
    const p = getNthPrime(sophieScanned++);
    if (isPrime(2 * p + 1)) {
      sophieCache.push(p);
    }
  }
  return sophieCache[n] ?? 0;
}

const mersenneExponents = [2, 3, 5, 7, 13, 17, 19, 31, 61, 89, 107, 127, 521, 607, 1279, 2203, 2281, 3217, 4253, 9689, 9941, 11213, 19937, 21701, 23209];
/**
 * Returns a value mapped from Mersenne prime exponents.
 */
export function getMersenneValue(index: number, seed: number): number {
  const exp = mersenneExponents[index % mersenneExponents.length] ?? 0;
  return exp * (index + 1) * seed;
}

/**
 * Calculates Euler's totient function phi(n) count of coprimes.
 */
export function getTotient(n: number): number {
  let result = n;
  let temp = n;
  for (let i = 2; i * i <= temp; i++) {
    if (temp % i === 0) {
      while (temp % i === 0) temp /= i;
      result -= result / i;
    }
  }
  if (temp > 1) result -= result / temp;
  return result;
}

/**
 * Computes r/theta based on prime family layouts.
 */
export function calculatePrimeLayout(
  i: number,
  family: string,
  seed: number,
  disablePrimes?: boolean
): { r: number; theta: number } {
  if (disablePrimes) {
    const val = i * seed;
    return { r: Math.sqrt(val) * 6, theta: val * 2.399963 };
  }

  if (family === 'icard') {
    const p = getNthPrime(i);
    const theta = p * (71 / 30) * seed * 2 * Math.PI;
    return { r: Math.sqrt(p) * 6, theta };
  }
  if (family === 'trochet') {
    const p = getNthPrime(i);
    const detune = Math.sin(p * seed) * Math.cos(i * 0.05);
    return { r: Math.sqrt(p) * (6 + detune * 2), theta: p * 2.399963 + detune * 0.5 };
  }
  if (family === 'nieman') {
    const p = getNthPrime(i);
    const sector = (p * seed) % 12;
    return { r: Math.sqrt(p) * 6, theta: (sector / 12) * 2 * Math.PI + Math.sin(p) * 0.1 };
  }

  let pVal = 0;
  if (family === 'twin') {
    pVal = getNthTwinPrime(i);
  } else if (family === 'sophie') {
    pVal = getNthSophieGermain(i);
  } else if (family === 'mersenne') {
    pVal = getMersenneValue(i, seed);
  } else if (family === 'euler') {
    pVal = getTotient(i * seed + 1) + 1;
  } else {
    pVal = getNthPrime(i * seed);
  }
  return { r: Math.sqrt(pVal) * 6, theta: pVal * 2.399963 };
}

const lorenzCache: {x: number, y: number, z: number}[] = [];
const rosslerCache: {x: number, y: number, z: number}[] = [];

type Point3 = { x: number; y: number; z: number };

/** What every figure reads: the caller's options, and the scrambled index computed once. */
interface FigureArgs {
  i: number;
  total: number;
  spiralAngle: number;
  radius: number;
  region?: LayoutRegion;
  scrambledIdx: number;
}

/**
 * Helper to compute initial coordinate offsets based on the chosen topology style.
 */
export function calculateTopologyPosition(options: {
  i: number;
  total: number;
  spiralAngle: number;
  radius: number;
  topology: string;
  /**
   * The node's vault region (see `regionsByVault`). Only the brain reads it —
   * it is the one figure that places a node by where it comes from. Every
   * other topology returns the same point with or without it.
   */
  region?: LayoutRegion;
}): { x: number; y: number; z: number } {
  const { i, total, spiralAngle, radius, topology, region } = options;
  const scrambledIdx = (i * 37) % total;
  const figure = FIGURES.get(topology) ?? helixFigure;
  return figure({ i, total, spiralAngle, radius, region, scrambledIdx });
}

/** The `brain` figure. */
function brainFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius, region } = args;
  return brainPoint({ i, total, azimuth: spiralAngle, radius, region });
}

/** The `spherical` figure. */
function sphericalFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius, scrambledIdx } = args;
  const cosPhi = 1 - (2 * scrambledIdx) / (total - 1 || 1);
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
  const rScale = (radius * 1.45) * Math.pow((i + 1) / total, 1 / 3);
  return {
    x: rScale * sinPhi * Math.cos(spiralAngle),
    y: rScale * cosPhi,
    z: rScale * sinPhi * Math.sin(spiralAngle),
  };
}

/** The `toroidal` figure. */
function toroidalFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius } = args;
  const R = radius * 1.15;
  const maxMinor = radius * 0.48;
  const rTube = Math.sqrt((i + 1) / total) * maxMinor;
  const phi = (i * 7) * 2.399963;
  return {
    x: (R + rTube * Math.cos(phi)) * Math.cos(spiralAngle),
    y: rTube * Math.sin(phi),
    z: (R + rTube * Math.cos(phi)) * Math.sin(spiralAngle),
  };
}

/** The `flat` figure. */
function flatFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius } = args;
  const rScale = (radius * 1.45) * Math.sqrt((i + 1) / total);
  return {
    x: rScale * Math.cos(spiralAngle),
    y: rScale * Math.sin(spiralAngle),
    z: (Math.random() - 0.5) * 50,
  };
}

/** The `mobius` figure. */
function mobiusFigure(args: FigureArgs): Point3 {
  const { i, total, radius, scrambledIdx } = args;
  const R = radius * 1.05;
  const w = radius * 0.48;
  // Ordered single loop (0..2π): the half-angle cos(u/2) needs a coherent
  // sweep to form the half-twist. The unbounded prime spiralAngle scrambled
  // it into a flat fuzzy ring instead of a Möbius strip.
  const u = (i / (total || 1)) * Math.PI * 2;
  const v = (scrambledIdx / (total - 1 || 1) - 0.5) * w;
  return {
    x: (R + v * Math.cos(u / 2)) * Math.cos(u),
    y: v * Math.sin(u / 2),
    z: (R + v * Math.cos(u / 2)) * Math.sin(u),
  };
}

/** The `klein` figure. */
function kleinFigure(args: FigureArgs): Point3 {
  const { i, total, radius, scrambledIdx } = args;
  const R = radius * 0.95;
  // Ordered single loop (0..2π) so the figure-8 immersion (half-angles u/2)
  // closes into the bottle; the unbounded prime spiralAngle made it a blob.
  const u = (i / (total || 1)) * Math.PI * 2;
  const v = (scrambledIdx / (total - 1 || 1)) * 2 * Math.PI;
  const x = (R + Math.cos(u / 2) * Math.sin(v) - Math.sin(u / 2) * Math.sin(2 * v)) * Math.cos(u);
  const z = (R + Math.cos(u / 2) * Math.sin(v) - Math.sin(u / 2) * Math.sin(2 * v)) * Math.sin(u);
  const y = Math.sin(u / 2) * Math.sin(v) + Math.cos(u / 2) * Math.sin(2 * v);
  return {
    x,
    y: y * radius * 0.45,
    z,
  };
}

/** The `lorenz` figure. */
function lorenzFigure(args: FigureArgs): Point3 {
  const { i, radius } = args;
  if (lorenzCache.length === 0) {
    let x = 0.1, y = 0.0, z = 0.0;
    const s = 10, r = 28, b = 8 / 3;
    const dt = 0.015;
    for (let k = 0; k < 100; k++) {
      const dx = s * (y - x) * dt;
      const dy = (x * (r - z) - y) * dt;
      const dz = (x * y - b * z) * dt;
      x += dx; y += dy; z += dz;
    }
    for (let k = 0; k <= 150000; k++) {
      lorenzCache.push({x, y, z});
      for(let step=0; step<2; step++) {
        const dx = s * (y - x) * dt;
        const dy = (x * (r - z) - y) * dt;
        const dz = (x * y - b * z) * dt;
        x += dx; y += dy; z += dz;
      }
    }
  }
  const pt = lorenzCache[i % lorenzCache.length];
  if (!pt) return { x: 0, y: 0, z: 0 };
  return {
    x: pt.x * radius * 0.065,
    y: (pt.z - 25) * radius * 0.065,
    z: pt.y * radius * 0.065,
  };
}

/** The `double_helix` figure. */
function doubleHelixFigure(args: FigureArgs): Point3 {
  const { i, total, radius } = args;
  const isHelix2 = i % 2 === 0;
  const R = radius * 0.75;
  const H = radius * 2.3;
  // The rotation angle MUST climb with the height for a real double helix.
  // Drive both from the node's ordered position along its own strand (the two
  // strands interleave by parity); the prime spiralAngle + scrambled height
  // were uncorrelated, collapsing the helix into two cylinders of noise.
  const strandLen = Math.max(1, Math.floor((total - 1) / 2));
  const strandPos = Math.floor(i / 2) / strandLen; // 0..1 along this strand
  const TURNS = 6;
  const theta = strandPos * Math.PI * 2 * TURNS;
  const angleOffset = isHelix2 ? Math.PI : 0;
  return {
    x: R * Math.cos(theta + angleOffset),
    y: (strandPos - 0.5) * H,
    z: R * Math.sin(theta + angleOffset),
  };
}

/** The `trefoil` figure. */
function trefoilFigure(args: FigureArgs): Point3 {
  const { spiralAngle, radius } = args;
  const t = spiralAngle;
  const R = radius * 0.55;
  const x = R * (Math.sin(t) + 2 * Math.sin(2 * t));
  const y = R * (Math.cos(t) - 2 * Math.cos(2 * t)) * 0.8;
  const z = R * -Math.sin(3 * t) * 0.8;
  return { x, y, z };
}

/** The `rossler` figure. */
function rosslerFigure(args: FigureArgs): Point3 {
  const { i, radius } = args;
  if (rosslerCache.length === 0) {
    let x = 0.1, y = 0.1, z = 0.1;
    const a = 0.2, b = 0.2, c = 5.7;
    const dt = 0.08;
    for (let k = 0; k < 100; k++) {
      const dx = (-y - z) * dt;
      const dy = (x + a * y) * dt;
      const dz = (b + z * (x - c)) * dt;
      x += dx; y += dy; z += dz;
    }
    for (let k = 0; k <= 150000; k++) {
      rosslerCache.push({x, y, z});
      for(let step=0; step<2; step++) {
        const dx = (-y - z) * dt;
        const dy = (x + a * y) * dt;
        const dz = (b + z * (x - c)) * dt;
        x += dx; y += dy; z += dz;
      }
    }
  }
  const pt = rosslerCache[i % rosslerCache.length];
  if (!pt) return { x: 0, y: 0, z: 0 };
  return {
    x: pt.x * radius * 0.07,
    y: pt.y * radius * 0.07,
    z: (pt.z - 10) * radius * 0.07,
  };
}

/** The `dini` figure. */
function diniFigure(args: FigureArgs): Point3 {
  const { i, total, radius, scrambledIdx } = args;
  // Ordered helical sweep so the surface winds smoothly and rises via b*u.
  // Previously u = spiralAngle (unbounded prime θ) made b*wrappedU a huge
  // RANDOM vertical scatter, and v reaching ~0 made log(tan(v/2)) blow up —
  // both flung nodes off the shape. Ordered u + v bounded away from 0 fix it.
  const TURNS = 3;
  const u = (i / (total || 1)) * Math.PI * 2 * TURNS;
  const v = 0.2 + (scrambledIdx / (total - 1 || 1)) * 1.3; // 0.2..1.5: safe for log/tan
  const a = radius * 0.8;
  const b = radius * 0.15;
  return {
    x: a * Math.cos(u) * Math.sin(v),
    y: a * Math.sin(u) * Math.sin(v),
    z: a * (Math.cos(v) + Math.log(Math.tan(v / 2))) + b * u,
  };
}

/** The `seashell` figure. */
function seashellFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius } = args;
  const u = (i / (total - 1 || 1)) * 6 * Math.PI; // Ordered macro-structure (spiral)
  const v = spiralAngle; // Golden angle distribution around the tube
  const a = 0.1;
  const scaling = radius * 0.15 * Math.exp(a * u);
  return {
    x: scaling * (1 + Math.cos(v)) * Math.cos(u),
    y: scaling * Math.sin(v) - radius * 0.5,
    z: scaling * (1 + Math.cos(v)) * Math.sin(u),
  };
}

/** The `torus_knot` figure. */
function torusKnotFigure(args: FigureArgs): Point3 {
  const { spiralAngle, radius } = args;
  const t = spiralAngle;
  const p = 8;
  const q = 3;
  const R = radius * 0.7;
  const rTube = radius * 0.25;
  const r = R + rTube * Math.cos(p * t);
  return {
    x: r * Math.cos(q * t),
    y: rTube * Math.sin(p * t),
    z: r * Math.sin(q * t),
  };
}

/** The `borromean` figure. */
function borromeanFigure(args: FigureArgs): Point3 {
  const { i, spiralAngle, radius } = args;
  const ringIdx = i % 3;
  const t = spiralAngle;
  const R = radius * 0.9;
  const rThickness = radius * 0.15;
  if (ringIdx === 0) {
    return {
      x: R * Math.cos(t),
      y: R * Math.sin(t),
      z: rThickness * Math.sin(3 * t),
    };
  } else if (ringIdx === 1) {
    return {
      x: rThickness * Math.sin(3 * t),
      y: R * Math.cos(t) + R * 0.4,
      z: R * Math.sin(t),
    };
  } else {
    return {
      x: R * Math.sin(t),
      y: rThickness * Math.sin(3 * t),
      z: R * Math.cos(t) + R * 0.4,
    };
  }
}

/** The `astroid` figure. */
function astroidFigure(args: FigureArgs): Point3 {
  const { total, spiralAngle, radius, scrambledIdx } = args;
  const u = spiralAngle;
  const v = (scrambledIdx / (total - 1 || 1)) * Math.PI - Math.PI / 2;
  const R = radius * 1.3;
  return {
    x: R * Math.pow(Math.cos(v) * Math.cos(u), 3),
    y: R * Math.pow(Math.sin(v), 3),
    z: R * Math.pow(Math.cos(v) * Math.sin(u), 3),
  };
}

/** The `enneper` figure. */
function enneperFigure(args: FigureArgs): Point3 {
  const { i, total, radius, scrambledIdx } = args;
  const u = (scrambledIdx / (total - 1 || 1) - 0.5) * 4.0;
  const v = (i / total - 0.5) * 4.0;
  const scale = radius * 0.15;
  const rawX = scale * (u - (Math.pow(u, 3) / 3) + u * Math.pow(v, 2));
  const rawY = scale * (v - (Math.pow(v, 3) / 3) + v * Math.pow(u, 2));
  const rawZ = scale * (Math.pow(u, 2) - Math.pow(v, 2));
  // Clamp extreme outlier positions to a sphere of radius*0.85 so
  // distant nodes don't escape physics convergence range.
  const dist = Math.sqrt(rawX * rawX + rawY * rawY + rawZ * rawZ);
  const maxDist = radius * 0.85;
  const f = dist > maxDist ? maxDist / dist : 1;
  return { x: rawX * f, y: rawY * f, z: rawZ * f };
}

/** The `saddle` figure. */
function saddleFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius } = args;
  const rScale = radius * 1.3 * Math.sqrt((i + 1) / total);
  const x = rScale * Math.cos(spiralAngle);
  const y = rScale * Math.sin(spiralAngle);
  const z = (Math.pow(x, 2) - Math.pow(y, 2)) / (radius * 1.2 || 1);
  return { x, y, z };
}

/** The `catenoid` figure. */
function catenoidFigure(args: FigureArgs): Point3 {
  const { total, spiralAngle, radius, scrambledIdx } = args;
  const u = (scrambledIdx / (total - 1 || 1) - 0.5) * 3.0;
  const v = spiralAngle;
  const c = radius * 0.45;
  return {
    x: c * Math.cosh(u) * Math.cos(v),
    y: u * radius * 0.6,
    z: c * Math.cosh(u) * Math.sin(v),
  };
}

/** The `clifford` figure. */
function cliffordFigure(args: FigureArgs): Point3 {
  const { total, spiralAngle, radius, scrambledIdx } = args;
  const u = spiralAngle;
  const v = (scrambledIdx / (total - 1 || 1)) * 2 * Math.PI;
  const denom = 2 - Math.cos(v);
  const scale = radius * 1.1;
  return {
    x: scale * Math.cos(u) / denom,
    y: scale * Math.sin(u) / denom,
    z: scale * Math.sin(v) / denom,
  };
}

/** Default: cylindrical helix (elongated structure along Y axis): the figure of any other name. */
function helixFigure(args: FigureArgs): Point3 {
  const { i, total, spiralAngle, radius, scrambledIdx } = args;
  const L = radius * 2.3;
  const rScale = (radius * 1.05) * Math.sqrt((i + 1) / total);
  const heightRatio = scrambledIdx / (total - 1 || 1) - 0.5;
  return {
    x: rScale * Math.cos(spiralAngle),
    y: heightRatio * L,
    z: rScale * Math.sin(spiralAngle),
  };
}

/** Every named figure; a name not in here is the helix. */
const FIGURES = new Map<string, (a: FigureArgs) => Point3>([
  ['brain', brainFigure],
  ['spherical', sphericalFigure],
  ['toroidal', toroidalFigure],
  ['flat', flatFigure],
  ['mobius', mobiusFigure],
  ['klein', kleinFigure],
  ['lorenz', lorenzFigure],
  ['double_helix', doubleHelixFigure],
  ['trefoil', trefoilFigure],
  ['rossler', rosslerFigure],
  ['dini', diniFigure],
  ['seashell', seashellFigure],
  ['torus_knot', torusKnotFigure],
  ['borromean', borromeanFigure],
  ['astroid', astroidFigure],
  ['enneper', enneperFigure],
  ['saddle', saddleFigure],
  ['catenoid', catenoidFigure],
  ['clifford', cliffordFigure],
]);

/**
 * Initializes prime-modulated positions for layout parity based on a selected 3D topology.
 */
export function initializeCoordinates(options: {
  nodes: TopologyNode[];
  cx: number;
  cy: number;
  radius: number;
  degreeMap: Map<number, number>;
  primeSeed: number;
  primeFamily: string;
  topology: string;
  disablePrimes: boolean;
}): GraphNode[] {
  const { nodes, cx, cy, radius, degreeMap, primeSeed, primeFamily, topology, disablePrimes } = options;

  // Pre-calculate layouts to obtain spiral angles
  const layouts = nodes.map((_, i) => calculatePrimeLayout(i, primeFamily, primeSeed, disablePrimes));

  // One region per vault — computed only for the figure that reads it, so the
  // other eighteen topologies keep their exact positions (and their cost).
  const regions = topology === 'brain' ? regionsByVault(nodes) : undefined;

  return nodes.map((n, i) => {
    const spiralAngle = layouts[i]?.theta ?? 0;

    const pos = calculateTopologyPosition({
      i,
      total: nodes.length,
      spiralAngle,
      radius,
      topology,
      region: regions?.[i],
    });

    const nx = cx + pos.x + (Math.random() - 0.5) * 6;
    const ny = cy + pos.y + (Math.random() - 0.5) * 6;
    return {
      ...n,
      spineType: normalizeSpineType(n.spineType),
      x: nx, y: ny, z: pos.z,
      initX: nx, initY: ny, initZ: pos.z,
      vx: 0, vy: 0, vz: 0,
      degree: degreeMap.get(n.id) ?? 0,
    };
  });
}

/**
 * Calculates node degree maps and normalized spine counts.
 */
export function calculateTopologyStats(
  links: TopologyLink[],
  nodes: TopologyNode[]
): {
  degreeMap: Map<number, number>;
  spineCount: Map<string, number>;
} {
  const degreeMap = new Map<number, number>();
  for (const l of links) {
    degreeMap.set(l.source, (degreeMap.get(l.source) ?? 0) + 1);
    degreeMap.set(l.target, (degreeMap.get(l.target) ?? 0) + 1);
  }
  const spineCount = new Map<string, number>();
  for (const n of nodes) {
    const normalType = normalizeSpineType(n.spineType);
    spineCount.set(normalType, (spineCount.get(normalType) ?? 0) + 1);
  }
  return { degreeMap, spineCount };
}
